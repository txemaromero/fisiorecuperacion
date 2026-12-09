import { randomUUID } from 'node:crypto';
import ICAL from 'ical.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AnalyticsService } from '../src/analytics/analytics.module';
import { buildSearchText } from '../src/catalog/search-text';
import { ChatSlaService } from '../src/chat/chat-sla.service';
import type { Treatment, User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { finalQuestionnaireData } from '../src/plans/final-questionnaire';
import { PlanJobsService } from '../src/plans/plan-jobs.service';
import { TeleconsultationRemindersService } from '../src/teleconsultations/teleconsultation-reminders.service';
import { createUser, mailbox, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Rellotge simulat: dilluns 16 de novembre de 2026 (hora d'hivern, UTC+1). */
class FakeClock extends Clock {
  current = new Date('2026-11-16T09:00:00Z');
  override now(): Date {
    return new Date(this.current);
  }
  /** Instant en hora local de Madrid (novembre: UTC+1). */
  set(localDateTime: string): void {
    this.current = new Date(`${localDateTime}:00+01:00`);
  }
}

const MON = '2026-11-16';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(100, 2),
]);

describe('Plans, sessions and alerts (e2e)', () => {
  let t: TestApp;
  const clock = new FakeClock();
  let editor: User;
  let physio: User;
  let otherPhysio: User;
  let admin: User;
  let patient: User;
  let phase1: Treatment;
  let phase2: Treatment;
  let draftTreatment: Treatment;
  let exerciseA: string;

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
    t = await createTestApp((builder) => builder.overrideProvider(Clock).useValue(clock));
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    clock.set(`${MON}T10:00`);
    editor = await createUser(t.app, t.prisma, {
      email: 'editor@example.test',
      role: 'CONTENT_EDITOR',
    });
    physio = await createUser(t.app, t.prisma, {
      email: 'fisio@example.test',
      role: 'PHYSIO',
      fullName: 'Marta Fisio',
    });
    otherPhysio = await createUser(t.app, t.prisma, {
      email: 'altre@example.test',
      role: 'PHYSIO',
    });
    admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    patient = await createUser(t.app, t.prisma, {
      email: 'anna@example.test',
      fullName: 'Anna Pacient',
    });
    await t.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
    });

    const zone = await t.prisma.bodyZone.create({
      data: {
        slug: 'genoll',
        name: { ca: 'Genoll' },
        svgRegionIds: ['knee-l'],
        view: 'FRONT',
        cocreationGroup: 'EEII',
        searchText: 'genoll',
      },
    });
    const exercise = (title: string) =>
      t.prisma.exercise.create({
        data: {
          title: { ca: title },
          description: { ca: title },
          precautions: { ca: 'Atura’t si fa mal.' },
          defaultLoad: { sets: 3, reps: 10, restSec: 30 },
          searchText: buildSearchText({ ca: title }),
          status: 'PUBLISHED',
          authorId: editor.id,
          validatedById: physio.id,
        },
      });
    const [a, b, c] = await Promise.all([
      exercise('Flexió'),
      exercise('Extensió'),
      exercise('Pont'),
    ]);
    exerciseA = a.id;
    const treatment = (name: string, phase: number, ids: string[], status = 'PUBLISHED' as const) =>
      t.prisma.treatment.create({
        data: {
          zoneId: zone.id,
          name: { ca: name },
          pathology: { ca: 'Pròtesi de genoll' },
          description: { ca: name },
          phase,
          searchText: buildSearchText({ ca: name }),
          status,
          authorId: editor.id,
          exercises: { create: ids.map((exerciseId, order) => ({ exerciseId, order })) },
        },
      });
    phase1 = await treatment('Pròtesi de genoll (Fase 1)', 1, [a.id, b.id]);
    phase2 = await treatment('Pròtesi de genoll (Fase 2)', 2, [c.id]);
    draftTreatment = await t.prisma.treatment.update({
      where: { id: (await treatment('Esborrany', 3, [c.id])).id },
      data: { status: 'DRAFT' },
    });
  });

  /** Pla de dues fases de 14 dies (dl/dc/dv a les 18:00), amb la càrrega d'un exercici ajustada. */
  function planBody(overrides: Record<string, unknown> = {}) {
    return {
      patientId: patient.id,
      goal: 'Recuperar la flexió',
      startDate: MON,
      phases: [
        {
          treatmentId: phase1.id,
          durationDays: 14,
          weekdays: [1, 3, 5],
          suggestedTime: '18:00',
          overrides: [{ exerciseId: exerciseA, load: { sets: 2, reps: 15 } }],
        },
        { treatmentId: phase2.id, durationDays: 14, weekdays: [1, 3, 5], suggestedTime: '18:00' },
      ],
      ...overrides,
    };
  }

  async function createPlan(body = planBody()) {
    const res = await as(physio).post('/bo/plans').send(body).expect(201);
    return res.body as { id: string; phases: { id: string }[] };
  }

  async function sessionsOn(from: string, to = from) {
    const res = await as(patient).get(`/sessions?from=${from}&to=${to}`).expect(200);
    return res.body as { id: string; status: string; localDate: string; localTime: string }[];
  }

  async function doSession(sessionId: string) {
    await as(patient).post(`/sessions/${sessionId}/start`).expect(200);
    return as(patient).post(`/sessions/${sessionId}/complete`).send({ exercises: [] }).expect(200);
  }

  describe('plans (backoffice)', () => {
    it('generates the sessions in local time and only for assigned patients', async () => {
      await as(otherPhysio).post('/bo/plans').send(planBody()).expect(404);

      const plan = await createPlan();
      expect(plan).toMatchObject({
        status: 'ACTIVE',
        startDate: MON,
        endDate: '2026-12-13',
        physio: { id: physio.id, fullName: 'Marta Fisio' },
        currentPhase: { order: 0, treatment: { name: 'Pròtesi de genoll (Fase 1)', phase: 1 } },
        progress: { done: 0, missed: 0, total: 12 },
      });

      const sessions = await t.prisma.scheduledSession.findMany({
        orderBy: { scheduledAt: 'asc' },
      });
      expect(sessions).toHaveLength(12);
      // 18:00 a Madrid al novembre = 17:00 UTC
      expect(sessions[0]!.scheduledAt.toISOString()).toBe('2026-11-16T17:00:00.000Z');
      expect(sessions.at(-1)!.scheduledAt.toISOString()).toBe('2026-12-11T17:00:00.000Z');

      const week = await sessionsOn(MON, '2026-11-22');
      expect(week.map((s) => [s.localDate, s.localTime, s.status])).toEqual([
        ['2026-11-16', '18:00', 'PENDING'],
        ['2026-11-18', '18:00', 'PENDING'],
        ['2026-11-20', '18:00', 'PENDING'],
      ]);

      // Lectures del backoffice auditades
      await as(physio).get(`/bo/patients/${patient.id}/plans`).expect(200);
      await as(otherPhysio).get(`/bo/patients/${patient.id}/plans`).expect(404);
      await as(otherPhysio).get(`/bo/plans/${plan.id}`).expect(404);
      const detail = await as(physio).get(`/bo/plans/${plan.id}`).expect(200);
      expect(detail.body.sessions).toHaveLength(12);
      const actions = (
        await t.prisma.auditLog.findMany({
          where: { actorId: physio.id },
          select: { action: true },
        })
      ).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['plan.create', 'plan.list', 'plan.read']));
    });

    it('rejects a second active plan with the same treatment, past dates and unpublished treatments', async () => {
      await createPlan();
      const clash = await as(physio).post('/bo/plans').send(planBody()).expect(409);
      expect(clash.body.code).toBe('PLAN_CONFLICT');

      await as(physio)
        .post('/bo/plans')
        .send(planBody({ startDate: '2026-11-15' }))
        .expect(400);
      await as(physio)
        .post('/bo/plans')
        .send(
          planBody({
            phases: [
              {
                treatmentId: draftTreatment.id,
                durationDays: 7,
                weekdays: [1],
                suggestedTime: '10:00',
              },
            ],
          }),
        )
        .expect(400);
      await as(physio)
        .post('/bo/plans')
        .send(
          planBody({
            phases: [
              { treatmentId: phase1.id, durationDays: 7, weekdays: [8], suggestedTime: '25:00' },
            ],
          }),
        )
        .expect(400);
    });

    it('regenerates only future pending sessions when the schedule changes', async () => {
      const plan = await createPlan();
      const [monday] = await sessionsOn(MON);
      clock.set(`${MON}T18:30`);
      await doSession(monday!.id);

      // Dimecres al matí canvia a dimarts i dijous a les 9:00.
      clock.set('2026-11-18T12:00');
      await as(physio)
        .patch(`/bo/plans/${plan.id}/phases/${plan.phases[0]!.id}`)
        .send({ weekdays: [2, 4], suggestedTime: '09:00' })
        .expect(200);
      const firstWeeks = await sessionsOn(MON, '2026-11-29');
      expect(firstWeeks.map((s) => [s.localDate, s.localTime, s.status])).toEqual([
        ['2026-11-16', '18:00', 'DONE'],
        ['2026-11-19', '09:00', 'PENDING'],
        ['2026-11-24', '09:00', 'PENDING'],
        ['2026-11-26', '09:00', 'PENDING'],
      ]);
      // La fase 2 no canvia
      expect((await sessionsOn('2026-11-30'))[0]).toMatchObject({ localTime: '18:00' });

      // Pausar elimina les futures; reprendre-lo les torna a generar.
      await as(physio).patch(`/bo/plans/${plan.id}`).send({ status: 'PAUSED' }).expect(200);
      expect(await sessionsOn('2026-11-19', '2026-12-13')).toHaveLength(0);
      await as(physio).patch(`/bo/plans/${plan.id}`).send({ status: 'ACTIVE' }).expect(200);
      expect(await sessionsOn('2026-11-19', '2026-12-13')).toHaveLength(9);
    });

    it('advances to the next phase manually or after N sessions', async () => {
      const plan = await createPlan();
      clock.set('2026-11-18T12:00');
      const advanced = await as(physio).post(`/bo/plans/${plan.id}/advance`).expect(200);
      expect(advanced.body.currentPhase).toMatchObject({ order: 1 });
      expect(advanced.body.phases[1].startDate).toBe('2026-11-19');

      const week = await sessionsOn('2026-11-18', '2026-11-22');
      expect(week.map((s) => [s.localDate, s.status]).sort()).toEqual([
        ['2026-11-18', 'SKIPPED'],
        ['2026-11-20', 'PENDING'],
        ['2026-11-20', 'SKIPPED'],
      ]);

      // Avançament automàtic: la fase 1 acaba en fer una sessió.
      const other = await createUser(t.app, t.prisma, { email: 'pere@example.test' });
      await t.prisma.physioAssignment.create({
        data: { patientId: other.id, physioId: physio.id, assignedById: admin.id },
      });
      clock.set(`${MON}T10:00`);
      const body = planBody({ patientId: other.id });
      (body.phases as { advanceAfterSessions?: number }[])[0]!.advanceAfterSessions = 1;
      const auto = await createPlan(body);
      const [first] = await t.prisma.scheduledSession.findMany({
        where: { patientId: other.id },
        orderBy: { scheduledAt: 'asc' },
        take: 1,
      });
      clock.set(`${MON}T19:00`);
      await as(other).post(`/sessions/${first!.id}/complete`).send({ exercises: [] }).expect(200);
      const view = await as(other).get(`/plans/${auto.id}`).expect(200);
      expect(view.body.currentPhase).toMatchObject({ order: 1, startDate: '2026-11-17' });
    });
  });

  describe('sessions and feedback (patient)', () => {
    it('a patient completes a session, rates it 3/10 and the assigned physio sees the alert', async () => {
      await createPlan();
      clock.set(`${MON}T18:05`);

      const summary = await as(patient).get('/me/summary').expect(200);
      expect(summary.body.today).toHaveLength(1);
      expect(summary.body.next).toMatchObject({ localDate: '2026-11-18' });
      const sessionId = summary.body.today[0].id as string;

      const detail = await as(patient).get(`/sessions/${sessionId}`).expect(200);
      expect(detail.body.treatment).toMatchObject({ pathology: 'Pròtesi de genoll', phase: 1 });
      expect(detail.body.exercises.map((e: { title: string }) => e.title)).toEqual([
        'Flexió',
        'Extensió',
      ]);
      // Càrrega ajustada per al pacient
      expect(detail.body.exercises[0].load).toMatchObject({ sets: 2, reps: 15, restSec: 30 });

      // Una sessió futura encara no es pot fer; el feedback va després d'acabar.
      const [, wednesday] = await sessionsOn(MON, '2026-11-18');
      const early = await as(patient).post(`/sessions/${wednesday!.id}/start`).expect(409);
      expect(early.body.code).toBe('SESSION_NOT_AVAILABLE');
      const feedbackId = randomUUID();
      const feedback = {
        id: feedbackId,
        rating: 3,
        hasDoubt: false,
        comment: 'Em fa mal el genoll',
      };
      await as(patient).post(`/sessions/${sessionId}/feedback`).send(feedback).expect(409);

      await as(patient).post(`/sessions/${sessionId}/start`).expect(200);
      const done = await as(patient)
        .post(`/sessions/${sessionId}/complete`)
        .send({ exercises: [{ id: exerciseA, done: true }] })
        .expect(200);
      expect(done.body.status).toBe('DONE');
      const res = await as(patient)
        .post(`/sessions/${sessionId}/feedback`)
        .send(feedback)
        .expect(200);
      expect(res.body).toEqual({ id: feedbackId, rating: 3, hasDoubt: false, alerted: true });

      // Idempotent: el mateix id no duplica res; un altre id és un conflicte.
      await as(patient).post(`/sessions/${sessionId}/feedback`).send(feedback).expect(200);
      await as(patient)
        .post(`/sessions/${sessionId}/feedback`)
        .send({ ...feedback, id: randomUUID() })
        .expect(409);
      expect(await t.prisma.sessionFeedback.count()).toBe(1);

      const alerts = await as(physio).get('/bo/alerts?status=OPEN').expect(200);
      expect(alerts.body).toHaveLength(1);
      expect(alerts.body[0]).toMatchObject({
        type: 'LOW_RATING',
        status: 'OPEN',
        patient: { id: patient.id, fullName: 'Anna Pacient' },
        details: {
          rating: 3,
          comment: 'Em fa mal el genoll',
          treatment: 'Pròtesi de genoll (Fase 1)',
        },
      });
      expect((await as(otherPhysio).get('/bo/alerts').expect(200)).body).toHaveLength(0);
      expect((await as(admin).get('/bo/alerts').expect(200)).body).toHaveLength(1);
      await as(patient).get('/bo/alerts').expect(403);

      const alertId = alerts.body[0].id as string;
      await as(otherPhysio)
        .post(`/bo/alerts/${alertId}/resolve`)
        .send({ action: 'CALL' })
        .expect(404);
      const resolved = await as(physio)
        .post(`/bo/alerts/${alertId}/resolve`)
        .send({ action: 'CALL', note: 'Trucada: ajustem la càrrega' })
        .expect(200);
      expect(resolved.body).toMatchObject({ status: 'RESOLVED', resolutionAction: 'CALL' });
      await as(physio).post(`/bo/alerts/${alertId}/resolve`).send({ action: 'CALL' }).expect(409);

      // El fisioterapeuta veu el feedback a la fitxa del pla i el progrés del pacient s'actualitza.
      const plan = (await as(patient).get('/plans/active').expect(200)).body[0];
      expect(plan.progress).toMatchObject({ done: 1, streak: 1 });
      const bo = await as(physio).get(`/bo/plans/${plan.id}`).expect(200);
      expect(bo.body.feedback).toEqual([
        expect.objectContaining({ rating: 3, hasDoubt: false, comment: 'Em fa mal el genoll' }),
      ]);

      // El backoffice en castellà: el nom del tractament en l'idioma de la petició, també a l'alerta,
      // que el desa en crear-se. Sense capçalera, en català.
      const ES = 'Prótesis de rodilla (Fase 1)';
      await t.prisma.treatment.update({
        where: { id: phase1.id },
        data: { name: { ca: 'Pròtesi de genoll (Fase 1)', es: ES } },
      });
      try {
        const lang = { 'Accept-Language': 'es' };
        const detailEs = await as(physio).get(`/bo/plans/${plan.id}`).set(lang).expect(200);
        expect(detailEs.body.phases[0].treatment.name).toBe(ES);
        expect(detailEs.body.sessions[0].treatment.name).toBe(ES);
        expect(detailEs.body.feedback[0].treatmentName).toBe(ES);
        const listEs = await as(physio)
          .get(`/bo/patients/${patient.id}/plans`)
          .set(lang)
          .expect(200);
        expect(listEs.body[0].phases[0].treatment.name).toBe(ES);
        const alertsEs = await as(physio).get('/bo/alerts').set(lang).expect(200);
        expect(alertsEs.body[0].details.treatment).toBe(ES);
        const alertsCa = await as(physio).get('/bo/alerts').expect(200);
        expect(alertsCa.body[0].details.treatment).toBe('Pròtesi de genoll (Fase 1)');
      } finally {
        await t.prisma.treatment.update({
          where: { id: phase1.id },
          data: { name: { ca: 'Pròtesi de genoll (Fase 1)' } },
        });
      }
    });

    it('a doubt with a good rating creates a DOUBT alert; a good session creates none', async () => {
      await createPlan();
      const [monday, wednesday] = await sessionsOn(MON, '2026-11-18');
      clock.set(`${MON}T18:30`);
      await doSession(monday!.id);
      const ok = await as(patient)
        .post(`/sessions/${monday!.id}/feedback`)
        .send({ id: randomUUID(), rating: 9, hasDoubt: false })
        .expect(200);
      expect(ok.body.alerted).toBe(false);

      clock.set('2026-11-18T18:30');
      await doSession(wednesday!.id);
      await as(patient)
        .post(`/sessions/${wednesday!.id}/feedback`)
        .send({ id: randomUUID(), rating: 8, hasDoubt: true })
        .expect(200);
      const alerts = await t.prisma.alert.findMany();
      expect(alerts.map((a) => [a.type, a.physioId])).toEqual([['DOUBT', physio.id]]);
    });

    it('attaches up to 3 photos or videos to the feedback and shows them to the physio', async () => {
      const plan = await createPlan();
      const [monday, wednesday] = await sessionsOn(MON, '2026-11-18');
      clock.set(`${MON}T18:30`);

      // Encara no s'ha fet la sessió: no s'hi pot adjuntar res.
      const early = await as(patient)
        .post(`/sessions/${monday!.id}/feedback/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
        .expect(409);
      expect(early.body.code).toBe('SESSION_NOT_AVAILABLE');
      await doSession(monday!.id);

      const upload = async (sessionId: string) => {
        const requested = await as(patient)
          .post(`/sessions/${sessionId}/feedback/attachments`)
          .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
          .expect(201);
        await http()
          .put(requested.body.upload.url)
          .set('Content-Type', 'image/png')
          .send(PNG)
          .expect(204);
        await as(patient)
          .post(`/sessions/${sessionId}/feedback/attachments/${requested.body.asset.id}/complete`)
          .expect(200);
        return requested.body.asset.id as string;
      };
      const photo = await upload(monday!.id);
      // Fotos o vídeos: els subtítols només són del catàleg (ADR-083).
      await as(patient)
        .post(`/sessions/${monday!.id}/feedback/attachments`)
        .send({ kind: 'SUBTITLE', mimeType: 'text/vtt', sizeBytes: 100 })
        .expect(400);

      // Un adjunt d'una altra sessió, o més de 3, no s'accepten.
      clock.set('2026-11-18T18:30');
      await doSession(wednesday!.id);
      const foreign = await upload(wednesday!.id);
      clock.set(`${MON}T18:40`);
      const feedback = { id: randomUUID(), rating: 3, hasDoubt: false };
      await as(patient)
        .post(`/sessions/${monday!.id}/feedback`)
        .send({ ...feedback, attachmentIds: [photo, foreign] })
        .expect(400);
      await as(patient)
        .post(`/sessions/${monday!.id}/feedback`)
        .send({ ...feedback, attachmentIds: [photo, randomUUID(), randomUUID(), randomUUID()] })
        .expect(400);
      await as(patient)
        .post(`/sessions/${monday!.id}/feedback`)
        .send({ ...feedback, attachmentIds: [photo] })
        .expect(200);
      // Amb la valoració feta, encara se n'hi poden pujar fins a 3: s'hi afegeixen des de la cua
      // sense connexió (ADR-087; vegeu offline.e2e-spec.ts).
      await as(patient)
        .post(`/sessions/${monday!.id}/feedback/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
        .expect(201);

      const alert = await t.prisma.alert.findFirstOrThrow({ where: { type: 'LOW_RATING' } });
      expect(alert.details).toMatchObject({ attachments: 1 });
      const detail = await as(physio).get(`/bo/plans/${plan.id}`).expect(200);
      const [rated] = detail.body.feedback as { attachments: { kind: string; url: string }[] }[];
      expect(rated!.attachments).toEqual([
        expect.objectContaining({ id: photo, kind: 'IMAGE', mimeType: 'image/png' }),
      ]);
      const file = await http().get(rated!.attachments[0]!.url).buffer(true).expect(200);
      expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
    });

    it('keeps patients apart and limits the calendar range', async () => {
      await createPlan();
      const [monday] = await sessionsOn(MON);
      const intruder = await createUser(t.app, t.prisma, { email: 'intrus@example.test' });
      await as(intruder).get(`/sessions/${monday!.id}`).expect(404);
      await as(intruder).post(`/sessions/${monday!.id}/start`).expect(404);
      await as(physio).get('/me/summary').expect(403);
      await as(patient).get('/sessions?from=2026-01-01&to=2026-12-31').expect(400);
      await as(patient).get('/sessions/no-es-un-uuid').expect(404);
    });
  });

  describe('nightly jobs (simulated clock)', () => {
    it('leaves the cron triggers idle while JOBS_ENABLED is false', async () => {
      await createPlan();
      clock.set('2026-11-23T00:15');
      // Amb les tasques desactivades (tests, rèpliques sense tasques), el cron no fa res.
      for (const job of [
        t.app.get(PlanJobsService),
        t.app.get(TeleconsultationRemindersService),
        t.app.get(ChatSlaService),
        t.app.get(AnalyticsService),
      ]) {
        await job.scheduled();
      }
      expect(await t.prisma.jobRun.count()).toBe(0);
      expect(await t.prisma.scheduledSession.count({ where: { status: 'MISSED' } })).toBe(0);
    });

    it('marks missed sessions and alerts once after three in a row', async () => {
      await createPlan();
      const jobs = t.app.get(PlanJobsService);

      // Dilluns 23 a les 00:15: dl, dc i dv de la primera setmana no s'han fet.
      clock.set('2026-11-23T00:15');
      expect(
        await jobs.runOnce('plans-nightly', '2026-11-23', () => jobs.nightly(clock.now())),
      ).toEqual({
        missed: 3,
        alerts: 1,
        finalQuestionnaires: 0,
      });
      // La mateixa clau no es torna a executar (diverses instàncies).
      expect(
        await jobs.runOnce('plans-nightly', '2026-11-23', () => jobs.nightly(clock.now())),
      ).toBeNull();

      const alerts = await as(physio).get('/bo/alerts').expect(200);
      expect(alerts.body).toEqual([
        expect.objectContaining({
          type: 'MISSED_SESSIONS',
          details: expect.objectContaining({ count: 3 }),
        }),
      ]);
      expect(
        mailbox(t.app)
          .to(patient.email)
          .map((m) => m.subject),
      ).toEqual([expect.stringContaining("T'esperem")]);

      // La quarta perduda seguida no torna a avisar.
      clock.set('2026-11-24T00:15');
      expect(await jobs.nightly(clock.now())).toMatchObject({ missed: 1, alerts: 0 });
      expect(await t.prisma.alert.count()).toBe(1);

      // El calendari reflecteix els estats.
      const week = await sessionsOn(MON, '2026-11-25');
      expect(week.map((s) => s.status)).toEqual([
        'MISSED',
        'MISSED',
        'MISSED',
        'MISSED',
        'PENDING',
      ]);
    });

    it('asks for the final questionnaire when a plan passes its end date', async () => {
      await as(physio)
        .post('/bo/plans')
        .send(
          planBody({
            phases: [
              { treatmentId: phase1.id, durationDays: 1, weekdays: [1], suggestedTime: '18:00' },
            ],
          }),
        )
        .expect(201);
      await t.prisma.questionnaire.create({
        data: finalQuestionnaireData(),
      });
      clock.set('2026-11-17T00:15');
      expect(await t.app.get(PlanJobsService).nightly(clock.now())).toEqual({
        missed: 1,
        alerts: 0,
        finalQuestionnaires: 1,
      });
      const pending = await as(patient).get('/questionnaires/pending').expect(200);
      expect(pending.body).toHaveLength(1);
    });
  });

  describe('final questionnaire and decision', () => {
    it('without an active questionnaire, the plan ends without sending a link that would 404', async () => {
      const plan = await createPlan(
        planBody({
          phases: [
            { treatmentId: phase1.id, durationDays: 1, weekdays: [1], suggestedTime: '18:00' },
          ],
        }),
      );
      const [only] = await sessionsOn(MON);
      clock.set(`${MON}T18:30`);
      await doSession(only!.id);

      // El pla queda marcat (el veurà pendent quan n'hi hagi un), però no s'envia cap enllaç (ADR-078).
      const stored = await t.prisma.treatmentPlan.findUniqueOrThrow({ where: { id: plan.id } });
      expect(stored.finalQuestionnaireRequestedAt).not.toBeNull();
      expect(
        mailbox(t.app)
          .to(patient.email)
          .map((m) => m.text),
      ).not.toContainEqual(expect.stringContaining('/questionari/'));
    });

    it('the last session asks for the questionnaire and the physio decides', async () => {
      const questionnaire = await t.prisma.questionnaire.create({
        data: finalQuestionnaireData(),
      });
      const plan = await createPlan(
        planBody({
          phases: [
            { treatmentId: phase1.id, durationDays: 1, weekdays: [1], suggestedTime: '18:00' },
          ],
        }),
      );
      expect((await as(patient).get('/questionnaires/pending').expect(200)).body).toEqual([]);

      const [only] = await sessionsOn(MON);
      clock.set(`${MON}T18:30`);
      await doSession(only!.id);

      expect(mailbox(t.app).to(patient.email)[0]?.text).toContain(`/questionari/${plan.id}`);
      const pending = await as(patient).get('/questionnaires/pending').expect(200);
      expect(pending.body).toEqual([
        expect.objectContaining({
          planId: plan.id,
          treatmentName: 'Pròtesi de genoll (Fase 1)',
          questionnaire: expect.objectContaining({
            id: questionnaire.id,
            title: 'Com ha anat el tractament?',
          }),
        }),
      ]);
      expect(pending.body[0].questionnaire.questions).toHaveLength(7);
      // En l'idioma de l'app: el títol i les preguntes.
      const pendingEs = await as(patient)
        .get('/questionnaires/pending')
        .set('Accept-Language', 'es')
        .expect(200);
      expect(pendingEs.body[0].questionnaire).toMatchObject({
        title: '¿Cómo ha ido el tratamiento?',
        questions: expect.arrayContaining([
          expect.objectContaining({ id: 'pain', label: '¿Cuánto dolor tienes ahora?' }),
        ]),
      });

      const invalid = await as(patient)
        .post(`/questionnaires/${questionnaire.id}/responses`)
        .send({ planId: plan.id, answers: { pain: 11, inPersonVisits: 'sí' } })
        .expect(400);
      expect(invalid.body.details.questions).toEqual(
        expect.arrayContaining(['pain', 'dailyImpact', 'inPersonVisits']),
      );
      const answers = {
        pain: 2,
        dailyImpact: 3,
        improvement: 8,
        satisfaction: 9,
        inPersonVisits: false,
        otherSources: true,
        appImprovements: 'Més vídeos',
      };
      await as(patient)
        .post(`/questionnaires/${questionnaire.id}/responses`)
        .send({ planId: plan.id, answers })
        .expect(201);
      expect((await as(patient).get('/questionnaires/pending').expect(200)).body).toEqual([]);

      const detail = await as(physio).get(`/bo/plans/${plan.id}`).expect(200);
      expect(detail.body.finalQuestionnaire).toEqual({ requested: true, answered: true });
      expect(detail.body.finalResponses[0].answers).toEqual(answers);
      // El backoffice en castellà veu les preguntes en castellà.
      const detailEs = await as(physio)
        .get(`/bo/plans/${plan.id}`)
        .set('Accept-Language', 'es')
        .expect(200);
      expect(detailEs.body.finalResponses[0].questions[0]).toMatchObject({
        id: 'pain',
        label: '¿Cuánto dolor tienes ahora?',
      });

      await as(otherPhysio)
        .post(`/bo/plans/${plan.id}/decision`)
        .send({ decision: 'FINISHED' })
        .expect(404);
      const decided = await as(physio)
        .post(`/bo/plans/${plan.id}/decision`)
        .send({ decision: 'FINISHED', note: 'Alta' })
        .expect(200);
      expect(decided.body).toMatchObject({
        status: 'FINISHED',
        decision: { decision: 'FINISHED', note: 'Alta' },
      });
      await as(physio)
        .post(`/bo/plans/${plan.id}/decision`)
        .send({ decision: 'CONTINUE' })
        .expect(409);
      expect((await as(patient).get('/plans/active').expect(200)).body).toEqual([]);
      // Ara es pot assignar un pla nou amb el mateix tractament.
      await createPlan();
    });
  });

  describe('calendar (ICS) and preferences', () => {
    it('exports a valid ICS and serves a revocable subscription feed', async () => {
      await createPlan();
      const res = await as(patient).get('/calendar/export.ics').expect(200);
      expect(res.headers['content-type']).toContain('text/calendar');
      const events = new ICAL.Component(ICAL.parse(res.text)).getAllSubcomponents('vevent');
      expect(events).toHaveLength(12);
      const first = new ICAL.Event(events[0]!);
      expect(first.summary).toBe('Fisiorecuperación · Pròtesi de genoll (Fase 1)');
      expect(first.description).toBe("Sessió d'exercicis (fase 1). Obre l'app per començar-la.");
      expect(first.startDate.toJSDate().toISOString()).toBe('2026-11-16T17:00:00.000Z');

      // En l'idioma del compte, amb el nom traduït del tractament.
      await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'es' } });
      await t.prisma.treatment.update({
        where: { id: phase1.id },
        data: { name: { ca: 'Pròtesi de genoll (Fase 1)', es: 'Prótesis de rodilla (Fase 1)' } },
      });
      const spanish = new ICAL.Event(
        new ICAL.Component(
          ICAL.parse((await as(patient).get('/calendar/export.ics').expect(200)).text),
        ).getAllSubcomponents('vevent')[0]!,
      );
      expect(spanish.summary).toBe('Fisiorecuperación · Prótesis de rodilla (Fase 1)');
      expect(spanish.description).toBe(
        'Sesión de ejercicios (fase 1). Abre la app para empezarla.',
      );
      await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'ca' } });

      expect((await as(patient).get('/me/calendar-feed').expect(200)).body).toEqual({
        active: false,
        createdAt: null,
      });
      const feed = await as(patient).post('/me/calendar-feed').expect(201);
      const path = new URL(feed.body.url as string).pathname.replace(/^\/api/, '');
      expect(path).toMatch(/^\/calendar\/feed\/[A-Za-z0-9_-]{43}\.ics$/);
      const fromFeed = await http().get(path).expect(200);
      expect(
        new ICAL.Component(ICAL.parse(fromFeed.text)).getAllSubcomponents('vevent'),
      ).toHaveLength(12);
      expect((await as(patient).get('/me/calendar-feed').expect(200)).body.active).toBe(true);

      // Renovar l'enllaç revoca l'anterior; revocar-lo el desactiva.
      const renewed = await as(patient).post('/me/calendar-feed').expect(201);
      await http().get(path).expect(404);
      const renewedPath = new URL(renewed.body.url as string).pathname.replace(/^\/api/, '');
      await http().get(renewedPath).expect(200);
      await as(patient).delete('/me/calendar-feed').expect(200);
      await http().get(renewedPath).expect(404);
      await http().get('/calendar/feed/invent.ics').expect(404);
      expect(await t.prisma.calendarFeedToken.count({ where: { revokedAt: null } })).toBe(0);
    });

    it('stores the calendar color and size', async () => {
      expect((await as(patient).get('/me/preferences').expect(200)).body).toMatchObject({
        calendarColor: '#E5533D',
        calendarSize: 'NORMAL',
      });
      const updated = await as(patient)
        .put('/me/preferences')
        .send({ calendarColor: '#80CBC4', calendarSize: 'LARGE' })
        .expect(200);
      expect(updated.body).toMatchObject({ calendarColor: '#80CBC4', calendarSize: 'LARGE' });
      await as(patient).put('/me/preferences').send({ calendarColor: '#000000' }).expect(400);
      expect((await as(patient).get('/me/preferences').expect(200)).body.calendarSize).toBe(
        'LARGE',
      );
    });
  });
});
