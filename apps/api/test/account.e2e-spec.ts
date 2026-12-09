import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSearchText } from '../src/catalog/search-text';
import { DataCipher } from '../src/crypto/data-cipher.service';
import type { User } from '../src/generated/prisma/client';
import { localDateOf } from '../src/plans/local-time';
import { StorageService } from '../src/storage/storage.service';
import type { DataExport } from '../src/users/data-export.service';
import {
  consentDecisions,
  createUser,
  login,
  mailbox,
  PASSWORD,
  seedLegalDocuments,
  tokenFor,
  tokenFromMail,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(100, 2),
]);

describe('Profile, GDPR rights and guardians (e2e)', () => {
  let t: TestApp;
  let admin: User;
  let physio: User;
  let patient: User;

  const http = () => request(t.app.getHttpServer());
  const auth = (user: User) => `Bearer ${tokenFor(t.app, user)}`;
  const as = (user: User) => ({
    get: (url: string) => http().get(url).set('Authorization', auth(user)),
    post: (url: string) => http().post(url).set('Authorization', auth(user)),
    patch: (url: string) => http().patch(url).set('Authorization', auth(user)),
    put: (url: string) => http().put(url).set('Authorization', auth(user)),
    delete: (url: string) => http().delete(url).set('Authorization', auth(user)),
  });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    physio = await createUser(t.app, t.prisma, {
      email: 'fisio@example.test',
      role: 'PHYSIO',
      fullName: 'Marta Fisio',
    });
    patient = await createUser(t.app, t.prisma, {
      email: 'clara@example.test',
      fullName: 'Clara Pacient',
    });
    await t.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
    });
  });

  async function uploadPhoto(user: User): Promise<string> {
    const requested = await as(user)
      .post('/me/photo')
      .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
      .expect(201);
    await http()
      .put(requested.body.upload.url)
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(204);
    return requested.body.asset.id as string;
  }

  describe('profile (RF-12)', () => {
    it('updates the profile with sensible limits and keeps minors behind a guardian', async () => {
      const res = await as(patient)
        .patch('/me')
        .send({
          fullName: 'Clara Vidal',
          heightCm: 168,
          weightKg: 61.5,
          usualSport: 'Natació',
          locale: 'es',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        user: { fullName: 'Clara Vidal', locale: 'es' },
        patient: { heightCm: 168, weightKg: 61.5, usualSport: 'Natació', photoUrl: null },
        pendingEmail: null,
      });
      await as(patient).patch('/me').send({ heightCm: 49 }).expect(400);
      await as(patient).patch('/me').send({ weightKg: 301 }).expect(400);
      await as(patient).patch('/me').send({ email: 'x@example.test' }).expect(400);
      const minorYear = new Date().getUTCFullYear() - 10;
      const minor = await as(patient)
        .patch('/me')
        .send({ birthDate: `${minorYear}-01-01` });
      expect(minor.status).toBe(409);
      expect(minor.body.code).toBe('GUARDIAN_REQUIRED');
      // Esborrar un camp opcional.
      const cleared = await as(patient).patch('/me').send({ usualSport: null }).expect(200);
      expect(cleared.body.patient.usualSport).toBeNull();
      await as(physio).patch('/me').send({ heightCm: 170 }).expect(400);
    });

    it('changes the email only after confirming it from the new address', async () => {
      await as(patient).post('/me/email').send({ email: 'fisio@example.test' }).expect(409);
      const res = await as(patient)
        .post('/me/email')
        .send({ email: 'Clara.Nova@Example.test' })
        .expect(200);
      expect(res.body).toMatchObject({
        user: { email: 'clara@example.test' },
        pendingEmail: 'clara.nova@example.test',
      });
      const token = tokenFromMail(t.app, 'clara.nova@example.test', '/confirmar-email');
      await http().post('/auth/email-change/confirm').send({ token }).expect(200);
      await http().post('/auth/email-change/confirm').send({ token }).expect(400);
      const me = await as(patient).get('/me').expect(200);
      expect(me.body).toMatchObject({
        user: { email: 'clara.nova@example.test' },
        pendingEmail: null,
      });
      await login(t.app, 'clara.nova@example.test', PASSWORD);
    });

    it('stores a profile photo (real image type, own uploads only) and replaces it', async () => {
      const first = await uploadPhoto(patient);
      const res = await as(patient).post(`/me/photo/${first}/complete`).expect(200);
      expect(res.body.patient.photoUrl).toContain('/media/');
      const firstKey = (await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: first } })).key;

      const second = await uploadPhoto(patient);
      await as(patient).post(`/me/photo/${second}/complete`).expect(200);
      const storage = t.app.get(StorageService).backend;
      expect(await storage.size(firstKey)).toBeNull();
      expect(await t.prisma.mediaAsset.count({ where: { scope: 'PROFILE' } })).toBe(1);

      // La foto també la veu el fisioterapeuta a la fitxa.
      const card = await as(physio).get(`/bo/patients/${patient.id}`).expect(200);
      expect(card.body.photoUrl).toContain('/media/');

      const other = await createUser(t.app, t.prisma, { email: 'altre@example.test' });
      await as(other).post(`/me/photo/${second}/complete`).expect(404);
      await as(patient)
        .post('/me/photo')
        .send({ kind: 'VIDEO', mimeType: 'video/mp4', sizeBytes: 100 })
        .expect(400);
      const removed = await as(patient).delete('/me/photo').expect(200);
      expect(removed.body.patient.photoUrl).toBeNull();
    });
  });

  /** Pla, sessió feta amb valoració i foto, xat i tele-consulta amb notes de l'equip. */
  async function patientWithHistory(): Promise<{ planId: string; photoKey: string }> {
    const zone = await t.prisma.bodyZone.create({
      data: {
        slug: 'espatlla',
        name: { ca: 'Espatlla', es: 'Hombro' },
        svgRegionIds: ['shoulder-l'],
        view: 'FRONT',
        cocreationGroup: 'EESS',
        searchText: 'espatlla',
      },
    });
    const exercise = await t.prisma.exercise.create({
      data: {
        title: { ca: 'Pèndol' },
        description: { ca: 'Pèndol' },
        precautions: { ca: 'Sense dolor' },
        defaultLoad: { sets: 3, reps: 10 },
        searchText: buildSearchText({ ca: 'Pèndol' }),
        status: 'PUBLISHED',
        authorId: admin.id,
        validatedById: physio.id,
      },
    });
    const treatment = await t.prisma.treatment.create({
      data: {
        zoneId: zone.id,
        name: { ca: "Tendinopatia de l'espatlla" },
        pathology: { ca: 'Tendinopatia' },
        description: { ca: 'Fase 1' },
        searchText: 'tendinopatia',
        status: 'PUBLISHED',
        authorId: admin.id,
        exercises: { create: [{ exerciseId: exercise.id, order: 0 }] },
      },
    });
    const today = localDateOf(new Date());
    const plan = await as(physio)
      .post('/bo/plans')
      .send({
        patientId: patient.id,
        goal: 'Aixecar el braç',
        startDate: today,
        phases: [
          {
            treatmentId: treatment.id,
            durationDays: 7,
            weekdays: [1, 2, 3, 4, 5, 6, 7],
            suggestedTime: '23:59',
          },
        ],
      })
      .expect(201);
    const [session] = (await as(patient).get(`/sessions?from=${today}&to=${today}`).expect(200))
      .body as { id: string }[];
    await as(patient)
      .post(`/sessions/${session!.id}/complete`)
      .send({ exercises: [{ id: exercise.id, done: true }] })
      .expect(200);
    const requested = await as(patient)
      .post(`/sessions/${session!.id}/feedback/attachments`)
      .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
      .expect(201);
    await http()
      .put(requested.body.upload.url)
      .set('Content-Type', 'image/png')
      .send(PNG)
      .expect(204);
    const attachmentId = requested.body.asset.id as string;
    await as(patient)
      .post(`/sessions/${session!.id}/feedback/attachments/${attachmentId}/complete`)
      .expect(200);
    await as(patient)
      .post(`/sessions/${session!.id}/feedback`)
      .send({
        id: randomUUID(),
        rating: 3,
        hasDoubt: false,
        comment: 'Em fa mal',
        attachmentIds: [attachmentId],
      })
      .expect(200);
    const conversation = await as(patient).get('/conversations/mine').expect(200);
    await as(patient)
      .post(`/conversations/${conversation.body.id}/messages`)
      .send({ id: randomUUID(), kind: 'TEXT', body: 'Tinc un dubte amb el pèndol' })
      .expect(201);
    const cipher = t.app.get(DataCipher);
    await t.prisma.teleconsultation.create({
      data: {
        patientId: patient.id,
        physioId: physio.id,
        requestedById: patient.id,
        origin: 'PATIENT',
        reasonEnc: cipher.encrypt('Revisar el moviment'),
        preferredSlots: [],
        status: 'COMPLETED',
        scheduledAt: new Date(Date.now() - 86_400_000),
        provider: 'MEET',
        meetingUrlEnc: cipher.encrypt('https://meet.google.com/abc-defg-hij'),
        outcomeNotesEnc: cipher.encrypt("Nota interna de l'equip"),
        completedAt: new Date(),
      },
    });
    // El fisioterapeuta consulta la fitxa: surt a «qui ha accedit a les meves dades».
    await as(physio).get(`/bo/patients/${patient.id}`).expect(200);
    const photo = await uploadPhoto(patient);
    await as(patient).post(`/me/photo/${photo}/complete`).expect(200);
    const photoKey = (await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: photo } })).key;
    return { planId: plan.body.id as string, photoKey };
  }

  describe('history and export', () => {
    it('lists the injury history', async () => {
      const { planId } = await patientWithHistory();
      const res = await as(patient).get('/me/history').set('Accept-Language', 'es').expect(200);
      expect(res.body).toEqual([
        expect.objectContaining({
          planId,
          status: 'ACTIVE',
          zones: ['Hombro'],
          treatments: ["Tendinopatia de l'espatlla"],
          sessionsDone: 1,
          sessionsTotal: 7,
          decision: null,
          finalQuestionnaireAnswered: false,
        }),
      ]);
    });

    it('exports every personal datum as JSON and PDF, without the team notes', async () => {
      await patientWithHistory();
      const res = await as(patient).get('/me/export').expect(200);
      expect(res.headers['content-disposition']).toMatch(
        /attachment; filename="fisiorecuperacion-dades-/,
      );
      const data = JSON.parse(res.text) as DataExport;
      expect(data.account).toMatchObject({
        email: 'clara@example.test',
        fullName: 'Clara Pacient',
      });
      expect(data.profile).toMatchObject({ photo: true });
      expect(data.consents).toEqual([
        expect.objectContaining({ type: 'HEALTH_DATA', granted: true }),
      ]);
      const plan = data.plans[0] as { phases: { sessions: { status: string }[] }[] };
      const session = plan.phases[0]!.sessions.find((s) => s.status === 'DONE');
      expect(session).toMatchObject({
        exercisesDone: ['Pèndol'],
        feedback: { rating: 3, comment: 'Em fa mal', attachments: [{ kind: 'IMAGE' }] },
      });
      expect(data.alerts).toEqual([expect.objectContaining({ type: 'LOW_RATING' })]);
      // Amb la resposta automàtica, si és fora d'horari.
      expect(data.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ body: 'Tinc un dubte amb el pèndol', from: 'Clara Pacient' }),
        ]),
      );
      expect(data.teleconsultations).toEqual([
        expect.objectContaining({ status: 'COMPLETED', reason: 'Revisar el moviment' }),
      ]);
      expect(res.text).not.toContain("Nota interna de l'equip");
      expect(data.accessLog).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ who: 'Marta Fisio', action: 'patient.read' }),
        ]),
      );

      const pdf = await as(patient)
        .get('/me/export?format=pdf')
        .buffer(true)
        .parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
      const body = pdf.body as Buffer;
      expect(body.subarray(0, 5).toString()).toBe('%PDF-');
      expect(body.toString('latin1').match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
      expect(await t.prisma.auditLog.count({ where: { action: 'account.export' } })).toBe(2);
    });
  });

  describe('deletion (ADR-055)', () => {
    it('anonymises the account, purges its files and keeps the pseudonymised clinical record', async () => {
      const { planId, photoKey } = await patientWithHistory();
      const feedbackKey = (
        await t.prisma.mediaAsset.findFirstOrThrow({ where: { scope: 'FEEDBACK' } })
      ).key;
      const token = auth(patient);
      await as(patient).delete('/me').send({ password: 'una-altra-contrasenya' }).expect(403);
      await as(patient).delete('/me').send({ password: PASSWORD }).expect(204);

      const user = await t.prisma.user.findUniqueOrThrow({
        where: { id: patient.id },
        include: { patientProfile: true },
      });
      expect(user).toMatchObject({
        status: 'DELETED',
        email: `deleted-${patient.id}@deleted.invalid`,
        fullName: 'Usuari suprimit',
        passwordHash: null,
        googleSub: null,
      });
      expect(user.deletedAt).not.toBeNull();
      expect(user.patientProfile).toMatchObject({
        heightCm: null,
        weightKg: null,
        usualSport: null,
        photoKey: null,
      });
      expect(user.patientProfile!.birthDate.toISOString().slice(5, 10)).toBe('01-01');

      const storage = t.app.get(StorageService).backend;
      expect(await storage.size(photoKey)).toBeNull();
      expect(await storage.size(feedbackKey)).toBeNull();
      expect(await t.prisma.mediaAsset.count({ where: { scope: { not: 'CATALOG' } } })).toBe(0);

      // L'access token deixa de valer a l'instant i ja no es pot entrar.
      await http().get('/me').set('Authorization', token).expect(401);
      await http()
        .post('/auth/login')
        .send({ email: 'clara@example.test', password: PASSWORD })
        .expect(401);
      expect(await t.prisma.refreshToken.count({ where: { userId: patient.id } })).toBe(0);

      // El fisioterapeuta ja no el veu; l'historial clínic es conserva seudonimitzat.
      await as(physio).get(`/bo/patients/${patient.id}`).expect(404);
      expect(
        await t.prisma.treatmentPlan.findUniqueOrThrow({ where: { id: planId } }),
      ).toMatchObject({
        status: 'FINISHED',
      });
      expect(await t.prisma.sessionFeedback.count()).toBe(1);
      expect(await t.prisma.message.count()).toBeGreaterThanOrEqual(1);
      expect(await t.prisma.consent.count({ where: { userId: patient.id } })).toBe(1);
      expect(await t.prisma.scheduledSession.count({ where: { status: 'PENDING' } })).toBe(0);

      const [mail] = mailbox(t.app).to('clara@example.test');
      expect(mail?.subject).toContain("S'ha suprimit el teu compte");
      expect(await t.prisma.auditLog.count({ where: { action: 'account.delete' } })).toBe(1);
    });

    it('asks Google-only accounts to type the word, and keeps professionals and guardians with wards out', async () => {
      await t.prisma.user.update({ where: { id: patient.id }, data: { passwordHash: null } });
      await as(patient).delete('/me').send({ confirmation: 'sí' }).expect(400);
      await as(patient).delete('/me').send({ confirmation: 'eliminar' }).expect(204);

      await as(physio).delete('/me').send({ password: PASSWORD }).expect(403);
      const guardian = await createUser(t.app, t.prisma, {
        email: 'tutor@example.test',
        role: 'GUARDIAN',
      });
      const minor = await createUser(t.app, t.prisma, {
        email: 'minor@example.test',
        birthDate: `${new Date().getUTCFullYear() - 13}-04-04`,
      });
      await t.prisma.patientProfile.update({
        where: { userId: minor.id },
        data: { guardianUserId: guardian.id },
      });
      await as(guardian).delete('/me').send({ password: PASSWORD }).expect(409);
      await as(guardian).delete(`/me/wards/${minor.id}`).send({ password: PASSWORD }).expect(204);
      expect((await t.prisma.user.findUniqueOrThrow({ where: { id: minor.id } })).status).toBe(
        'DELETED',
      );
      await as(guardian).delete('/me').send({ password: PASSWORD }).expect(204);
    });
  });

  describe('consents and other rights', () => {
    it('stops health-data processing when that consent is revoked', async () => {
      const docs = await seedLegalDocuments(t.prisma);
      await as(patient)
        .post('/me/consents')
        .send({ consents: consentDecisions(docs) })
        .expect(201);
      await as(patient).get('/me/summary').expect(200);
      await as(patient)
        .post('/me/consents')
        .send({
          consents: [
            { type: 'ANALYTICS', granted: false },
            { type: 'HEALTH_DATA', granted: false },
          ],
        })
        .expect(201);
      const blocked = await as(patient).get('/me/summary');
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('CONSENT_REQUIRED');
      const me = await as(patient).get('/me').expect(200);
      expect(me.body.pendingConsents).toContain('HEALTH_DATA');
      await as(patient)
        .post('/me/consents')
        .send({
          consents: [{ type: 'HEALTH_DATA', granted: true, documentId: docs.HEALTH_DATA.id }],
        })
        .expect(201);
      await as(patient).get('/me/summary').expect(200);
    });

    it('records objection and restriction requests and tells the DPO', async () => {
      await as(patient).post('/me/rights-requests').send({ type: 'DELETE_ALL' }).expect(400);
      await as(patient)
        .post('/me/rights-requests')
        .send({ type: 'OBJECTION', message: 'No vull rebre comunicacions' })
        .expect(201);
      const list = await as(patient).get('/me/rights-requests').expect(200);
      expect(list.body).toEqual([
        expect.objectContaining({
          type: 'OBJECTION',
          status: 'OPEN',
          message: 'No vull rebre comunicacions',
        }),
      ]);
      const stored = await t.prisma.dataRightsRequest.findFirstOrThrow();
      expect(stored.messageEnc).not.toContain('comunicacions');
      const [mail] = mailbox(t.app).to('dpd@example.test');
      expect(mail?.text).toContain('Oposició al tractament');
      expect(mail?.text).not.toContain('No vull rebre comunicacions');
    });
  });

  describe('guardians (RF-LEG-2)', () => {
    it('shows the ward’s activity and teleconsultations and accepts texts on their behalf', async () => {
      const docs = await seedLegalDocuments(t.prisma);
      const guardian = await createUser(t.app, t.prisma, {
        email: 'tutor@example.test',
        role: 'GUARDIAN',
      });
      const otherGuardian = await createUser(t.app, t.prisma, {
        email: 'altre-tutor@example.test',
        role: 'GUARDIAN',
      });
      const minor = await createUser(t.app, t.prisma, {
        email: 'nil@example.test',
        fullName: 'Nil',
        birthDate: `${new Date().getUTCFullYear() - 14}-02-02`,
      });
      await t.prisma.patientProfile.update({
        where: { userId: minor.id },
        data: { guardianUserId: guardian.id },
      });

      const wards = await as(guardian).get('/me/wards').expect(200);
      expect(wards.body).toEqual([
        expect.objectContaining({
          id: minor.id,
          pendingConsents: expect.arrayContaining(['INFORMED', 'TERMS', 'PRIVACY']),
        }),
      ]);
      const before = await as(guardian).get(`/me/wards/${minor.id}/consents`).expect(200);
      expect(before.body.pending).toEqual(expect.arrayContaining(['INFORMED', 'TERMS', 'PRIVACY']));
      await as(otherGuardian).get(`/me/wards/${minor.id}/consents`).expect(404);
      await as(otherGuardian)
        .post(`/me/wards/${minor.id}/consents`)
        .send({ consents: consentDecisions(docs) })
        .expect(404);
      await as(guardian)
        .post(`/me/wards/${minor.id}/consents`)
        .send({ consents: consentDecisions(docs) })
        .expect(201);
      expect((await as(guardian).get('/me/wards').expect(200)).body[0].pendingConsents).toEqual([]);
      const after = await as(guardian).get(`/me/wards/${minor.id}/consents`).expect(200);
      expect(after.body.pending).toEqual([]);
      const consent = await t.prisma.consent.findFirstOrThrow({
        where: { userId: minor.id, type: 'TERMS' },
      });
      expect(consent.grantedById).toBe(guardian.id);

      const summary = await as(guardian).get(`/me/wards/${minor.id}/summary`).expect(200);
      expect(summary.body).toMatchObject({ today: [], plans: [] });
      await as(guardian).get(`/me/wards/${minor.id}/teleconsultations`).expect(200);
      await as(guardian).get(`/me/wards/${minor.id}/export`).expect(200);

      await as(otherGuardian).get(`/me/wards/${minor.id}/summary`).expect(404);
      await as(patient).get(`/me/wards/${minor.id}/summary`).expect(403);
      // Un tutor nou no ha d'acceptar els textos de pacient per a ell mateix.
      expect((await as(guardian).get('/me').expect(200)).body.pendingConsents).toEqual(
        expect.not.arrayContaining(['HEALTH_DATA', 'INFORMED']),
      );
    });
  });

  describe('languages (ADR-052)', () => {
    it('writes emails in the user’s language and answers in the request language', async () => {
      await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'es' } });
      await http().post('/auth/password/forgot').send({ email: 'clara@example.test' }).expect(202);
      const [mail] = mailbox(t.app).to('clara@example.test');
      expect(mail?.subject).toContain('Restablece la contraseña');
      expect(mail?.text).toContain('no sustituye la atención personalizada');

      const info = await as(patient)
        .get('/chat/info')
        .set('Accept-Language', 'en-GB,en;q=0.9')
        .expect(200);
      expect(info.body.slaText).toBe('2 days');
    });
  });
});
