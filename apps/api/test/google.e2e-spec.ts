import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type GoogleIdentity, GoogleVerifier } from '../src/auth/google-verifier';
import {
  adultBirthDate,
  consentDecisions,
  createUser,
  type LegalDocs,
  mailbox,
  minorBirthDate,
  refreshCookieOf,
  seedLegalDocuments,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Verificador simulat: l'"ID token" és el JSON de la identitat (sense xarxa ni claus de Google). */
class FakeGoogleVerifier extends GoogleVerifier {
  readonly enabled = true;
  async verify(idToken: string): Promise<GoogleIdentity | null> {
    try {
      return JSON.parse(Buffer.from(idToken, 'base64url').toString()) as GoogleIdentity;
    } catch {
      return null;
    }
  }
}

const idToken = (identity: Partial<GoogleIdentity>) =>
  Buffer.from(
    JSON.stringify({
      sub: 'google-sub-1',
      email: 'laia@example.test',
      emailVerified: true,
      name: 'Laia Ferrer',
      ...identity,
    }),
  ).toString('base64url');

describe('Google Sign-In (e2e)', () => {
  let t: TestApp;
  let docs: LegalDocs;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp((builder) =>
      builder.overrideProvider(GoogleVerifier).useValue(new FakeGoogleVerifier()),
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    docs = await seedLegalDocuments(t.prisma);
  });

  it('signs up a new user: signup token → birth date and consents → session', async () => {
    const start = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(200);
    expect(start.body).toEqual({
      kind: 'signup',
      signupToken: expect.any(String),
      email: 'laia@example.test',
      fullName: 'Laia Ferrer',
    });

    const missing = await http()
      .post('/auth/google/complete')
      .send({ signupToken: start.body.signupToken, birthDate: adultBirthDate(), consents: [] })
      .expect(400);
    expect(missing.body.code).toBe('CONSENT_REQUIRED');

    // Si la validació falla, el token continua sent vàlid i es pot tornar a provar.
    const done = await http()
      .post('/auth/google/complete')
      .send({
        signupToken: start.body.signupToken,
        birthDate: adultBirthDate(),
        consents: consentDecisions(docs),
      })
      .expect(200);
    expect(done.body).toMatchObject({
      kind: 'session',
      user: { email: 'laia@example.test', emailVerified: true, status: 'ACTIVE' },
    });
    expect(refreshCookieOf(done)).toBeTruthy();

    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'laia@example.test' } });
    expect(user).toMatchObject({ googleSub: 'google-sub-1', passwordHash: null });
    // Un cop fet servir, el token ja no serveix.
    await http()
      .post('/auth/google/complete')
      .send({
        signupToken: start.body.signupToken,
        birthDate: adultBirthDate(),
        consents: consentDecisions(docs),
      })
      .expect(400);

    // La segona vegada ja entra directament.
    const again = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(200);
    expect(again.body.kind).toBe('session');
  });

  it('links Google to an existing account with the same verified email', async () => {
    await createUser(t.app, t.prisma, {
      email: 'laia@example.test',
      verified: false,
      status: 'PENDING_VERIFICATION',
    });
    const res = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(200);
    expect(res.body).toMatchObject({ kind: 'session', user: { emailVerified: true } });
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'laia@example.test' } });
    expect(user).toMatchObject({ googleSub: 'google-sub-1', status: 'ACTIVE' });
    expect(await t.prisma.auditLog.count({ where: { action: 'auth.google_linked' } })).toBe(1);
  });

  it('rejects unverified Google emails and invalid tokens', async () => {
    const unverified = await http()
      .post('/auth/google')
      .send({ idToken: idToken({ emailVerified: false }) })
      .expect(401);
    expect(unverified.body.code).toBe('INVALID_GOOGLE_TOKEN');
    await http()
      .post('/auth/google')
      .send({ idToken: 'x'.repeat(40) })
      .expect(401);
  });

  it('keeps minors who sign up with Google pending until the guardian accepts', async () => {
    const start = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(200);
    const res = await http()
      .post('/auth/google/complete')
      .send({
        signupToken: start.body.signupToken,
        birthDate: minorBirthDate(),
        consents: [],
        guardianEmail: 'pare@example.test',
      })
      .expect(200);
    expect(res.body).toEqual({ kind: 'guardian_pending' });
    expect(mailbox(t.app).to('pare@example.test')[0]?.text).toContain('/tutor?token=');

    const login = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(403);
    expect(login.body.code).toBe('GUARDIAN_REQUIRED');
  });

  it('sends professionals who use Google to the second factor', async () => {
    await createUser(t.app, t.prisma, { email: 'laia@example.test', role: 'PHYSIO' });
    const res = await http()
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(200);
    expect(res.body).toMatchObject({ kind: 'mfa', enrollmentRequired: true });
  });
});

describe('Google Sign-In disabled (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('answers 404 GOOGLE_DISABLED without GOOGLE_CLIENT_IDS', async () => {
    const res = await request(t.app.getHttpServer())
      .post('/auth/google')
      .send({ idToken: idToken({}) })
      .expect(404);
    expect(res.body.code).toBe('GOOGLE_DISABLED');
  });
});
