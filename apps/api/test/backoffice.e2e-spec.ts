import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { emptyAssessment } from '@e-rehab/shared';
import { buildSearchText } from '../src/catalog/search-text';
import type { Treatment, User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { finalQuestionnaireData } from '../src/plans/final-questionnaire';
import { assignGroups } from '../src/study/randomization';
import {
  createUser,
  login,
  mailbox,
  PASSWORD,
  refreshRequest,
  tokenFor,
  tokenFromMail,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Rellotge simulat; hora de Madrid a l'hivern (UTC+1). */
class FakeClock extends Clock {
  current = new Date('2026-11-25T09:00:00Z');
  override now(): Date {
    return new Date(this.current);
  }
  set(local: string): void {
    this.current = new Date(`${local}:00+01:00`);
  }
}

const at = (local: string) => new Date(`${local}:00+01:00`);
const HOUR = 3_600_000;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(200, 1),
]);

describe('Backoffice complet (e2e)', () => {
  let t: TestApp;
  const clock = new FakeClock();
  let physio: User;
  let otherPhysio: User;
  let admin: User;
  let anna: User;
  let pau: User;
  let stranger: User;
  let treatment: Treatment;

  const http = () => request(t.app.getHttpServer());
  const auth = (user: User) => `Bearer ${tokenFor(t.app, user)}`;
  const as = (user: User) => ({
    get: (url: string) => http().get(url).set('Authorization', auth(user)),
    post: (url: string) => http().post(url).set('Authorization', auth(user)),
    put: (url: string) => http().put(url).set('Authorization', auth(user)),
    delete: (url: string) => http().delete(url).set('Authorization', auth(user)),
  });

  /** Pla amb sessions en un estat donat (sense passar pel cronograma). */
  async function seedPlan(
    patient: User,
    owner: User,
    sessions: { at: string; status: 'DONE' | 'MISSED' | 'PENDING'; rating?: number }[],
  ) {
    const plan = await t.prisma.treatmentPlan.create({
      data: {
        patientId: patient.id,
        physioId: owner.id,
        startDate: new Date('2026-11-01T00:00:00Z'),
        endDate: new Date('2026-12-31T00:00:00Z'),
        phases: {
          create: {
            treatmentId: treatment.id,
            order: 0,
            startDate: new Date('2026-11-01T00:00:00Z'),
            durationDays: 60,
            weekdays: [1, 2, 3, 4, 5, 6, 7],
            suggestedTime: '10:00',
          },
        },
      },
      include: { phases: true },
    });
    for (const session of sessions) {
      const row = await t.prisma.scheduledSession.create({
        data: {
          planPhaseId: plan.phases[0]!.id,
          patientId: patient.id,
          scheduledAt: at(session.at),
          status: session.status,
          completedAt: session.status === 'DONE' ? at(session.at) : null,
        },
      });
      if (session.rating !== undefined) {
        await t.prisma.sessionFeedback.create({
          data: {
            id: randomUUID(),
            sessionId: row.id,
            rating: session.rating,
            hasDoubt: false,
            createdAt: at(session.at),
          },
        });
      }
    }
    return plan;
  }

  async function conversation(patient: User, messages: { at: Date; from: User | null }[]) {
    const conv = await t.prisma.conversation.create({ data: { patientId: patient.id } });
    for (const message of messages) {
      const staff = message.from !== null && message.from.role !== 'PATIENT';
      await t.prisma.message.create({
        data: {
          id: randomUUID(),
          conversationId: conv.id,
          senderId: message.from?.id ?? null,
          fromStaff: message.from === null ? true : staff,
          kind: message.from === null ? 'AUTO_REPLY' : 'TEXT',
          sentAt: message.at,
        },
      });
    }
    return conv;
  }

  beforeAll(async () => {
    t = await createTestApp((builder) => builder.overrideProvider(Clock).useValue(clock));
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    clock.set('2026-11-25T10:00'); // dimecres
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
    anna = await createUser(t.app, t.prisma, {
      email: 'anna.puig@example.test',
      fullName: 'Anna Puig Ferrer',
      birthDate: '1990-04-12',
    });
    pau = await createUser(t.app, t.prisma, {
      email: 'pau.soler@example.test',
      fullName: 'Pau Soler Mas',
      birthDate: '1958-09-30',
    });
    stranger = await createUser(t.app, t.prisma, {
      email: 'jordi.vidal@example.test',
      fullName: 'Jordi Vidal Roca',
      birthDate: '2001-01-20',
    });
    for (const patient of [anna, pau]) {
      await t.prisma.physioAssignment.create({
        data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
      });
    }
    await t.prisma.physioAssignment.create({
      data: { patientId: stranger.id, physioId: otherPhysio.id, assignedById: admin.id },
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
    treatment = await t.prisma.treatment.create({
      data: {
        zoneId: zone.id,
        name: { ca: 'Pròtesi de genoll · fase 1' },
        pathology: { ca: 'Pròtesi de genoll' },
        description: { ca: 'Exercicis suaus' },
        phase: 1,
        searchText: buildSearchText({ ca: 'Pròtesi de genoll' }),
        status: 'PUBLISHED',
        authorId: admin.id,
      },
    });
  });

  // -------------------------------------------------------------------------
  describe('inbox', () => {
    it('lists what is waiting, oldest first with the SLA light, only for own patients', async () => {
      const now = clock.now().getTime();
      const red = await t.prisma.conversation.create({
        data: { patientId: anna.id, waitingSince: new Date(now - 50 * HOUR) },
      });
      const amber = await t.prisma.conversation.create({
        data: { patientId: pau.id, waitingSince: new Date(now - 30 * HOUR) },
      });
      await t.prisma.conversation.create({
        data: { patientId: stranger.id, waitingSince: new Date(now - 2 * HOUR) },
      });
      await t.prisma.alert.create({
        data: { patientId: anna.id, physioId: physio.id, type: 'LOW_RATING' },
      });
      await t.prisma.alert.create({
        data: { patientId: stranger.id, physioId: otherPhysio.id, type: 'DOUBT' },
      });
      await t.prisma.teleconsultation.create({
        data: {
          patientId: pau.id,
          origin: 'PATIENT',
          reasonEnc: 'x',
          preferredSlots: [],
        },
      });
      const plan = await seedPlan(pau, physio, []);
      const questionnaire = await t.prisma.questionnaire.create({ data: finalQuestionnaireData() });
      await t.prisma.treatmentPlan.update({
        where: { id: plan.id },
        data: { finalQuestionnaireRequestedAt: new Date(now - 48 * HOUR) },
      });
      await t.prisma.questionnaireResponse.create({
        data: {
          questionnaireId: questionnaire.id,
          patientId: pau.id,
          planId: plan.id,
          answers: {},
          submittedAt: new Date(now - 24 * HOUR),
        },
      });

      const res = await as(physio).get('/bo/inbox').expect(200);
      expect(res.body.slaHours).toBe(48);
      expect(res.body.conversations).toEqual([
        expect.objectContaining({ conversationId: red.id, level: 'RED', hoursWaiting: 50 }),
        expect.objectContaining({ conversationId: amber.id, level: 'AMBER', hoursWaiting: 30 }),
      ]);
      expect(res.body.alerts).toHaveLength(1);
      expect(res.body.alerts[0]).toMatchObject({ type: 'LOW_RATING', patient: { id: anna.id } });
      expect(res.body.teleconsultations).toHaveLength(1);
      expect(res.body.decisions).toEqual([
        expect.objectContaining({ planId: plan.id, treatmentName: 'Pròtesi de genoll · fase 1' }),
      ]);

      // Un cop decidit, deixa d'esperar.
      await t.prisma.treatmentPlan.update({
        where: { id: plan.id },
        data: { decision: 'CONTINUE', decidedAt: clock.now() },
      });
      const after = await as(physio).get('/bo/inbox').expect(200);
      expect(after.body.decisions).toEqual([]);

      const all = await as(admin).get('/bo/inbox').expect(200);
      expect(all.body.conversations).toHaveLength(3);
      expect(all.body.conversations[2].level).toBe('GREEN');
      await as(anna).get('/bo/inbox').expect(403);
    });
  });

  // -------------------------------------------------------------------------
  describe('clinical assessments', () => {
    const initial = {
      kind: 'INITIAL',
      assessedOn: '2026-11-02',
      data: {
        ...emptyAssessment(),
        rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 90 }],
        muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT', grade: 3 }],
        pain: 7,
        dailyLifeImpact: 6,
        adherence: { exercisesPerWeek: null, doubts: 6 },
        saturation: { inPersonNeed: 7, externalInfo: 5 },
      },
      notes: 'Inflamació moderada',
    };

    it('validates the schema, checks the relation and compares initial and final', async () => {
      const bad = await as(physio)
        .post(`/bo/patients/${anna.id}/assessments`)
        .send({
          ...initial,
          data: {
            ...initial.data,
            muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT', grade: 6 }],
            pain: 11,
          },
        })
        .expect(400);
      expect(bad.body.code).toBe('VALIDATION_FAILED');
      expect(bad.body.details.fields).toEqual(
        expect.arrayContaining(['muscleStrength.0.grade', 'pain']),
      );
      const early = await as(physio)
        .post(`/bo/patients/${anna.id}/assessments`)
        .send({ ...initial, data: { ...initial.data, satisfaction: 9 } })
        .expect(400);
      expect(early.body.details.fields).toEqual(['satisfaction']);

      const created = await as(physio)
        .post(`/bo/patients/${anna.id}/assessments`)
        .send(initial)
        .expect(201);
      expect(created.body).toMatchObject({
        kind: 'INITIAL',
        assessedOn: '2026-11-02',
        notes: 'Inflamació moderada',
        physio: { id: physio.id, fullName: 'Marta Fisio' },
      });
      // Les observacions es desen xifrades.
      const row = await t.prisma.clinicalAssessment.findUniqueOrThrow({
        where: { id: created.body.id },
      });
      expect(row.notesEnc).not.toContain('Inflamació');

      await as(otherPhysio).get(`/bo/patients/${anna.id}/assessments`).expect(404);
      await as(otherPhysio).post(`/bo/patients/${anna.id}/assessments`).send(initial).expect(404);
      await as(anna).get(`/bo/patients/${anna.id}/assessments`).expect(403);

      await as(physio)
        .post(`/bo/patients/${anna.id}/assessments`)
        .send({
          kind: 'FINAL',
          assessedOn: '2026-11-24',
          data: {
            ...initial.data,
            rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 120 }],
            muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT', grade: 4 }],
            pain: 2,
            satisfaction: 9,
            perceivedImprovement: 8,
          },
        })
        .expect(201);

      const compare = await as(physio)
        .get(`/bo/patients/${anna.id}/assessments/compare`)
        .expect(200);
      expect(compare.body.initial.kind).toBe('INITIAL');
      expect(compare.body.latest.kind).toBe('FINAL');
      const by = (metric: string) =>
        compare.body.rows.find((r: { metric: string }) => r.metric === metric);
      expect(by('rangeOfMotion')).toMatchObject({ initial: 90, latest: 120, improved: true });
      expect(by('pain')).toMatchObject({ initial: 7, latest: 2, delta: -5, improved: true });
      expect(by('satisfaction')).toMatchObject({ latest: 9 });

      const list = await as(physio).get(`/bo/patients/${anna.id}/assessments`).expect(200);
      expect(list.body.map((a: { kind: string }) => a.kind)).toEqual(['INITIAL', 'FINAL']);

      // Només l'autor o l'administració l'esborren; tot queda auditat.
      await as(otherPhysio)
        .delete(`/bo/patients/${anna.id}/assessments/${created.body.id}`)
        .expect(404);
      await as(admin).delete(`/bo/patients/${anna.id}/assessments/${created.body.id}`).expect(204);
      const actions = await t.prisma.auditLog.findMany({
        where: { subjectUserId: anna.id, action: { startsWith: 'assessment.' } },
        select: { action: true },
      });
      expect(actions.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          'assessment.create',
          'assessment.list',
          'assessment.compare',
          'assessment.delete',
        ]),
      );
    });

    it('lets the team correct an assessment, but only the author or an admin deletes it', async () => {
      const colleague = await createUser(t.app, t.prisma, {
        email: 'colega@example.test',
        role: 'PHYSIO',
      });
      await t.prisma.physioAssignment.create({
        data: { patientId: anna.id, physioId: colleague.id, assignedById: admin.id },
      });
      const annaPlan = await seedPlan(anna, physio, []);
      const pauPlan = await seedPlan(pau, physio, []);
      const created = await as(physio)
        .post(`/bo/patients/${anna.id}/assessments`)
        .send({ ...initial, planId: annaPlan.id })
        .expect(201);
      const url = `/bo/patients/${anna.id}/assessments/${created.body.id}`;

      // Un altre fisioterapeuta assignat la pot corregir; l'autoria no canvia.
      const updated = await as(colleague)
        .put(url)
        .send({
          ...initial,
          kind: 'FOLLOW_UP',
          assessedOn: '2026-11-10',
          planId: null,
          data: { ...initial.data, pain: 4 },
          notes: '   ',
        })
        .expect(200);
      expect(updated.body).toMatchObject({
        id: created.body.id,
        kind: 'FOLLOW_UP',
        assessedOn: '2026-11-10',
        planId: null,
        notes: null,
        physio: { id: physio.id },
      });
      expect(updated.body.data.pain).toBe(4);
      const renoted = await as(physio)
        .put(url)
        .send({ ...initial, planId: annaPlan.id, notes: ' Millora ' })
        .expect(200);
      expect(renoted.body).toMatchObject({ planId: annaPlan.id, notes: 'Millora' });

      const badDate = await as(physio)
        .put(url)
        .send({ ...initial, assessedOn: '2026-13-01' })
        .expect(400);
      expect(badDate.body.details.fields).toEqual(['assessedOn']);
      const foreignPlan = await as(physio)
        .put(url)
        .send({ ...initial, planId: pauPlan.id })
        .expect(400);
      expect(foreignPlan.body.details.fields).toEqual(['planId']);
      const badData = await as(physio)
        .put(url)
        .send({ ...initial, data: { ...initial.data, pain: -1 } })
        .expect(400);
      expect(badData.body.details.fields).toEqual(['pain']);

      // Una valoració d'un altre pacient o que no existeix: 404, com un pacient aliè.
      const pauAssessment = await as(physio)
        .post(`/bo/patients/${pau.id}/assessments`)
        .send(initial)
        .expect(201);
      await as(physio)
        .put(`/bo/patients/${anna.id}/assessments/${pauAssessment.body.id}`)
        .send(initial)
        .expect(404);
      await as(physio)
        .put(`/bo/patients/${anna.id}/assessments/${randomUUID()}`)
        .send(initial)
        .expect(404);
      await as(otherPhysio).put(url).send(initial).expect(404);
      await as(physio).delete(`/bo/patients/${anna.id}/assessments/${randomUUID()}`).expect(404);

      const denied = await as(colleague).delete(url).expect(403);
      expect(denied.body.code).toBe('FORBIDDEN');
      await as(physio).delete(url).expect(204);
      expect(await t.prisma.clinicalAssessment.count({ where: { patientId: anna.id } })).toBe(0);

      const updates = await t.prisma.auditLog.findMany({
        where: { action: 'assessment.update', subjectUserId: anna.id },
        select: { actorId: true, entityId: true },
        orderBy: { at: 'asc' },
      });
      expect(updates).toEqual([
        { actorId: colleague.id, entityId: created.body.id },
        { actorId: physio.id, entityId: created.body.id },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  describe('metrics', () => {
    it('computes adherence, ratings, chat response times and SLA for the period', async () => {
      await seedPlan(anna, physio, [
        { at: '2026-11-20T10:00', status: 'DONE', rating: 8 },
        { at: '2026-11-21T10:00', status: 'DONE', rating: 4 },
        { at: '2026-11-22T10:00', status: 'MISSED' },
        { at: '2026-11-23T10:00', status: 'DONE' },
        { at: '2026-10-01T10:00', status: 'MISSED' }, // fora del període
        { at: '2026-11-26T10:00', status: 'PENDING' },
      ]);
      await seedPlan(stranger, otherPhysio, [
        { at: '2026-11-20T10:00', status: 'MISSED' },
        { at: '2026-11-21T10:00', status: 'MISSED' },
      ]);
      // Anna: resposta en 2 h. Pau: la resposta automàtica no compta; el fisio respon en 50 h.
      await conversation(anna, [
        { at: at('2026-11-20T09:00'), from: anna },
        { at: at('2026-11-20T09:30'), from: anna },
        { at: at('2026-11-20T11:00'), from: physio },
      ]);
      await conversation(pau, [
        { at: at('2026-11-21T22:00'), from: pau },
        { at: at('2026-11-21T22:00'), from: null },
        { at: at('2026-11-24T00:00'), from: physio },
        { at: at('2026-11-24T12:00'), from: pau },
      ]);
      await t.prisma.alert.create({
        data: {
          patientId: anna.id,
          physioId: physio.id,
          type: 'LOW_RATING',
          createdAt: at('2026-11-21T10:05'),
          status: 'RESOLVED',
          resolvedAt: at('2026-11-21T12:00'),
          resolutionAction: 'IN_PERSON_REFERRAL',
        },
      });

      const res = await as(physio).get('/bo/metrics?from=2026-11-19&to=2026-11-25').expect(200);
      expect(res.body).toMatchObject({
        from: '2026-11-19',
        to: '2026-11-25',
        scope: 'OWN',
        patients: { total: 2, active: 2 },
        sessions: { scheduled: 4, completed: 3, missed: 1, adherence: 0.75 },
        ratings: { count: 2, average: 6 },
        chat: {
          answered: 2,
          waiting: 1,
          meanFirstResponseMinutes: (120 + 50 * 60) / 2,
          withinSlaPercent: 50,
          slaHours: 48,
        },
        alerts: { LOW_RATING: 1, DOUBT: 0 },
        escalations: 1,
      });
      expect(res.body.daily).toHaveLength(7);
      expect(res.body.daily.find((d: { date: string }) => d.date === '2026-11-22')).toEqual({
        date: '2026-11-22',
        completed: 0,
        missed: 1,
      });

      const all = await as(admin).get('/bo/metrics?from=2026-11-19&to=2026-11-25').expect(200);
      expect(all.body.scope).toBe('ALL');
      expect(all.body.sessions).toMatchObject({ completed: 3, missed: 3, adherence: 0.5 });

      // Per defecte, els últims 30 dies fins avui.
      const fallback = await as(physio).get('/bo/metrics').expect(200);
      expect(fallback.body).toMatchObject({ from: '2026-10-27', to: '2026-11-25' });
      await as(physio).get('/bo/metrics?from=2026-11-25&to=2026-11-01').expect(400);
      await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'metrics.read' } });
    });
  });

  // -------------------------------------------------------------------------
  describe('study mode', () => {
    it('assigns reproducible, balanced groups with the seed', async () => {
      const patients = [anna, pau, stranger];
      for (let i = 0; i < 3; i++) {
        patients.push(await createUser(t.app, t.prisma, { email: `estudi${i}@example.test` }));
      }
      const ids = patients.map((p) => p.id);

      await as(admin).post('/bo/study/participants').send({ patientIds: ids }).expect(409);
      await as(admin)
        .put('/bo/study/settings')
        .send({ enabled: true, seed: 'llavor-de-prova', followUpDays: 90 })
        .expect(200);
      const first = await as(admin)
        .post('/bo/study/participants')
        .send({ patientIds: ids })
        .expect(200);
      const groups = Object.values(first.body);
      expect(groups.filter((g) => g === 'INTERVENTION')).toHaveLength(3);
      expect(groups.filter((g) => g === 'CONTROL')).toHaveLength(3);
      expect(first.body).toEqual(
        Object.fromEntries(assignGroups(ids, 'llavor-de-prova', 'INTERVENTION')),
      );

      // Amb participants, la llavor no es pot canviar.
      await as(admin)
        .put('/bo/study/settings')
        .send({ enabled: true, seed: 'una-altra', followUpDays: 90 })
        .expect(409);

      // Si es tornen a inscriure, surten els mateixos grups.
      for (const id of ids) await as(admin).delete(`/bo/study/participants/${id}`).expect(204);
      const again = await as(admin)
        .post('/bo/study/participants')
        .send({ patientIds: [...ids].reverse() })
        .expect(200);
      expect(again.body).toEqual(first.body);
      // Amb altres llavors, l'assignació canvia (almenys una de cinc és diferent).
      const asText = (groups: Record<string, unknown>) => ids.map((id) => groups[id]).join(',');
      const others = ['a', 'b', 'c', 'd', 'e'].map((seed) =>
        asText(Object.fromEntries(assignGroups(ids, seed))),
      );
      expect(others.some((other) => other !== asText(first.body))).toBe(true);

      await t.prisma.clinicalAssessment.create({
        data: {
          patientId: anna.id,
          kind: 'INITIAL',
          assessedOn: new Date('2026-11-25T00:00:00Z'),
          data: emptyAssessment() as object,
        },
      });
      const status = await as(admin).get('/bo/study').expect(200);
      expect(status.body.groups).toEqual({ INTERVENTION: 3, CONTROL: 3 });
      expect(status.body.candidates).toEqual([]);
      const annaRow = status.body.participants.find(
        (p: { patient: { id: string } }) => p.patient.id === anna.id,
      );
      expect(annaRow).toMatchObject({
        initialAssessment: 'DONE',
        finalAssessment: 'NOT_DUE',
        finalDueOn: '2027-02-23',
      });
      await as(physio).get('/bo/study').expect(403);
    });

    it('follows each participant’s usage since enrolment and when the final assessment is due', async () => {
      const settings = await as(admin)
        .put('/bo/study/settings')
        .send({ enabled: true, seed: ' llavor-curta ', followUpDays: 30 })
        .expect(200);
      expect(settings.body).toEqual({ enabled: true, seed: 'llavor-curta', followUpDays: 30 });
      const gone = await createUser(t.app, t.prisma, {
        email: 'baixa@example.test',
        status: 'DELETED',
      });
      // Ni suprimits ni professionals: no s'inscriu ningú.
      const none = await as(admin)
        .post('/bo/study/participants')
        .send({ patientIds: [gone.id, physio.id] })
        .expect(200);
      expect(none.body).toEqual({});

      clock.set('2026-11-01T09:00');
      await as(admin)
        .post('/bo/study/participants')
        .send({ patientIds: [anna.id, pau.id] })
        .expect(200);
      await seedPlan(anna, physio, [
        { at: '2026-10-30T10:00', status: 'DONE' }, // abans d'inscriure's: no compta
        { at: '2026-11-02T10:00', status: 'DONE' },
        { at: '2026-11-03T10:00', status: 'DONE' },
        { at: '2026-11-04T10:00', status: 'MISSED' },
      ]);
      await conversation(anna, [
        { at: at('2026-10-31T12:00'), from: anna },
        { at: at('2026-11-03T12:00'), from: anna }, // el mateix dia que una sessió
        { at: at('2026-11-05T12:00'), from: anna },
        { at: at('2026-11-05T13:00'), from: physio },
      ]);
      await t.prisma.clinicalAssessment.create({
        data: {
          patientId: pau.id,
          kind: 'FINAL',
          assessedOn: new Date('2026-11-20T00:00:00Z'),
          data: emptyAssessment() as object,
        },
      });

      clock.set('2026-12-02T10:00');
      const status = await as(admin).get('/bo/study').expect(200);
      const row = (patient: User) =>
        status.body.participants.find(
          (p: { patient: { id: string } }) => p.patient.id === patient.id,
        );
      expect(row(anna)).toMatchObject({
        usage: { sessionsCompleted: 2, activeDays: 3, messages: 2 },
        initialAssessment: 'PENDING',
        finalAssessment: 'PENDING',
        finalDueOn: '2026-12-01',
      });
      expect(row(pau)).toMatchObject({
        usage: { sessionsCompleted: 0, activeDays: 0, messages: 0 },
        finalAssessment: 'DONE',
      });
      expect(status.body.candidates.map((c: { id: string }) => c.id)).toEqual([stranger.id]);

      await as(admin).delete(`/bo/study/participants/${stranger.id}`).expect(404);
      await as(admin).delete(`/bo/study/participants/${anna.id}`).expect(204);
      expect(await t.prisma.studyEnrollment.count()).toBe(1);
      expect(
        await t.prisma.auditLog.findMany({
          where: { action: { in: ['study.enroll', 'study.withdraw'] } },
          select: { action: true, subjectUserId: true },
          orderBy: { at: 'asc' },
        }),
      ).toEqual([
        expect.objectContaining({ action: 'study.enroll' }),
        expect.objectContaining({ action: 'study.enroll' }),
        { action: 'study.withdraw', subjectUserId: anna.id },
      ]);
    });
  });

  // -------------------------------------------------------------------------
  describe('pseudonymised export', () => {
    it('contains no direct identifiers, keeps stable pseudonyms and uses age bands', async () => {
      await seedPlan(anna, physio, [
        { at: '2026-11-20T10:00', status: 'DONE', rating: 8 },
        { at: '2026-11-21T10:00', status: 'MISSED' },
      ]);
      await conversation(anna, [
        { at: at('2026-11-20T09:00'), from: anna },
        { at: at('2026-11-20T11:00'), from: physio },
      ]);
      await t.prisma.clinicalAssessment.create({
        data: {
          patientId: anna.id,
          physioId: physio.id,
          kind: 'INITIAL',
          assessedOn: new Date('2026-11-03T00:00:00Z'),
          data: { ...emptyAssessment(), pain: 7 } as object,
          notesEnc: 'nota',
        },
      });

      await as(physio).get('/bo/exports/study').expect(403);
      const csv = await as(admin).get('/bo/exports/study?format=csv').expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.headers['content-disposition']).toContain('attachment');
      const json = await as(admin).get('/bo/exports/study?format=json').expect(200);
      const body = JSON.stringify(json.body.rows);

      for (const patient of [anna, pau, stranger]) {
        const profile = await t.prisma.patientProfile.findUniqueOrThrow({
          where: { userId: patient.id },
        });
        const birth = profile.birthDate.toISOString().slice(0, 10);
        for (const text of [csv.text, body]) {
          expect(text).not.toContain(patient.id);
          expect(text).not.toContain(patient.email);
          expect(text).not.toContain(patient.fullName);
          expect(text).not.toContain(patient.fullName.split(' ')[0]!);
          expect(text).not.toContain(birth);
        }
      }
      for (const text of [csv.text, body]) {
        expect(text).not.toContain('Marta Fisio');
        expect(text).not.toContain(physio.id);
        expect(text).not.toMatch(/2026-11-(0[1-9]|[12]\d)/); // cap data exacta dels pacients
      }

      const rows = json.body.rows as Record<string, unknown>[];
      expect(rows).toHaveLength(3);
      const pseudonyms = rows.map((r) => r['pseudonym'] as string);
      expect(new Set(pseudonyms).size).toBe(3);
      for (const p of pseudonyms) expect(p).toMatch(/^P-[0-9A-F]{12}$/);
      expect(rows.map((r) => r['age_band']).sort()).toEqual(['25-34', '35-44', '65+']);
      const annaRow = rows.find((r) => r['sessions_done'] === 1)!;
      expect(annaRow).toMatchObject({
        zones: 'genoll',
        sessions_missed: 1,
        adherence: 0.5,
        rating_mean: 8,
        initial_pain: 7,
        initial_day: 2, // relatiu al primer pla (1 de novembre)
        messages_patient: 1,
        messages_staff: 1,
      });

      // Estable entre exportacions.
      const second = await as(admin).get('/bo/exports/study?format=json').expect(200);
      expect(second.body.rows.map((r: Record<string, unknown>) => r['pseudonym'])).toEqual(
        pseudonyms,
      );
      expect(csv.text.split('\r\n')[0]).toContain('pseudonym,group,age_band');
      expect(await t.prisma.auditLog.count({ where: { action: 'study.export' } })).toBe(3);
    });
  });

  // -------------------------------------------------------------------------
  describe('users', () => {
    it('creates a professional who chooses the password and then sets up TOTP', async () => {
      await as(physio).get('/bo/users').expect(403);
      const created = await as(admin)
        .post('/bo/users')
        .send({
          email: 'Nova.Fisio@Example.test',
          fullName: 'Núria Nova',
          role: 'PHYSIO',
          collegiateNumber: '12345',
          specialty: 'Traumatologia',
          locale: 'es',
        })
        .expect(201);
      expect(created.body).toMatchObject({
        email: 'nova.fisio@example.test',
        role: 'PHYSIO',
        status: 'ACTIVE',
        totpEnabled: false,
        locale: 'es',
        professional: { collegiateNumber: '12345', specialty: 'Traumatologia' },
      });
      await as(admin)
        .post('/bo/users')
        .send({ email: 'nova.fisio@example.test', fullName: 'Xavi', role: 'PHYSIO' })
        .expect(409);

      const mail = mailbox(t.app).to('nova.fisio@example.test')[0]!;
      expect(mail.subject).toContain('Bienvenida');
      const token = tokenFromMail(t.app, 'nova.fisio@example.test', '/restablir-contrasenya');
      await http()
        .post('/auth/password/reset')
        .send({ token, password: 'una-contrasenya-nova-1' })
        .expect(200);
      const loginRes = await http()
        .post('/auth/login')
        .send({ email: 'nova.fisio@example.test', password: 'una-contrasenya-nova-1' })
        .expect(200);
      expect(loginRes.body).toMatchObject({ kind: 'mfa', enrollmentRequired: true });

      const list = await as(admin).get('/bo/users?role=PHYSIO').expect(200);
      expect(list.body.map((u: { email: string }) => u.email)).toContain('nova.fisio@example.test');

      const role = await as(admin)
        .put(`/bo/users/${created.body.id}/role`)
        .send({ role: 'CONTENT_EDITOR' })
        .expect(200);
      expect(role.body.role).toBe('CONTENT_EDITOR');
      await as(admin).put(`/bo/users/${anna.id}/role`).send({ role: 'ADMIN' }).expect(409);
    });

    it('blocks (closing sessions at once), unblocks and resets TOTP', async () => {
      const session = await login(t.app, anna.email);
      await http().get('/me').set('Authorization', `Bearer ${session.accessToken}`).expect(200);

      await as(admin).post(`/bo/users/${anna.id}/block`).expect(200);
      await http().get('/me').set('Authorization', `Bearer ${session.accessToken}`).expect(401);
      await refreshRequest(t.app, session.refreshCookie).expect(401);
      const blocked = await http()
        .post('/auth/login')
        .send({ email: anna.email, password: PASSWORD })
        .expect(403);
      expect(blocked.body.code).toBe('ACCOUNT_BLOCKED');

      await as(admin).post(`/bo/users/${anna.id}/unblock`).expect(200);
      // Els tokens emesos després del desbloqueig sí que valen.
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const again = await login(t.app, anna.email);
      await http().get('/me').set('Authorization', `Bearer ${again.accessToken}`).expect(200);

      await as(admin).post(`/bo/users/${admin.id}/block`).expect(409);

      await t.prisma.user.update({
        where: { id: physio.id },
        data: { totpEnabledAt: new Date(), totpSecretEnc: 'v1.x.y.z' },
      });
      const reset = await as(admin).post(`/bo/users/${physio.id}/reset-totp`).expect(200);
      expect(reset.body.totpEnabled).toBe(false);
      const row = await t.prisma.user.findUniqueOrThrow({ where: { id: physio.id } });
      expect(row.totpSecretEnc).toBeNull();
      const actions = await t.prisma.auditLog.findMany({
        where: { action: { startsWith: 'user.' } },
        select: { action: true },
      });
      expect(actions.map((a) => a.action)).toEqual(
        expect.arrayContaining(['user.block', 'user.unblock', 'user.totp_reset']),
      );
    });
  });

  // -------------------------------------------------------------------------
  describe('settings, legal texts, rights requests and questionnaires', () => {
    it('applies upload limits from the back office and shows visible sponsors in /config', async () => {
      const initial = await as(admin).get('/bo/settings/app').expect(200);
      expect(initial.body).toMatchObject({ limitsFromEnv: true, sponsors: [] });

      await as(admin)
        .put('/bo/settings/app')
        .send({
          limits: { catalogVideoMb: 1, catalogImageMb: 0.1, chatVideoMb: 5, chatImageMb: 2 },
        })
        .expect(200);
      const tooBig = await as(admin)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 200_000 })
        .expect(400);
      expect(tooBig.body.code).toBe('MEDIA_REJECTED');

      // Logotip d'un patrocinador (àmbit BRANDING, només l'administració).
      await as(physio)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length, scope: 'BRANDING' })
        .expect(403);
      const requested = await as(admin)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length, scope: 'BRANDING' })
        .expect(201);
      const { upload, asset } = requested.body;
      await http().put(upload.url).set('Content-Type', 'image/png').send(PNG).expect(204);
      await as(admin).post(`/bo/media/${asset.id}/complete`).expect(200);

      const sponsor = {
        id: 'fundacio',
        name: 'Fundació',
        url: 'https://example.org',
        visible: true,
      };
      await as(admin)
        .put('/bo/settings/app')
        .send({ sponsors: [{ ...sponsor, logoAssetId: randomUUID() }] })
        .expect(400);
      const saved = await as(admin)
        .put('/bo/settings/app')
        .send({
          sponsors: [
            { ...sponsor, logoAssetId: asset.id },
            { ...sponsor, id: 'ocult', name: 'Ocult', logoAssetId: asset.id, visible: false },
          ],
          limits: null,
          links: {
            social: [{ network: 'Instagram', url: 'https://instagram.com/erehab' }],
            appStore: null,
            googlePlay: null,
            supportEmail: 'suport@example.test',
            website: 'https://example.org',
          },
        })
        .expect(200);
      expect(saved.body.limitsFromEnv).toBe(true);
      expect(saved.body.sponsors[0].logoUrl).toBeTruthy();

      const config = await http().get('/config').expect(200);
      expect(config.body.sponsors).toEqual([
        { name: 'Fundació', url: 'https://example.org', logoUrl: expect.any(String) },
      ]);
      expect(config.body.links.supportEmail).toBe('suport@example.test');
      await as(physio).get('/bo/settings/app').expect(403);
    });

    it('edits legal versions with a future date and filters the audit log by dates', async () => {
      const doc = await as(admin)
        .post('/bo/legal')
        .send({ type: 'TERMS', version: '1.0', locale: 'ca', title: 'Termes', body: '# Termes' })
        .expect(201);
      const detail = await as(admin).get(`/bo/legal/${doc.body.id}`).expect(200);
      expect(detail.body.body).toBe('# Termes');

      // Els textos legals van amb l'hora real (no amb el `Clock` dels plans, fixat al novembre).
      const future = new Date(Date.now() + 7 * 24 * HOUR);
      await as(admin)
        .post('/bo/legal')
        .send({
          type: 'TERMS',
          version: '2.0',
          locale: 'ca',
          title: 'Termes 2',
          body: '# Termes 2',
          publishedAt: future.toISOString(),
        })
        .expect(201);
      // Fins a la data, continua vigent la 1.0.
      const current = await http().get('/legal/TERMS/latest?locale=ca').expect(200);
      expect(current.body.version).toBe('1.0');
      await as(admin)
        .post('/bo/legal')
        .send({
          type: 'TERMS',
          version: '0.9',
          locale: 'ca',
          title: 'Termes',
          body: 'x',
          publishedAt: '2020-01-01T00:00:00Z',
        })
        .expect(400);

      const log = await as(admin)
        .get(
          `/bo/audit?action=legal.&after=${encodeURIComponent(new Date(Date.now() - HOUR).toISOString())}`,
        )
        .expect(200);
      expect(log.body.map((e: { action: string }) => e.action)).toEqual([
        'legal.publish',
        'legal.publish',
      ]);
    });

    it('resolves rights requests with a reply mailed to the person', async () => {
      const session = await login(t.app, anna.email);
      await http()
        .post('/me/rights-requests')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ type: 'RECTIFICATION', message: 'El meu segon cognom és Ferrer' })
        .expect(201);
      const list = await as(admin).get('/bo/rights-requests?status=OPEN').expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]).toMatchObject({
        type: 'RECTIFICATION',
        message: 'El meu segon cognom és Ferrer',
        user: { id: anna.id, email: anna.email },
      });
      await as(admin)
        .post(`/bo/rights-requests/${list.body[0].id}/resolve`)
        .send({ resolution: 'Corregit al perfil.' })
        .expect(204);
      await as(admin)
        .post(`/bo/rights-requests/${list.body[0].id}/resolve`)
        .send({ resolution: 'Un altre cop' })
        .expect(409);
      const reply = mailbox(t.app)
        .to(anna.email)
        .find((m) => m.text.includes('Corregit al perfil.'));
      expect(reply?.text).toContain('Rectificació');
      const mine = await http()
        .get('/me/rights-requests')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(200);
      expect(mine.body[0]).toMatchObject({ status: 'RESOLVED', resolution: 'Corregit al perfil.' });
    });

    it('publishes a new version of the final questionnaire', async () => {
      await t.prisma.questionnaire.create({ data: finalQuestionnaireData() });
      const invalid = await as(admin)
        .post('/bo/questionnaires/final')
        .send({
          version: '2.0',
          title: { ca: 'Qüestionari final' },
          questions: [
            { id: 'nota', type: 'SCALE', label: { ca: 'Nota' }, required: true, min: 5, max: 1 },
            { id: 'nota', type: 'YES_NO', label: { ca: '' }, required: true },
          ],
        })
        .expect(400);
      expect(invalid.body.details.fields).toEqual(
        expect.arrayContaining(['questions.0.max', 'questions.1.id', 'questions.1.label']),
      );
      const published = await as(admin)
        .post('/bo/questionnaires/final')
        .send({
          version: '2.0',
          title: { ca: 'Qüestionari final', es: 'Cuestionario final' },
          questions: [
            { id: 'satisfaccio', type: 'SCALE', label: { ca: 'Satisfacció' }, required: true },
            {
              id: 'via',
              type: 'SINGLE_CHOICE',
              label: { ca: 'Com ens has conegut?' },
              required: false,
              options: [
                { value: 'fisio', label: { ca: 'El meu fisio' } },
                { value: 'web', label: { ca: 'Internet' } },
              ],
            },
          ],
        })
        .expect(201);
      expect(published.body).toMatchObject({ kind: 'FINAL', version: '2.0', active: true });
      const versions = await as(admin).get('/bo/questionnaires').expect(200);
      expect(
        versions.body.map((v: { version: string; active: boolean }) => [v.version, v.active]),
      ).toEqual([
        ['2.0', true],
        ['1', false],
      ]);
      await as(physio).get('/bo/questionnaires').expect(403);
    });
  });
});
