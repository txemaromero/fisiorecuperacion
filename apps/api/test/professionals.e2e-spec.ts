import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TotpService } from '../src/auth/totp.service';
import type { User } from '../src/generated/prisma/client';
import {
  createUser,
  type LegalDocs,
  login,
  PASSWORD,
  refreshCookieOf,
  seedLegalDocuments,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Login d'un professional amb alta del TOTP. Retorna l'access token i el secret. */
async function enrollProfessional(
  app: INestApplication,
  email: string,
): Promise<{ accessToken: string; secret: string; recoveryCodes: string[] }> {
  const http = () => request(app.getHttpServer());
  const challenge = await http()
    .post('/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  expect(challenge.body).toMatchObject({ kind: 'mfa', enrollmentRequired: true });
  const setup = await http()
    .post('/auth/totp/setup')
    .send({ mfaToken: challenge.body.mfaToken })
    .expect(200);
  const code = app.get(TotpService).generate(setup.body.secret);
  const enabled = await http()
    .post('/auth/totp/enable')
    .send({ mfaToken: challenge.body.mfaToken, code })
    .expect(200);
  return {
    accessToken: enabled.body.accessToken,
    secret: setup.body.secret,
    recoveryCodes: enabled.body.recoveryCodes,
  };
}

describe('Professionals: TOTP (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
  });

  it('enrolls the second factor and stores the secret encrypted', async () => {
    const challenge = await http()
      .post('/auth/login')
      .send({ email: 'fisio@example.test', password: PASSWORD })
      .expect(200);
    const setup = await http()
      .post('/auth/totp/setup')
      .send({ mfaToken: challenge.body.mfaToken })
      .expect(200);
    expect(setup.body).toMatchObject({
      secret: expect.stringMatching(/^[A-Z2-7]{32}$/),
      otpauthUri: expect.stringContaining(
        'otpauth://totp/Fisiorecuperaci%C3%B3n:fisio%40example.test',
      ),
      qrDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
    });
    const stored = await t.prisma.user.findUniqueOrThrow({
      where: { email: 'fisio@example.test' },
    });
    expect(stored.totpSecretEnc).toMatch(/^v1\./);
    expect(stored.totpSecretEnc).not.toContain(setup.body.secret);

    const wrong = await http()
      .post('/auth/totp/enable')
      .send({ mfaToken: challenge.body.mfaToken, code: '000000' })
      .expect(401);
    expect(wrong.body.code).toBe('INVALID_MFA_CODE');

    const code = t.app.get(TotpService).generate(setup.body.secret);
    const enabled = await http()
      .post('/auth/totp/enable')
      .send({ mfaToken: challenge.body.mfaToken, code })
      .expect(200);
    expect(enabled.body).toMatchObject({
      kind: 'session',
      user: { role: 'PHYSIO', totpEnabled: true },
    });
    expect(enabled.body.recoveryCodes).toHaveLength(10);
    expect(refreshCookieOf(enabled)).toBeTruthy();

    // Ja activat: no es pot tornar a donar d'alta amb un altre secret.
    const again = await http()
      .post('/auth/login')
      .send({ email: 'fisio@example.test', password: PASSWORD })
      .expect(200);
    expect(again.body.enrollmentRequired).toBe(false);
    const conflict = await http()
      .post('/auth/totp/setup')
      .send({ mfaToken: again.body.mfaToken })
      .expect(409);
    expect(conflict.body.code).toBe('MFA_ALREADY_ENABLED');
  });

  it('verifies the code on later logins and refuses a replayed code', async () => {
    const { secret } = await enrollProfessional(t.app, 'fisio@example.test');
    // Un codi d'un pas posterior (l'enable ja ha consumit el pas actual).
    const code = t.app.get(TotpService).generate(secret, Date.now() + 30_000);

    const first = await http()
      .post('/auth/login')
      .send({ email: 'fisio@example.test', password: PASSWORD })
      .expect(200);
    const session = await http()
      .post('/auth/totp/verify')
      .send({ mfaToken: first.body.mfaToken, code })
      .expect(200);
    expect(session.body.kind).toBe('session');
    await http().get('/me').set('Authorization', `Bearer ${session.body.accessToken}`).expect(200);

    const second = await http()
      .post('/auth/login')
      .send({ email: 'fisio@example.test', password: PASSWORD })
      .expect(200);
    const replay = await http()
      .post('/auth/totp/verify')
      .send({ mfaToken: second.body.mfaToken, code })
      .expect(401);
    expect(replay.body.code).toBe('INVALID_MFA_CODE');
    expect(await t.prisma.auditLog.count({ where: { action: 'auth.totp_failed' } })).toBe(1);
  });

  it('accepts each recovery code only once', async () => {
    const { recoveryCodes } = await enrollProfessional(t.app, 'fisio@example.test');
    const mfaToken = async () =>
      (
        await http()
          .post('/auth/login')
          .send({ email: 'fisio@example.test', password: PASSWORD })
          .expect(200)
      ).body.mfaToken;

    await http()
      .post('/auth/totp/verify')
      .send({ mfaToken: await mfaToken(), recoveryCode: recoveryCodes[0]!.toUpperCase() })
      .expect(200);
    await http()
      .post('/auth/totp/verify')
      .send({ mfaToken: await mfaToken(), recoveryCode: recoveryCodes[0] })
      .expect(401);
    await http()
      .post('/auth/totp/verify')
      .send({ mfaToken: await mfaToken() })
      .expect(400);
  });

  it('does not accept a patient access token as an MFA token', async () => {
    await createUser(t.app, t.prisma, { email: 'pau@example.test' });
    const { accessToken } = await login(t.app, 'pau@example.test');
    await http().post('/auth/totp/setup').send({ mfaToken: accessToken }).expect(401);
  });
});

describe('Professionals: patient access by relationship (e2e)', () => {
  let t: TestApp;
  let docs: LegalDocs;
  let physioA: string;
  let physioB: string;
  let admin: string;
  let p1: User;
  let p2: User;
  const http = () => request(t.app.getHttpServer());
  const as = (token: string) => ({
    get: (url: string) => http().get(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) => http().put(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) => http().post(url).set('Authorization', `Bearer ${token}`),
  });

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    docs = await seedLegalDocuments(t.prisma);

    const [a, b] = await Promise.all([
      createUser(t.app, t.prisma, {
        email: 'fisio.a@example.test',
        role: 'PHYSIO',
        fullName: 'Fisio A',
      }),
      createUser(t.app, t.prisma, {
        email: 'fisio.b@example.test',
        role: 'PHYSIO',
        fullName: 'Fisio B',
      }),
      createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' }),
      createUser(t.app, t.prisma, { email: 'editor@example.test', role: 'CONTENT_EDITOR' }),
    ]);
    p1 = await createUser(t.app, t.prisma, { email: 'p1@example.test', fullName: 'Pacient U' });
    p2 = await createUser(t.app, t.prisma, { email: 'p2@example.test', fullName: 'Pacient Dos' });
    await t.prisma.physioAssignment.createMany({
      data: [
        { patientId: p1.id, physioId: a!.id },
        { patientId: p2.id, physioId: b!.id },
      ],
    });

    physioA = (await enrollProfessional(t.app, 'fisio.a@example.test')).accessToken;
    physioB = (await enrollProfessional(t.app, 'fisio.b@example.test')).accessToken;
    admin = (await enrollProfessional(t.app, 'admin@example.test')).accessToken;
  });

  afterAll(async () => {
    await t?.close();
  });

  it("lists only the physio's assigned patients", async () => {
    const res = await as(physioA).get('/bo/patients').expect(200);
    expect(res.body.map((p: { email: string }) => p.email)).toEqual(['p1@example.test']);
    expect(res.body[0]).toMatchObject({ physio: { fullName: 'Fisio A' }, status: 'ACTIVE' });
  });

  it("returns 404 when a physio opens another physio's patient, and audits the allowed reads", async () => {
    const denied = await as(physioA).get(`/bo/patients/${p2.id}`).expect(404);
    expect(denied.body.code).toBe('NOT_FOUND');
    await as(physioA).get('/bo/patients/not-a-uuid').expect(404);
    await as(physioA).get('/bo/patients/00000000-0000-4000-8000-000000000000').expect(404);

    const before = await t.prisma.auditLog.count({ where: { action: 'patient.read' } });
    const res = await as(physioA).get(`/bo/patients/${p1.id}`).expect(200);
    expect(res.body).toMatchObject({ id: p1.id, fullName: 'Pacient U', guardian: null });

    const reads = await t.prisma.auditLog.findMany({
      where: { action: 'patient.read' },
      orderBy: { at: 'desc' },
    });
    expect(reads).toHaveLength(before + 1);
    const actorA = await t.prisma.user.findUniqueOrThrow({
      where: { email: 'fisio.a@example.test' },
    });
    expect(reads[0]).toMatchObject({
      actorId: actorA.id,
      actorRole: 'PHYSIO',
      subjectUserId: p1.id,
      entity: 'PatientProfile',
    });
  });

  it('lets an admin see every patient and reassign one', async () => {
    const all = await as(admin).get('/bo/patients').expect(200);
    expect(all.body).toHaveLength(2);
    await as(admin).get(`/bo/patients/${p2.id}`).expect(200);

    // Un fisioterapeuta no pot reassignar pacients.
    await as(physioB).put(`/bo/patients/${p2.id}/physio`).send({ physioId: p2.id }).expect(403);

    const fisioA = await t.prisma.user.findUniqueOrThrow({
      where: { email: 'fisio.a@example.test' },
    });
    const res = await as(admin)
      .put(`/bo/patients/${p2.id}/physio`)
      .send({ physioId: fisioA.id })
      .expect(200);
    expect(res.body.physio).toEqual({ id: fisioA.id, fullName: 'Fisio A' });

    await as(physioA).get(`/bo/patients/${p2.id}`).expect(200);
    await as(physioB).get(`/bo/patients/${p2.id}`).expect(404);
    const history = await t.prisma.physioAssignment.findMany({ where: { patientId: p2.id } });
    expect(history.filter((h) => h.endedAt === null)).toHaveLength(1);
    expect(history).toHaveLength(2);
  });

  it('denies the patient area to content editors and patients', async () => {
    const editorChallenge = await enrollProfessional(t.app, 'editor@example.test');
    await as(editorChallenge.accessToken).get('/bo/patients').expect(403);
    const patient = await login(t.app, 'p1@example.test');
    const res = await as(patient.accessToken).get('/bo/patients').expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('lets an admin publish a new legal version that patients must accept again', async () => {
    await as(physioA).post('/bo/legal').send({}).expect(403);
    await t.prisma.consent.createMany({
      data: (['INFORMED', 'TERMS', 'PRIVACY', 'HEALTH_DATA'] as const).map((type) => ({
        userId: p1.id,
        grantedById: p1.id,
        type,
        granted: true,
        documentId: docs[type === 'INFORMED' ? 'INFORMED_CONSENT' : type].id,
      })),
    });
    const patient = await login(t.app, 'p1@example.test');
    expect((await as(patient.accessToken).get('/me').expect(200)).body.pendingConsents).toEqual([]);

    const published = await as(admin)
      .post('/bo/legal')
      .send({
        type: 'PRIVACY',
        version: '1.1',
        locale: 'ca',
        title: 'Privadesa 1.1',
        body: 'Nou text',
      })
      .expect(201);
    expect(published.body).toMatchObject({ type: 'PRIVACY', version: '1.1' });
    await as(admin)
      .post('/bo/legal')
      .send({ type: 'PRIVACY', version: '1.1', locale: 'ca', title: 'x', body: 'x' })
      .expect(409);

    expect((await as(patient.accessToken).get('/me').expect(200)).body.pendingConsents).toEqual([
      'PRIVACY',
    ]);
  });

  it('exposes the audit log to admins only', async () => {
    await as(physioA).get('/bo/audit').expect(403);
    const res = await as(admin)
      .get(`/bo/audit?subjectUserId=${p1.id}&action=patient.read`)
      .expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toMatchObject({
      action: 'patient.read',
      subjectUserId: p1.id,
      actor: { fullName: 'Fisio A', role: 'PHYSIO' },
    });
  });
});
