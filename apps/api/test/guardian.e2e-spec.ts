import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  consentDecisions,
  createUser,
  type LegalDocs,
  login,
  mailbox,
  minorBirthDate,
  PASSWORD,
  refreshCookieOf,
  seedLegalDocuments,
  tokenFor,
  tokenFromMail,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** RF-LEG-2: els menors de 16 anys necessiten un tutor verificat que accepti els consentiments. */
describe('Minors and guardians (e2e)', () => {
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

  const registerMinor = (overrides: Record<string, unknown> = {}) =>
    http()
      .post('/auth/register')
      .send({
        email: 'nil@example.test',
        password: PASSWORD,
        fullName: 'Nil Soler',
        birthDate: minorBirthDate(),
        consents: [],
        guardianEmail: 'mare@example.test',
        ...overrides,
      });

  it("requires the guardian's email for under-16s", async () => {
    const res = await registerMinor({ guardianEmail: undefined }).expect(400);
    expect(res.body.code).toBe('GUARDIAN_EMAIL_REQUIRED');
    const same = await registerMinor({ guardianEmail: 'nil@example.test' }).expect(400);
    expect(same.body.code).toBe('GUARDIAN_EMAIL_REQUIRED');
  });

  it('blocks the minor until the guardian accepts, then activates the account', async () => {
    await registerMinor().expect(202);
    const minor = await t.prisma.user.findUniqueOrThrow({ where: { email: 'nil@example.test' } });
    expect(minor.status).toBe('PENDING_GUARDIAN');
    expect(await t.prisma.consent.count({ where: { userId: minor.id } })).toBe(0);

    // El menor confirma el seu email, però continua bloquejat sense tutor.
    const verify = tokenFromMail(t.app, 'nil@example.test', '/verificar-email');
    await http().post('/auth/verify-email').send({ token: verify }).expect(200);
    const blocked = await http()
      .post('/auth/login')
      .send({ email: 'nil@example.test', password: PASSWORD })
      .expect(403);
    expect(blocked.body.code).toBe('GUARDIAN_REQUIRED');

    // El tutor rep la invitació i en veu el resum.
    const invitation = tokenFromMail(t.app, 'mare@example.test', '/tutor');
    const preview = await http().get(`/guardian/invitations/${invitation}`).expect(200);
    expect(preview.body).toMatchObject({
      minorName: 'Nil Soler',
      guardianEmail: 'mare@example.test',
      guardianHasAccount: false,
    });

    // Sense els consentiments obligatoris no es pot acceptar.
    const incomplete = await http()
      .post(`/guardian/invitations/${invitation}/accept`)
      .send({
        consents: consentDecisions(docs).filter((c) => c.type !== 'INFORMED'),
        fullName: 'Marta Soler',
        password: PASSWORD,
      })
      .expect(400);
    expect(incomplete.body.code).toBe('CONSENT_REQUIRED');

    // El tutor crea el seu compte i accepta en nom del menor: se li obre sessió.
    const accepted = await http()
      .post(`/guardian/invitations/${invitation}/accept`)
      .send({ consents: consentDecisions(docs), fullName: 'Marta Soler', password: PASSWORD })
      .expect(200);
    expect(accepted.body).toMatchObject({
      minorActive: true,
      session: { kind: 'session', user: { email: 'mare@example.test', role: 'GUARDIAN' } },
    });
    expect(refreshCookieOf(accepted)).toBeTruthy();

    const guardian = await t.prisma.user.findUniqueOrThrow({
      where: { email: 'mare@example.test' },
    });
    const minorConsents = await t.prisma.consent.findMany({ where: { userId: minor.id } });
    expect(minorConsents).toHaveLength(6);
    expect(minorConsents.every((c) => c.grantedById === guardian.id)).toBe(true);

    // L'enllaç ja no serveix, i ara el menor sí que pot entrar.
    await http().get(`/guardian/invitations/${invitation}`).expect(400);
    const { accessToken } = await login(t.app, 'nil@example.test');
    const me = await http().get('/me').set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(me.body.patient.guardian).toEqual({ fullName: 'Marta Soler' });

    // El tutor veu el menor a càrrec; el menor no pot canviar els seus consentiments.
    const wards = await http()
      .get('/me/wards')
      .set('Authorization', `Bearer ${accepted.body.session.accessToken}`)
      .expect(200);
    expect(wards.body).toEqual([
      {
        id: minor.id,
        fullName: 'Nil Soler',
        birthDate: minorBirthDate(),
        status: 'ACTIVE',
        pendingConsents: [],
      },
    ]);
    await http()
      .post('/me/consents')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ consents: [{ type: 'MARKETING', granted: true }] })
      .expect(403);
  });

  it('asks a guardian who already has an account to log in before accepting', async () => {
    await createUser(t.app, t.prisma, { email: 'mare@example.test', fullName: 'Marta Soler' });
    await createUser(t.app, t.prisma, { email: 'altre@example.test' });
    await registerMinor().expect(202);
    const invitation = tokenFromMail(t.app, 'mare@example.test', '/tutor');

    const preview = await http().get(`/guardian/invitations/${invitation}`).expect(200);
    expect(preview.body.guardianHasAccount).toBe(true);

    const anonymous = await http()
      .post(`/guardian/invitations/${invitation}/accept`)
      .send({ consents: consentDecisions(docs) })
      .expect(401);
    expect(anonymous.body.code).toBe('GUARDIAN_LOGIN_REQUIRED');

    // Amb un altre compte tampoc.
    const other = await login(t.app, 'altre@example.test');
    await http()
      .post(`/guardian/invitations/${invitation}/accept`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ consents: consentDecisions(docs) })
      .expect(401);

    const { accessToken } = await login(t.app, 'mare@example.test');
    const res = await http()
      .post(`/guardian/invitations/${invitation}/accept`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ consents: consentDecisions(docs) })
      .expect(200);
    // El menor encara no ha confirmat el seu email: passa a pendent de verificació.
    expect(res.body).toEqual({ minorActive: false });
    const minor = await t.prisma.user.findUniqueOrThrow({ where: { email: 'nil@example.test' } });
    expect(minor.status).toBe('PENDING_VERIFICATION');
  });

  it('needs a name and a password for a new guardian and refuses accounts that cannot be one', async () => {
    await registerMinor().expect(202);
    const minor = await t.prisma.user.findUniqueOrThrow({ where: { email: 'nil@example.test' } });
    const invitation = tokenFromMail(t.app, 'mare@example.test', '/tutor');
    const accept = () => http().post(`/guardian/invitations/${invitation}/accept`);

    const missing = await accept()
      .send({ consents: consentDecisions(docs), fullName: 'Marta Soler' })
      .expect(400);
    expect(missing.body.code).toBe('VALIDATION_FAILED');
    expect(await t.prisma.user.count({ where: { email: 'mare@example.test' } })).toBe(0);

    // L'email de la invitació és d'un professional o d'un compte bloquejat: no pot fer de tutor.
    const physio = await createUser(t.app, t.prisma, {
      email: 'mare@example.test',
      role: 'PHYSIO',
    });
    const professional = await accept()
      .set('Authorization', `Bearer ${tokenFor(t.app, physio)}`)
      .send({ consents: consentDecisions(docs) })
      .expect(403);
    expect(professional.body.code).toBe('FORBIDDEN');
    await t.prisma.user.update({
      where: { id: physio.id },
      data: { role: 'GUARDIAN', status: 'BLOCKED' },
    });
    await accept()
      .set('Authorization', `Bearer ${tokenFor(t.app, { id: physio.id, role: 'GUARDIAN' })}`)
      .send({ consents: consentDecisions(docs) })
      .expect(403);

    // Res no ha canviat: el menor continua sense tutor ni consentiments, i l'enllaç encara val.
    expect(await t.prisma.consent.count({ where: { userId: minor.id } })).toBe(0);
    expect(
      (await t.prisma.patientProfile.findUniqueOrThrow({ where: { userId: minor.id } }))
        .guardianUserId,
    ).toBeNull();
    await http().get(`/guardian/invitations/${invitation}`).expect(200);
  });

  it('rejects expired invitations', async () => {
    await registerMinor().expect(202);
    const invitation = tokenFromMail(t.app, 'mare@example.test', '/tutor');
    await t.prisma.guardianInvitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    const res = await http().get(`/guardian/invitations/${invitation}`).expect(400);
    expect(res.body.code).toBe('INVALID_TOKEN');
  });
});
