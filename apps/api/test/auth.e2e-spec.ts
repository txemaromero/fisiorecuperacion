import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@e-rehab/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { REFRESH_REUSE_GRACE_MS } from '../src/auth/session.service';
import {
  adultBirthDate,
  consentDecisions,
  createUser,
  type LegalDocs,
  login,
  mailbox,
  PASSWORD,
  refreshCookieOf,
  refreshRequest,
  seedLegalDocuments,
  tokenFromMail,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp, withRateLimits } from './utils/test-app';

describe('Auth (e2e)', () => {
  let t: TestApp;
  let docs: LegalDocs;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    docs = await seedLegalDocuments(t.prisma);
  });

  const registerBody = (overrides: Record<string, unknown> = {}) => ({
    email: 'anna@example.test',
    password: PASSWORD,
    fullName: 'Anna Puig',
    birthDate: adultBirthDate(),
    consents: consentDecisions(docs, { ANALYTICS: true }),
    ...overrides,
  });

  describe('registration and email verification', () => {
    it('registers a patient, records the consents and verifies the email', async () => {
      const res = await http()
        .post('/auth/register')
        .set('User-Agent', 'e2e-test')
        .set('X-Device-Id', 'device-123')
        .send(registerBody({ email: '  Anna@Example.TEST ' }))
        .expect(202);
      expect(res.body).toEqual({ accepted: true });

      const user = await t.prisma.user.findUniqueOrThrow({
        where: { email: 'anna@example.test' },
        include: { patientProfile: true, consents: { include: { document: true } } },
      });
      expect(user).toMatchObject({ role: 'PATIENT', status: 'PENDING_VERIFICATION', locale: 'ca' });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
      expect(user.patientProfile?.birthDate.toISOString().slice(0, 10)).toBe(adultBirthDate());

      // Cada consentiment queda amb la versió del text, la data, la IP i el dispositiu (RF-02).
      expect(user.consents).toHaveLength(6);
      const terms = user.consents.find((c) => c.type === 'TERMS')!;
      expect(terms).toMatchObject({ granted: true, deviceId: 'device-123', userAgent: 'e2e-test' });
      expect(terms.document?.version).toBe('1.0');
      expect(terms.ip).toBeTruthy();
      expect(user.consents.find((c) => c.type === 'ANALYTICS')?.granted).toBe(true);
      expect(user.consents.find((c) => c.type === 'MARKETING')?.granted).toBe(false);

      // Sense verificar, no es pot iniciar sessió.
      const blocked = await http()
        .post('/auth/login')
        .send({ email: 'anna@example.test', password: PASSWORD })
        .expect(403);
      expect(blocked.body.code).toBe('EMAIL_NOT_VERIFIED');

      const token = tokenFromMail(t.app, 'anna@example.test', '/verificar-email');
      await http().post('/auth/verify-email').send({ token }).expect(200);
      // L'enllaç només es pot fer servir una vegada.
      const reused = await http().post('/auth/verify-email').send({ token }).expect(400);
      expect(reused.body.code).toBe('INVALID_TOKEN');

      const verified = await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(verified.status).toBe('ACTIVE');
      expect(verified.emailVerifiedAt).not.toBeNull();
      await login(t.app, 'anna@example.test');
    });

    it('rejects a registration without the four required consents', async () => {
      const consents = consentDecisions(docs).filter((c) => c.type !== 'HEALTH_DATA');
      const res = await http().post('/auth/register').send(registerBody({ consents })).expect(400);
      expect(res.body).toMatchObject({
        code: 'CONSENT_REQUIRED',
        details: { missing: ['HEALTH_DATA'] },
      });

      const declined = consentDecisions(docs).map((c) =>
        c.type === 'TERMS' ? { ...c, granted: false } : c,
      );
      const res2 = await http()
        .post('/auth/register')
        .send(registerBody({ consents: declined }))
        .expect(400);
      expect(res2.body.code).toBe('CONSENT_REQUIRED');
      expect(await t.prisma.user.count()).toBe(0);
    });

    it('rejects consents given for an outdated version of a legal text', async () => {
      await seedLegalDocuments(t.prisma, '1.1');
      const res = await http().post('/auth/register').send(registerBody()).expect(409);
      expect(res.body.code).toBe('CONSENT_OUTDATED');
    });

    it('validates the input with stable error codes', async () => {
      const res = await http()
        .post('/auth/register')
        .send(registerBody({ email: 'not-an-email', password: 'short', role: 'ADMIN' }))
        .expect(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(Object.keys(res.body.details.fields)).toEqual(
        expect.arrayContaining(['email', 'password', 'role']),
      );

      const future = await http()
        .post('/auth/register')
        .send(registerBody({ birthDate: '2999-01-01' }))
        .expect(400);
      expect(future.body.details).toEqual({ field: 'birthDate' });

      await http()
        .post('/auth/register')
        .send(registerBody({ birthDate: '2001-02-30' }))
        .expect(400);
    });

    it('does not reveal whether an email is already registered', async () => {
      await createUser(t.app, t.prisma, { email: 'anna@example.test' });
      const res = await http().post('/auth/register').send(registerBody()).expect(202);
      expect(res.body).toEqual({ accepted: true });
      expect(await t.prisma.user.count()).toBe(1);
      // El titular rep un correu que l'avisa (i no un de verificació).
      const [mail] = mailbox(t.app).to('anna@example.test');
      expect(mail?.subject).toMatch(/Ja tens un compte/);
    });

    it('resends the verification link and invalidates the previous one', async () => {
      await http().post('/auth/register').send(registerBody()).expect(202);
      const first = tokenFromMail(t.app, 'anna@example.test', '/verificar-email');

      await http()
        .post('/auth/verify-email/resend')
        .send({ email: 'anna@example.test' })
        .expect(202);
      await http()
        .post('/auth/verify-email/resend')
        .send({ email: 'nobody@example.test' })
        .expect(202);

      const second = tokenFromMail(t.app, 'anna@example.test', '/verificar-email');
      expect(second).not.toBe(first);
      await http().post('/auth/verify-email').send({ token: first }).expect(400);
      await http().post('/auth/verify-email').send({ token: second }).expect(200);
    });
  });

  describe('login, refresh and logout', () => {
    beforeEach(async () => {
      await createUser(t.app, t.prisma, { email: 'pau@example.test', fullName: 'Pau Vila' });
    });

    it('logs in with an httpOnly SameSite=Strict refresh cookie restricted to /api/auth', async () => {
      const res = await http()
        .post('/auth/login')
        .send({ email: 'PAU@example.test', password: PASSWORD })
        .expect(200);
      expect(res.body).toMatchObject({
        kind: 'session',
        user: {
          email: 'pau@example.test',
          fullName: 'Pau Vila',
          role: 'PATIENT',
          emailVerified: true,
        },
      });
      expect(res.body.refreshToken).toBeUndefined();
      expect(Date.parse(res.body.accessTokenExpiresAt)).toBeGreaterThan(Date.now());

      const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/auth/);

      const me = await http()
        .get('/me')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);
      expect(me.body).toMatchObject({
        user: { email: 'pau@example.test' },
        patient: { birthDate: adultBirthDate(), guardian: null },
        wardsCount: 0,
      });
    });

    it('rejects wrong credentials with the same error whether or not the user exists', async () => {
      const wrong = await http()
        .post('/auth/login')
        .send({ email: 'pau@example.test', password: 'una-altra-contrasenya' })
        .expect(401);
      const missing = await http()
        .post('/auth/login')
        .send({ email: 'ningu@example.test', password: PASSWORD })
        .expect(401);
      expect(wrong.body).toEqual(missing.body);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    });

    it('answers errors in the language of the request (ADR-089)', async () => {
      const login = (language: string) =>
        http()
          .post('/auth/login')
          .set('Accept-Language', language)
          .send({ email: 'pau@example.test', password: 'una-altra-contrasenya' })
          .expect(401);
      expect((await login('ca')).body.message).toBe("L'email o la contrasenya no són correctes");
      expect((await login('es-ES,es;q=0.9')).body.message).toBe(
        'El email o la contraseña no son correctos',
      );
      expect((await login('en-GB')).body.message).toBe('The email or password is incorrect');

      const invalid = await http()
        .post('/auth/login')
        .set('Accept-Language', 'en')
        .send({ email: 'no-és-un-email' })
        .expect(400);
      expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Invalid data' });
      // Una ruta que no existeix: el text genèric del codi, no el de Nest.
      const missing = await http().get('/nowhere').set('Accept-Language', 'es').expect(404);
      expect(missing.body).toEqual({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'No se ha encontrado lo que buscas.',
      });
    });

    it('requires a valid access token on protected routes', async () => {
      const none = await http().get('/me').expect(401);
      expect(none.body.code).toBe('SESSION_EXPIRED');
      await http().get('/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    });

    it('rotates the refresh token and revokes the whole session when a rotated token is reused', async () => {
      const { refreshCookie: first } = await login(t.app, 'pau@example.test');

      const rotated = await refreshRequest(t.app, first).expect(200);
      expect(rotated.body.kind).toBe('session');
      const second = refreshCookieOf(rotated)!;
      expect(second).not.toBe(first);

      // Dins del marge de gràcia (pestanyes simultànies), reutilitzar-lo no tanca la sessió i
      // l'API indica al client que torni a provar amb la cookie nova…
      const concurrent = await refreshRequest(t.app, first).expect(401);
      expect(concurrent.body.details).toEqual({ retry: true });
      const third = refreshCookieOf(await refreshRequest(t.app, second).expect(200))!;

      // …però fora del marge sí: es considera un robatori i es revoca tota la família.
      await t.prisma.refreshToken.updateMany({
        where: { revokedAt: { not: null } },
        data: { revokedAt: new Date(Date.now() - REFRESH_REUSE_GRACE_MS - 1000) },
      });
      await refreshRequest(t.app, first).expect(401);
      await refreshRequest(t.app, third).expect(401);

      const audit = await t.prisma.auditLog.findMany({ where: { action: 'auth.refresh_reuse' } });
      expect(audit).toHaveLength(1);
    });

    it('requires the anti-CSRF header to refresh with the cookie', async () => {
      const { refreshCookie } = await login(t.app, 'pau@example.test');
      const res = await http()
        .post('/auth/refresh')
        .set('Cookie', `er_rt=${refreshCookie}`)
        .expect(403);
      expect(res.body.code).toBe('CSRF_HEADER_MISSING');
    });

    it('delivers the refresh token in the body to native clients', async () => {
      const res = await http()
        .post('/auth/login')
        .set('X-Client', 'native')
        .send({ email: 'pau@example.test', password: PASSWORD })
        .expect(200);
      expect(res.body.refreshToken).toEqual(expect.any(String));
      expect(refreshCookieOf(res)).toBeUndefined();

      const refreshed = await http()
        .post('/auth/refresh')
        .set('X-Client', 'native')
        .send({ refreshToken: res.body.refreshToken })
        .expect(200);
      expect(refreshed.body.refreshToken).not.toBe(res.body.refreshToken);
    });

    it('logs out: the refresh token stops working and the cookie is cleared', async () => {
      const { refreshCookie } = await login(t.app, 'pau@example.test');
      const res = await http()
        .post('/auth/logout')
        .set('Cookie', `er_rt=${refreshCookie}`)
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .expect(204);
      expect(([] as string[]).concat(res.headers['set-cookie'] ?? [])[0]).toMatch(/er_rt=;/);
      const after = await refreshRequest(t.app, refreshCookie).expect(401);
      expect(after.body.details).toBeUndefined();
    });

    it('locks the account progressively after five consecutive failures', async () => {
      for (let attempt = 1; attempt <= 5; attempt++) {
        await http()
          .post('/auth/login')
          .send({ email: 'pau@example.test', password: 'incorrecta-' + attempt })
          .expect(401);
      }
      const locked = await http()
        .post('/auth/login')
        .send({ email: 'pau@example.test', password: PASSWORD })
        .expect(423);
      expect(locked.body.code).toBe('ACCOUNT_LOCKED');
      expect(locked.body.details.retryAfterSeconds).toBeGreaterThan(0);

      // Quan passa el bloqueig, la contrasenya correcta funciona i el comptador es reinicia.
      await t.prisma.user.update({
        where: { email: 'pau@example.test' },
        data: { lockedUntil: new Date(Date.now() - 1000) },
      });
      await login(t.app, 'pau@example.test');
      const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'pau@example.test' } });
      expect(user).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
      expect(await t.prisma.auditLog.count({ where: { action: 'auth.login_failed' } })).toBe(5);
    });

    it('denies blocked accounts and their refresh tokens', async () => {
      const { refreshCookie } = await login(t.app, 'pau@example.test');
      await t.prisma.user.update({
        where: { email: 'pau@example.test' },
        data: { status: 'BLOCKED' },
      });
      const res = await http()
        .post('/auth/login')
        .send({ email: 'pau@example.test', password: PASSWORD })
        .expect(403);
      expect(res.body.code).toBe('ACCOUNT_BLOCKED');
      await refreshRequest(t.app, refreshCookie).expect(401);
    });
  });

  describe('password recovery', () => {
    beforeEach(async () => {
      await createUser(t.app, t.prisma, { email: 'pau@example.test' });
    });

    it('resets the password with the emailed link and closes every session', async () => {
      const { refreshCookie } = await login(t.app, 'pau@example.test');
      await http().post('/auth/password/forgot').send({ email: 'pau@example.test' }).expect(202);
      await http().post('/auth/password/forgot').send({ email: 'ningu@example.test' }).expect(202);
      expect(mailbox(t.app).to('ningu@example.test')).toHaveLength(0);

      const token = tokenFromMail(t.app, 'pau@example.test', '/restablir-contrasenya');
      await http()
        .post('/auth/password/reset')
        .send({ token, password: 'una-contrasenya-nova' })
        .expect(200);

      await refreshRequest(t.app, refreshCookie).expect(401);
      await http()
        .post('/auth/login')
        .send({ email: 'pau@example.test', password: PASSWORD })
        .expect(401);
      await login(t.app, 'pau@example.test', 'una-contrasenya-nova');
      await http()
        .post('/auth/password/reset')
        .send({ token, password: 'una-altra-contrasenya' })
        .expect(400);
    });

    it('sends professionals to the backoffice to reset the password', async () => {
      await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
      await http().post('/auth/password/forgot').send({ email: 'fisio@example.test' }).expect(202);
      const [mail] = mailbox(t.app).to('fisio@example.test');
      expect(mail?.text).toContain('http://localhost:4200/restablir-contrasenya?token=');
    });
  });

  it('answers professionals with a second-factor challenge instead of a session', async () => {
    await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
    const res = await http()
      .post('/auth/login')
      .send({ email: 'fisio@example.test', password: PASSWORD })
      .expect(200);
    expect(res.body).toEqual({
      kind: 'mfa',
      mfaToken: expect.any(String),
      enrollmentRequired: true,
    });
    expect(refreshCookieOf(res)).toBeUndefined();
    // El token del segon factor no serveix com a access token.
    await http().get('/me').set('Authorization', `Bearer ${res.body.mfaToken}`).expect(401);
  });
});

describe('Auth rate limiting (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp(withRateLimits(1000, 3));
    await t.prisma.rateLimitBucket.deleteMany();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('limits the authentication endpoints per IP', async () => {
    for (let i = 0; i < 3; i++) {
      await request(t.app.getHttpServer())
        .post('/auth/password/forgot')
        .send({ email: 'x@example.test' })
        .expect(202);
    }
    const res = await request(t.app.getHttpServer())
      .post('/auth/password/forgot')
      .send({ email: 'x@example.test' })
      .expect(429);
    expect(res.body.code).toBe('RATE_LIMITED');

    // El refresh no hi compta (cada càrrega de l'app en fa un i exigeix un token de 256 bits).
    for (let i = 0; i < 5; i++) {
      await request(t.app.getHttpServer())
        .post('/auth/refresh')
        .set('X-Requested-With', 'e-rehab')
        .expect(401);
    }

    // El límit estricte només és a les rutes amb @StrictRateLimit() (ADR-067).
    for (let i = 0; i < 5; i++) await request(t.app.getHttpServer()).get('/config').expect(200);
    for (let i = 0; i < 3; i++) {
      await request(t.app.getHttpServer())
        .post('/auth/email-change/confirm')
        .send({ token: 'x'.repeat(43) })
        .expect(400);
    }
    await request(t.app.getHttpServer())
      .post('/auth/email-change/confirm')
      .send({ token: 'x'.repeat(43) })
      .expect(429);
  });
});
