import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Namespace } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RevokedAccessService } from '../src/auth/revoked-access.service';
import { ChatRealtime } from '../src/chat/chat-realtime.service';
import type { User } from '../src/generated/prisma/client';
import { createUser, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp, withRateLimits } from './utils/test-app';

/**
 * Diverses instàncies de l'API sobre la mateixa BD (ADR-085): el xat en temps real (adaptador de
 * Socket.IO per a PostgreSQL), la presència, la revocació i el límit de peticions es comparteixen.
 */

interface Instance extends TestApp {
  port: number;
}

async function start(customize?: Parameters<typeof createTestApp>[0]): Promise<Instance> {
  const t = await createTestApp(customize);
  await t.app.listen(0);
  return { ...t, port: (t.app.getHttpServer().address() as AddressInfo).port };
}

/** Les instàncies es descobreixen pel batec de l'adaptador: s'espera que es vegin. */
async function waitForCluster(instances: Instance[]): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (const instance of instances) {
    const server = (instance.app.get(ChatRealtime) as unknown as { server: Namespace }).server;
    while ((await server.adapter.serverCount()) < instances.length) {
      if (Date.now() > deadline) throw new Error('les instàncies no es veuen');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe('Several API instances (e2e, ADR-085)', () => {
  let a: Instance;
  let b: Instance;
  let physio: User;
  let admin: User;
  let patient: User;
  let unassigned: User;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    a = await start();
    b = await start();
    await waitForCluster([a, b]);
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await a?.close();
    await b?.close();
  });

  beforeEach(async () => {
    await resetDatabase(a.prisma);
    physio = await createUser(a.app, a.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
    admin = await createUser(a.app, a.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    patient = await createUser(a.app, a.prisma, {
      email: 'anna@example.test',
      fullName: 'Anna Pacient',
    });
    unassigned = await createUser(a.app, a.prisma, { email: 'pau@example.test' });
    await a.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
    });
  });

  afterEach(() => {
    sockets.forEach((s) => s.disconnect());
    sockets.length = 0;
  });

  const as = (instance: Instance, user: User) => ({
    get: (url: string) =>
      request(instance.app.getHttpServer())
        .get(url)
        .set('Authorization', `Bearer ${tokenFor(instance.app, user)}`),
    post: (url: string) =>
      request(instance.app.getHttpServer())
        .post(url)
        .set('Authorization', `Bearer ${tokenFor(instance.app, user)}`),
  });
  const text = (body: string) => ({ id: randomUUID(), kind: 'TEXT', body });

  function connect(instance: Instance, user: User): Socket {
    const socket = io(`http://localhost:${instance.port}/chat`, {
      path: '/socket.io',
      auth: { token: tokenFor(instance.app, user) },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(socket);
    return socket;
  }

  function next<T>(socket: Socket, event: string, timeout = 5000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`sense ${event}`)), timeout);
      socket.once(event, (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  async function connected(socket: Socket): Promise<void> {
    if (!socket.connected) await next(socket, 'connect');
    // El servidor acaba de preparar la connexió (sales) just després de l'esdeveniment.
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const conversationOf = async (user: User) =>
    (await as(a, user).get('/conversations/mine').expect(200)).body.id as string;

  it('delivers a message sent to one instance to a patient connected to the other', async () => {
    const id = await conversationOf(patient);
    const patientSocket = connect(b, patient);
    await connected(patientSocket);

    const arrived = next<{ id: string; body: string }>(patientSocket, 'message:new');
    const sent = await as(a, physio)
      .post(`/conversations/${id}/messages`)
      .send(text('Com et trobes?'))
      .expect(201);
    expect(await arrived).toMatchObject({ id: sent.body.message.id, body: 'Com et trobes?' });
    // La presència és de totes les instàncies: el missatge ja surt com a lliurat.
    expect(sent.body.message.deliveredAt).not.toBeNull();

    // Desconnectada de tot arreu: el següent queda pendent de lliurar.
    patientSocket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const later = await as(a, physio)
      .post(`/conversations/${id}/messages`)
      .send(text('Hi ets?'))
      .expect(201);
    expect(later.body.message.deliveredAt).toBeNull();
  });

  it('shares typing and the presence of the administration', async () => {
    const id = await conversationOf(patient);
    const physioSocket = connect(a, physio);
    const patientSocket = connect(b, patient);
    await Promise.all([connected(physioSocket), connected(patientSocket)]);
    expect(await physioSocket.emitWithAck('conversation:join', { conversationId: id })).toEqual({
      ok: true,
    });
    const typing = next<{ user: { id: string }; typing: boolean }>(physioSocket, 'typing');
    patientSocket.emit('typing', { conversationId: id, typing: true });
    expect(await typing).toMatchObject({ user: { id: patient.id }, typing: true });

    // Sense fisio assignat, l'atén l'administració: compta si n'hi ha algú connectat a qualsevol instància.
    const other = await conversationOf(unassigned);
    const first = await as(a, unassigned)
      .post(`/conversations/${other}/messages`)
      .send(text('Hola'))
      .expect(201);
    expect(first.body.message.deliveredAt).toBeNull();
    await connected(connect(b, admin));
    const second = await as(a, unassigned)
      .post(`/conversations/${other}/messages`)
      .send(text('Hi ha algú?'))
      .expect(201);
    expect(second.body.message.deliveredAt).not.toBeNull();
  });

  it('closes the sockets of a revoked user on every instance at once', async () => {
    // Als tests, cap instància sincronitza les revocacions (REVOCATION_SYNC_SECONDS=0): si el socket
    // de B es tanca, és perquè l'adaptador hi ha portat la desconnexió.
    const patientSocket = connect(b, patient);
    await connected(patientSocket);
    const closed = next<string>(patientSocket, 'disconnect');
    await a.app.get(RevokedAccessService).revoke(patient.id);
    expect(await closed).toBe('io server disconnect');
  });

  describe('rate limit', () => {
    let c: Instance;
    let d: Instance;

    beforeAll(async () => {
      c = await start(withRateLimits(4, 1000));
      d = await start(withRateLimits(4, 1000));
    });

    afterAll(async () => {
      await c?.close();
      await d?.close();
    });

    it('counts the requests of an IP on every instance together', async () => {
      await c.prisma.rateLimitBucket.deleteMany();
      // Alternant les instàncies: amb el límit en memòria, cadascuna n'acceptaria 4.
      for (const instance of [c, d, c, d]) {
        await request(instance.app.getHttpServer()).get('/config').expect(200);
      }
      const limited = await request(d.app.getHttpServer()).get('/config').expect(429);
      expect(limited.body.code).toBe('RATE_LIMITED');
      await request(c.app.getHttpServer()).get('/config').expect(429);
    });
  });
});
