import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiDocsEnabled } from '../src/app.setup';
import { RevokedAccessService } from '../src/auth/revoked-access.service';
import type { Env } from '../src/config/env';
import type { User } from '../src/generated/prisma/client';
import { createUser, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp, withRateLimits } from './utils/test-app';

/** Endurecimiento de la API (ADR-066, ADR-067). */
describe('API hardening (e2e)', () => {
  let t: TestApp;
  let other: TestApp;
  let admin: User;
  let patient: User;
  const sockets: Socket[] = [];

  const as = (app: TestApp, user: User, token = tokenFor(app.app, user)) => ({
    get: (url: string) =>
      request(app.app.getHttpServer()).get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      request(app.app.getHttpServer()).post(url).set('Authorization', `Bearer ${token}`),
  });

  beforeAll(async () => {
    t = await createTestApp();
    // Una segona instància de l'API sobre la mateixa BD (com dues rèpliques darrere d'un balancejador).
    other = await createTestApp();
    await t.app.listen(0);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await other?.close();
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    patient = await createUser(t.app, t.prisma, { email: 'anna@example.test' });
  });

  describe('shared revocation (ADR-066)', () => {
    it('revokes the tokens in every instance and keeps the new ones valid', async () => {
      const token = tokenFor(t.app, patient);
      await as(other, patient, token).get('/me').expect(200);

      await as(t, admin).post(`/bo/users/${patient.id}/block`).expect(200);
      await as(t, patient, token).get('/me').expect(401);
      expect(await t.prisma.accessRevocation.count({ where: { userId: patient.id } })).toBe(1);

      // L'altra instància ho sap en sincronitzar-se (cada REVOCATION_SYNC_SECONDS).
      await other.app.get(RevokedAccessService).sync();
      const res = await as(other, patient, token).get('/me').expect(401);
      expect(res.body.code).toBe('SESSION_EXPIRED');

      await as(t, admin).post(`/bo/users/${patient.id}/unblock`).expect(200);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await as(other, patient, tokenFor(other.app, patient)).get('/me').expect(200);
    });

    it('also reads the revocations made before the instance started', async () => {
      await t.app.get(RevokedAccessService).revoke(patient.id);
      const fresh = new RevokedAccessService(
        t.prisma,
        t.app.get<ConfigService<Env, true>>(ConfigService),
      );
      await fresh.onModuleInit();
      expect(fresh.isRevoked(patient.id, Math.floor(Date.now() / 1000) - 5)).toBe(true);
      fresh.onModuleDestroy();
    });

    it('deletes the revocations older than an access token', async () => {
      await t.prisma.accessRevocation.create({
        data: { userId: patient.id, revokedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
      });
      await t.app.get(RevokedAccessService).sync();
      expect(await t.prisma.accessRevocation.count()).toBe(0);
    });

    it('closes the chat sockets of a blocked user and refuses new ones', async () => {
      const port = (t.app.getHttpServer().address() as AddressInfo).port;
      const token = tokenFor(t.app, patient);
      const connect = (): Socket => {
        const socket = io(`http://localhost:${port}/chat`, {
          path: '/socket.io',
          auth: { token },
          transports: ['websocket'],
          forceNew: true,
          reconnection: false,
        });
        sockets.push(socket);
        return socket;
      };
      const next = (socket: Socket, event: string) =>
        new Promise<unknown>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`sense ${event}`)), 5000);
          socket.once(event, (payload: unknown) => {
            clearTimeout(timer);
            resolve(payload);
          });
        });

      const socket = connect();
      await next(socket, 'connect');
      await new Promise((resolve) => setTimeout(resolve, 150));
      const closed = next(socket, 'disconnect');
      await as(t, admin).post(`/bo/users/${patient.id}/block`).expect(200);
      expect(await closed).toBe('io server disconnect');

      expect(await next(connect(), 'disconnect')).toBe('io server disconnect');
    });
  });

  describe('request limits (ADR-067)', () => {
    it('rejects bodies over JSON_BODY_LIMIT and malformed JSON with the API error format', async () => {
      const big = await request(t.app.getHttpServer())
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'x@example.test', password: 'x'.repeat(1_100_000) }))
        .expect(413);
      expect(big.body).toMatchObject({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });

      const malformed = await request(t.app.getHttpServer())
        .post('/auth/login')
        .set('Content-Type', 'application/json')
        .set('Accept-Language', 'en')
        .send('{"email":')
        .expect(400);
      expect(malformed.body).toMatchObject({
        code: 'VALIDATION_FAILED',
        message: 'The request body is not valid JSON',
      });
    });

    it('publishes the OpenAPI docs only outside production unless enabled', () => {
      const configWith = (values: Partial<Env>) =>
        ({ get: (key: keyof Env) => values[key] }) as unknown as ConfigService<Env, true>;
      expect(apiDocsEnabled(configWith({ NODE_ENV: 'development' }))).toBe(true);
      expect(apiDocsEnabled(configWith({ NODE_ENV: 'production' }))).toBe(false);
      expect(apiDocsEnabled(configWith({ NODE_ENV: 'production', API_DOCS_ENABLED: true }))).toBe(
        true,
      );
      expect(apiDocsEnabled(configWith({ NODE_ENV: 'test', API_DOCS_ENABLED: false }))).toBe(false);
    });
  });
});

describe('Global rate limit (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp(withRateLimits(5, 1000));
    await t.prisma.rateLimitBucket.deleteMany();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('limits every route per IP except the health checks', async () => {
    const http = () => request(t.app.getHttpServer());
    for (let i = 0; i < 5; i++) await http().get('/config').expect(200);
    const res = await http().get('/config').expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');
    // Cada ruta té el seu comptador; a les protegides, el límit va abans de comprovar la sessió.
    for (let i = 0; i < 5; i++) await http().get('/me').expect(401);
    await http().get('/me').expect(429);
    for (let i = 0; i < 10; i++) await http().get('/health').expect(200);
  });
});
