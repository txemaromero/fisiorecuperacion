import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SWAGGER_PATH } from '../src/app.setup';
import { createTestApp, type TestApp } from './utils/test-app';

describe('API (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('GET /health → 200 ok', async () => {
    const res = await request(t.app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'e-rehab-api' });
  });

  it('GET /health/ready → 200 with the database up', async () => {
    const res = await request(t.app.getHttpServer()).get('/health/ready').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  it('applies the migrations, including the append-only triggers', async () => {
    const triggers = await t.prisma.$queryRaw<{ tgname: string }[]>`
      SELECT tgname FROM pg_trigger WHERE NOT tgisinternal ORDER BY tgname`;
    expect(triggers.map((row) => row.tgname)).toEqual([
      'AuditLog_append_only',
      'Consent_append_only',
      'EditorialEvent_append_only',
    ]);
  });

  it('sends security headers (helmet)', async () => {
    const res = await request(t.app.getHttpServer()).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows CORS only for configured origins', async () => {
    const allowed = await request(t.app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:4200');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:4200');

    const denied = await request(t.app.getHttpServer())
      .get('/health')
      .set('Origin', 'https://evil.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });

  it(`serves the OpenAPI document at /${SWAGGER_PATH}-json`, async () => {
    const res = await request(t.app.getHttpServer()).get(`/${SWAGGER_PATH}-json`).expect(200);
    expect(res.body.info.title).toBe('Fisiorecuperación API');
    expect(res.body.paths).toHaveProperty('/health');
    expect(res.body.paths).toHaveProperty('/health/ready');
  });

  it('GET /config exposes the public client configuration', async () => {
    const res = await request(t.app.getHttpServer()).get('/config').expect(200);
    expect(res.body).toEqual({
      googleClientId: null,
      links: { social: [], appStore: null, googlePlay: null, supportEmail: null, website: null },
      sponsors: [],
    });
  });

  it('returns 404 for unknown routes', async () => {
    await request(t.app.getHttpServer()).get('/nope').expect(404);
  });
});
