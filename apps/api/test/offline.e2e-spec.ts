import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { OfflineBundle, SyncOperationInput, SyncResponse } from '@e-rehab/shared';
import { buildSearchText } from '../src/catalog/search-text';
import type { User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { finalQuestionnaireData } from '../src/plans/final-questionnaire';
import { PlanJobsService } from '../src/plans/plan-jobs.service';
import { UploadLimitsService } from '../src/storage/upload-limits.service';
import { createUser, mailbox, pushOutbox, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Rellotge simulat: dilluns 16 de novembre de 2026 (hora d'hivern, UTC+1). */
class FakeClock extends Clock {
  current = new Date('2026-11-16T09:00:00Z');
  override now(): Date {
    return new Date(this.current);
  }
  set(localDateTime: string): void {
    this.current = new Date(`${localDateTime}:00+01:00`);
  }
}

/** PNG d'1×1 (per als adjunts de la valoració). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const MON = '2026-11-16';
const TUE = '2026-11-17';
const madrid = (localDateTime: string) => new Date(`${localDateTime}:00+01:00`).toISOString();

describe('Offline sync, bundle, preferences and push (e2e)', () => {
  let t: TestApp;
  const clock = new FakeClock();
  let physio: User;
  let patient: User;
  let otherPatient: User;
  let exerciseA: string;
  let exerciseB: string;
  let planId: string;

  const http = () => request(t.app.getHttpServer());
  const auth = (user: User) => `Bearer ${tokenFor(t.app, user)}`;
  const as = (user: User) => ({
    get: (url: string) => http().get(url).set('Authorization', auth(user)),
    post: (url: string) => http().post(url).set('Authorization', auth(user)),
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
    pushOutbox(t.app).clear();
    clock.set(`${MON}T10:00`);
    const admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    physio = await createUser(t.app, t.prisma, {
      email: 'fisio@example.test',
      role: 'PHYSIO',
      fullName: 'Marta Fisio',
    });
    patient = await createUser(t.app, t.prisma, {
      email: 'clara@example.test',
      fullName: 'Clara Pacient',
    });
    otherPatient = await createUser(t.app, t.prisma, { email: 'altre@example.test' });
    await t.prisma.physioAssignment.createMany({
      data: [
        { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
        { patientId: otherPatient.id, physioId: physio.id, assignedById: admin.id },
      ],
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
    const video = await t.prisma.mediaAsset.create({
      data: {
        key: `catalog/videos/${randomUUID()}.webm`,
        kind: 'VIDEO',
        mimeType: 'video/webm',
        sizeBytes: 54_321,
        status: 'READY',
      },
    });
    const exercise = (title: string, videoAssetId?: string) =>
      t.prisma.exercise.create({
        data: {
          title: { ca: title },
          description: { ca: title },
          precautions: { ca: 'Atura’t si fa mal.' },
          defaultLoad: { sets: 3, reps: 10 },
          searchText: buildSearchText({ ca: title }),
          status: 'PUBLISHED',
          authorId: admin.id,
          validatedById: physio.id,
          videoAssetId,
        },
      });
    const [a, b] = await Promise.all([exercise('Flexió', video.id), exercise('Extensió')]);
    // Subtítols en dos idiomes (ADR-083): el paquet els porta tots, sigui quin sigui l'idioma actiu.
    for (const locale of ['es', 'ca'] as const) {
      const asset = await t.prisma.mediaAsset.create({
        data: {
          key: `catalog/subtitles/${randomUUID()}.vtt`,
          kind: 'SUBTITLE',
          mimeType: 'text/vtt',
          sizeBytes: 120,
          status: 'READY',
        },
      });
      await t.prisma.exerciseSubtitle.create({
        data: { exerciseId: a.id, locale, assetId: asset.id },
      });
    }
    exerciseA = a.id;
    exerciseB = b.id;
    const treatment = await t.prisma.treatment.create({
      data: {
        zoneId: zone.id,
        name: { ca: 'Pròtesi de genoll (Fase 1)' },
        pathology: { ca: 'Pròtesi de genoll' },
        description: { ca: 'Fase 1' },
        phase: 1,
        searchText: buildSearchText({ ca: 'Pròtesi de genoll' }),
        status: 'PUBLISHED',
        authorId: admin.id,
        exercises: { create: [a.id, b.id].map((exerciseId, order) => ({ exerciseId, order })) },
      },
    });
    const plan = (patientId: string) =>
      as(physio)
        .post('/bo/plans')
        .send({
          patientId,
          goal: 'Recuperar la flexió',
          startDate: MON,
          phases: [
            {
              treatmentId: treatment.id,
              durationDays: 14,
              weekdays: [1, 2, 3, 4, 5, 6, 7],
              suggestedTime: '18:00',
              overrides: [{ exerciseId: a.id, load: { sets: 2, reps: 15 } }],
            },
          ],
        })
        .expect(201);
    planId = (await plan(patient.id)).body.id as string;
    await plan(otherPatient.id);
  });

  async function sessionOn(user: User, date: string): Promise<{ id: string; status: string }> {
    const res = await as(user).get(`/sessions?from=${date}&to=${date}`).expect(200);
    return res.body[0];
  }

  const complete = (
    sessionId: string,
    occurredAt: string,
    extra: Partial<{ id: string; startedAt: string }> = {},
  ): SyncOperationInput => ({
    id: extra.id ?? randomUUID(),
    type: 'SESSION_COMPLETE',
    sessionId,
    occurredAt,
    complete: {
      exercises: [
        { id: exerciseA, done: true },
        { id: exerciseB, done: false },
      ],
      ...(extra.startedAt && { startedAt: extra.startedAt }),
    },
  });

  const feedback = (sessionId: string, occurredAt: string, rating = 3): SyncOperationInput => ({
    id: randomUUID(),
    type: 'SESSION_FEEDBACK',
    sessionId,
    occurredAt,
    feedback: { id: randomUUID(), rating, hasDoubt: false, comment: 'Em fa mal en doblegar-lo.' },
  });

  const sync = (user: User, operations: SyncOperationInput[]) =>
    as(user).post('/sync').send({ operations });

  describe('POST /sync', () => {
    it('applies a session and its feedback once, even if the same batch arrives again', async () => {
      clock.set(`${MON}T18:40`);
      const session = await sessionOn(patient, MON);
      const operations = [
        complete(session.id, madrid(`${MON}T18:25`), { startedAt: madrid(`${MON}T18:05`) }),
        feedback(session.id, madrid(`${MON}T18:27`)),
      ];

      const first = (await sync(patient, operations).expect(200)).body as SyncResponse;
      expect(first.results.map((r) => r.status)).toEqual(['APPLIED', 'APPLIED']);
      expect(first.results[0]!.result).toMatchObject({ id: session.id, status: 'DONE' });
      expect(first.results[1]!.result).toMatchObject({ rating: 3, alerted: true });

      // La resposta es va perdre i la app torna a enviar el lot: el mateix resultat, sense duplicats.
      const again = (await sync(patient, operations).expect(200)).body as SyncResponse;
      expect(again.results.map((r) => r.status)).toEqual(['DUPLICATE', 'DUPLICATE']);
      expect(again.results[1]!.result).toEqual(first.results[1]!.result);

      const stored = await t.prisma.scheduledSession.findUniqueOrThrow({
        where: { id: session.id },
        include: { exerciseLogs: true, feedback: true },
      });
      expect(stored.status).toBe('DONE');
      expect(stored.completedAt?.toISOString()).toBe(madrid(`${MON}T18:25`));
      expect(stored.startedAt?.toISOString()).toBe(madrid(`${MON}T18:05`));
      expect(stored.exerciseLogs).toHaveLength(2);
      expect(stored.feedback?.createdAt.toISOString()).toBe(madrid(`${MON}T18:27`));
      expect(await t.prisma.sessionFeedback.count()).toBe(1);
      expect(await t.prisma.alert.count({ where: { type: 'LOW_RATING' } })).toBe(1);
      expect(await t.prisma.syncOperation.count()).toBe(2);
    });

    it('does not duplicate anything when two batches arrive at the same time', async () => {
      clock.set(`${MON}T19:00`);
      const session = await sessionOn(patient, MON);
      const operations = [
        complete(session.id, madrid(`${MON}T18:30`)),
        feedback(session.id, madrid(`${MON}T18:31`)),
      ];
      const [a, b] = await Promise.all([
        sync(patient, operations).expect(200),
        sync(patient, operations).expect(200),
      ]);
      for (const res of [a, b]) {
        for (const result of (res.body as SyncResponse).results) {
          expect(['APPLIED', 'DUPLICATE']).toContain(result.status);
        }
      }
      expect(await t.prisma.sessionFeedback.count()).toBe(1);
      expect(await t.prisma.alert.count()).toBe(1);
      expect(await t.prisma.syncOperation.count()).toBe(2);
    });

    it('accepts a session done offline on its day after the night job marked it as missed', async () => {
      const session = await sessionOn(patient, MON);
      // Es fa a les 23:50 sense connexió; a les 00:15 el job la marca com a perduda.
      clock.set(`${TUE}T00:15`);
      const jobs = t.app.get(PlanJobsService);
      await jobs.nightly(clock.now());
      expect((await sessionOn(patient, MON)).status).toBe('MISSED');

      clock.set(`${TUE}T08:00`);
      // En línia continua sent un 409, i des de la cua només si es va fer el mateix dia.
      await as(patient)
        .post(`/sessions/${session.id}/complete`)
        .send({ exercises: [] })
        .expect(409);
      const lateOp = complete(session.id, madrid(`${TUE}T07:55`));
      // El rebuig, en l'idioma de la petició (ADR-089).
      const late = (await sync(patient, [lateOp]).set('Accept-Language', 'es').expect(200))
        .body as SyncResponse;
      expect(late.results[0]).toMatchObject({
        status: 'REJECTED',
        error: {
          statusCode: 409,
          code: 'SESSION_NOT_AVAILABLE',
          message: 'Esta sesión ya no se puede hacer',
        },
      });
      const res = (await sync(patient, [complete(session.id, madrid(`${MON}T23:50`))]).expect(200))
        .body as SyncResponse;
      expect(res.results[0]).toMatchObject({ status: 'APPLIED', result: { status: 'DONE' } });
      const stored = await t.prisma.scheduledSession.findUniqueOrThrow({
        where: { id: session.id },
      });
      expect(stored.completedAt?.toISOString()).toBe(madrid(`${MON}T23:50`));
      // Un rebuig es recorda: si torna a arribar, el mateix error (amb el text de la primera vegada).
      const replay = (await sync(patient, [lateOp]).expect(200)).body as SyncResponse;
      expect(replay.results[0]).toMatchObject({
        status: 'REJECTED',
        error: { code: 'SESSION_NOT_AVAILABLE', message: 'Esta sesión ya no se puede hacer' },
      });
    });

    it('never records a completion in the future', async () => {
      clock.set(`${MON}T18:00`);
      const session = await sessionOn(patient, MON);
      await sync(patient, [complete(session.id, madrid(`${TUE}T09:00`))]).expect(200);
      const stored = await t.prisma.scheduledSession.findUniqueOrThrow({
        where: { id: session.id },
      });
      expect(stored.completedAt?.toISOString()).toBe(madrid(`${MON}T18:00`));
    });

    it('rejects operations on other patients’ sessions and reused operation ids', async () => {
      clock.set(`${MON}T19:00`);
      const mine = await sessionOn(patient, MON);
      const theirs = await sessionOn(otherPatient, MON);
      const op = complete(mine.id, madrid(`${MON}T18:30`));
      const res = (
        await sync(patient, [complete(theirs.id, madrid(`${MON}T18:30`)), op]).expect(200)
      ).body as SyncResponse;
      expect(res.results[0]).toMatchObject({
        status: 'REJECTED',
        error: { statusCode: 404, code: 'NOT_FOUND' },
      });
      expect(res.results[1]!.status).toBe('APPLIED');
      expect((await sessionOn(otherPatient, MON)).status).toBe('PENDING');

      // Un altre usuari amb el mateix id d'operació: no veu ni aplica res.
      const reused = { ...op, sessionId: theirs.id };
      const other = (await sync(otherPatient, [reused]).expect(200)).body as SyncResponse;
      expect(other.results[0]).toMatchObject({ status: 'REJECTED', error: { code: 'CONFLICT' } });
      expect(other.results[0]!.result).toBeUndefined();
    });

    it('validates the batch', async () => {
      const session = await sessionOn(patient, MON);
      await sync(patient, []).expect(400);
      const many = Array.from({ length: 51 }, () => complete(session.id, madrid(`${MON}T10:00`)));
      await sync(patient, many).expect(400);
      await as(patient)
        .post('/sync')
        .send({
          operations: [
            { id: randomUUID(), type: 'SESSION_COMPLETE', sessionId: session.id, occurredAt: 'x' },
          ],
        })
        .expect(400);
      await as(patient)
        .post('/sync')
        .send({
          operations: [
            {
              id: randomUUID(),
              type: 'SESSION_COMPLETE',
              sessionId: session.id,
              occurredAt: madrid(`${MON}T10:00`),
            },
          ],
        })
        .expect(400);
      await sync(physio, [complete(session.id, madrid(`${MON}T10:00`))]).expect(403);
    });
  });

  describe('feedback attachments added through /sync (ADR-087)', () => {
    /** Pujada en tres passos: demanar-la, pujar el fitxer i confirmar-la. */
    async function upload(sessionId: string, user: User = patient): Promise<string> {
      const requested = await as(user)
        .post(`/sessions/${sessionId}/feedback/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
        .expect(201);
      await http()
        .put(requested.body.upload.url)
        .set('Content-Type', 'image/png')
        .send(PNG)
        .expect(204);
      await as(user)
        .post(`/sessions/${sessionId}/feedback/attachments/${requested.body.asset.id}/complete`)
        .expect(200);
      return requested.body.asset.id as string;
    }

    const attach = (
      sessionId: string,
      feedbackId: string,
      attachmentIds: string[],
      id = randomUUID(),
    ): SyncOperationInput => ({
      id,
      type: 'FEEDBACK_ATTACHMENTS',
      sessionId,
      occurredAt: madrid(`${MON}T18:45`),
      attach: { feedbackId, attachmentIds },
    });

    /** La sessió de dilluns feta i valorada amb un 3 (alerta) des de la cua. */
    async function rated(): Promise<{ sessionId: string; feedbackId: string }> {
      clock.set(`${MON}T18:50`);
      const session = await sessionOn(patient, MON);
      const rating = feedback(session.id, madrid(`${MON}T18:41`));
      const res = await sync(patient, [
        complete(session.id, madrid(`${MON}T18:40`)),
        rating,
      ]).expect(200);
      expect(res.body.results.map((r: { status: string }) => r.status)).toEqual([
        'APPLIED',
        'APPLIED',
      ]);
      return {
        sessionId: session.id,
        feedbackId: (rating as { feedback: { id: string } }).feedback.id,
      };
    }

    it('adds photos to a rating already sent, updates its alert and shows them to the physio', async () => {
      const { sessionId, feedbackId } = await rated();
      const alert = await t.prisma.alert.findFirstOrThrow({ where: { sourceId: feedbackId } });
      expect(alert.details).toMatchObject({ attachments: 0 });

      const first = await upload(sessionId);
      const op = attach(sessionId, feedbackId, [first]);
      const applied = await sync(patient, [op]).expect(200);
      expect(applied.body.results).toEqual([
        { id: op.id, status: 'APPLIED', result: { feedbackId, attachments: 1 } },
      ]);
      expect((await sync(patient, [op]).expect(200)).body.results[0].status).toBe('DUPLICATE');

      // Una altra operació amb el que ja hi és i un de nou: no dona error.
      const second = await upload(sessionId);
      const more = await sync(patient, [attach(sessionId, feedbackId, [first, second])]).expect(
        200,
      );
      expect(more.body.results[0]).toMatchObject({
        status: 'APPLIED',
        result: { feedbackId, attachments: 2 },
      });

      expect(
        (await t.prisma.alert.findFirstOrThrow({ where: { sourceId: feedbackId } })).details,
      ).toMatchObject({ attachments: 2, rating: 3 });
      const detail = await as(physio).get(`/bo/plans/${planId}`).expect(200);
      const rating = (detail.body.feedback as { id: string; attachments: { id: string }[] }[]).find(
        (f) => f.attachments.length > 0,
      );
      expect(rating!.attachments.map((a) => a.id).sort()).toEqual([first, second].sort());
      expect(await t.prisma.auditLog.count({ where: { action: 'feedback.attachments.add' } })).toBe(
        2,
      );
    });

    it('never goes over 3 files, nor takes files of another session or patient', async () => {
      const { sessionId, feedbackId } = await rated();
      const [a, b] = [await upload(sessionId), await upload(sessionId)];
      await sync(patient, [attach(sessionId, feedbackId, [a, b])]).expect(200);
      // Amb 2 a la valoració se'n poden pujar més, però en total no en pot tenir més de 3.
      const [c, d] = [await upload(sessionId), await upload(sessionId)];
      const tooMany = await sync(patient, [attach(sessionId, feedbackId, [c, d])]).expect(200);
      expect(tooMany.body.results[0]).toMatchObject({
        status: 'REJECTED',
        error: { statusCode: 400, code: 'VALIDATION_FAILED' },
      });
      await sync(patient, [attach(sessionId, feedbackId, [c])]).expect(200);
      const full = await as(patient)
        .post(`/sessions/${sessionId}/feedback/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
        .expect(409);
      expect(full.body.code).toBe('SESSION_NOT_AVAILABLE');

      // Un fitxer d'una altra sessió, una valoració que no és d'aquesta sessió i un altre pacient.
      clock.set(`${TUE}T18:50`);
      const tuesday = await sessionOn(patient, TUE);
      await sync(patient, [complete(tuesday.id, madrid(`${TUE}T18:40`))]).expect(200);
      const foreign = await upload(tuesday.id);
      const fromTuesday = await sync(patient, [attach(sessionId, feedbackId, [foreign])]).expect(
        200,
      );
      expect(fromTuesday.body.results[0].error).toMatchObject({ statusCode: 400 });
      const wrongRating = await sync(patient, [attach(tuesday.id, feedbackId, [foreign])]).expect(
        200,
      );
      expect(wrongRating.body.results[0].error).toMatchObject({
        statusCode: 404,
        message: 'Aquesta sessió no té aquesta valoració',
      });
      const intruder = await sync(otherPatient, [attach(sessionId, feedbackId, [d])]).expect(200);
      expect(intruder.body.results[0].error).toMatchObject({ statusCode: 404 });
      expect(await t.prisma.mediaAsset.count({ where: { feedbackId } })).toBe(3);
    });

    it('sends the upload limits in the offline bundle', async () => {
      const limits = t.app.get(UploadLimitsService);
      const bundle = (await as(patient).get('/me/offline').expect(200)).body as OfflineBundle;
      expect(bundle.uploadLimits).toEqual({
        imageBytes: await limits.maxBytes('FEEDBACK', 'IMAGE'),
        videoBytes: await limits.maxBytes('FEEDBACK', 'VIDEO'),
      });
      expect(bundle.uploadLimits.videoBytes).toBeGreaterThan(bundle.uploadLimits.imageBytes);
    });
  });

  describe('final questionnaire through /sync (ADR-086)', () => {
    const ANSWERS = {
      pain: 2,
      dailyImpact: 3,
      improvement: 8,
      satisfaction: 9,
      inPersonVisits: false,
      otherSources: true,
    };
    const requestedAt = new Date(madrid(`${TUE}T00:15`));

    /** Un qüestionari final i el pla del pacient amb la petició feta (la nit de dimarts). */
    async function requested(): Promise<string> {
      const questionnaire = await t.prisma.questionnaire.create({ data: finalQuestionnaireData() });
      await t.prisma.treatmentPlan.update({
        where: { id: planId },
        data: { finalQuestionnaireRequestedAt: requestedAt },
      });
      clock.set(`${TUE}T19:00`);
      return questionnaire.id;
    }

    const respond = (
      questionnaireId: string,
      occurredAt: string,
      answers: Record<string, unknown> = ANSWERS,
      id = randomUUID(),
    ) =>
      ({
        id,
        type: 'QUESTIONNAIRE_RESPONSE',
        occurredAt,
        response: { questionnaireId, planId, answers },
      }) as SyncOperationInput;

    it('saves the answers once, with the device time, and no session is needed', async () => {
      const questionnaireId = await requested();
      const op = respond(questionnaireId, madrid(`${TUE}T18:20`));
      const first = await sync(patient, [op]).expect(200);
      expect(first.body.results).toEqual([
        { id: op.id, status: 'APPLIED', result: { id: expect.any(String) } },
      ]);
      const again = await sync(patient, [op]).expect(200);
      expect(again.body.results).toEqual([
        { id: op.id, status: 'DUPLICATE', result: first.body.results[0].result },
      ]);

      const responses = await t.prisma.questionnaireResponse.findMany({ where: { planId } });
      expect(responses).toHaveLength(1);
      expect(responses[0]!.submittedAt.toISOString()).toBe(madrid(`${TUE}T18:20`));
      expect(responses[0]!.answers).toEqual(ANSWERS);
      expect(
        await t.prisma.syncOperation.findUniqueOrThrow({ where: { id: op.id } }),
      ).toMatchObject({ type: 'QUESTIONNAIRE_RESPONSE', sessionId: null, status: 'APPLIED' });
      expect((await as(patient).get('/questionnaires/pending').expect(200)).body).toEqual([]);
    });

    it('never dates the answers before the request, even with a late device clock', async () => {
      const questionnaireId = await requested();
      await sync(patient, [respond(questionnaireId, madrid(`${MON}T23:00`))]).expect(200);
      const [response] = await t.prisma.questionnaireResponse.findMany({ where: { planId } });
      expect(response!.submittedAt).toEqual(requestedAt);
      expect((await as(patient).get('/questionnaires/pending').expect(200)).body).toEqual([]);
    });

    it('keeps the answers if the physio closed the plan meanwhile', async () => {
      const questionnaireId = await requested();
      await as(physio)
        .post(`/bo/plans/${planId}/decision`)
        .send({ decision: 'FINISHED', note: 'Alta sense esperar el qüestionari' })
        .expect(200);
      const op = respond(questionnaireId, madrid(`${TUE}T18:20`));
      expect((await sync(patient, [op]).expect(200)).body.results[0].status).toBe('APPLIED');
      const detail = await as(physio).get(`/bo/plans/${planId}`).expect(200);
      expect(detail.body).toMatchObject({
        status: 'FINISHED',
        finalQuestionnaire: { requested: true, answered: true },
      });
      expect(detail.body.finalResponses[0].answers).toEqual(ANSWERS);
    });

    it('validates against the version the patient saw, even if a newer one is active', async () => {
      const seen = await requested();
      await t.prisma.questionnaire.update({ where: { id: seen }, data: { active: false } });
      await t.prisma.questionnaire.create({
        data: { ...finalQuestionnaireData(), version: '2.0', questions: [] },
      });
      const invalid = respond(seen, madrid(`${TUE}T18:20`), { pain: 11 });
      const rejected = await sync(patient, [invalid]).expect(200);
      expect(rejected.body.results[0]).toMatchObject({
        status: 'REJECTED',
        error: { statusCode: 400, code: 'VALIDATION_FAILED' },
      });
      const valid = await sync(patient, [respond(seen, madrid(`${TUE}T18:25`))]).expect(200);
      expect(valid.body.results[0].status).toBe('APPLIED');
    });

    it('rejects a second answer, a plan without the request and another patient’s plan', async () => {
      const questionnaireId = await requested();
      await sync(patient, [respond(questionnaireId, madrid(`${TUE}T18:20`))]).expect(200);
      // Ja respost (p. ex., des d'un altre dispositiu): 409, no una segona resposta.
      const twice = await sync(patient, [respond(questionnaireId, madrid(`${TUE}T18:30`))]).expect(
        200,
      );
      expect(twice.body.results[0]).toMatchObject({
        status: 'REJECTED',
        error: { statusCode: 409, code: 'CONFLICT', message: 'Ja has respost aquest qüestionari' },
      });
      await as(patient)
        .post(`/questionnaires/${questionnaireId}/responses`)
        .send({ planId, answers: ANSWERS })
        .expect(409);
      expect(await t.prisma.questionnaireResponse.count()).toBe(1);

      const intruder = await sync(otherPatient, [
        respond(questionnaireId, madrid(`${TUE}T18:20`)),
      ]).expect(200);
      expect(intruder.body.results[0].error).toMatchObject({ statusCode: 404 });
      await t.prisma.treatmentPlan.update({
        where: { id: planId },
        data: { finalQuestionnaireRequestedAt: null },
      });
      await t.prisma.questionnaireResponse.deleteMany();
      const notAsked = await sync(patient, [
        respond(questionnaireId, madrid(`${TUE}T18:20`)),
      ]).expect(200);
      expect(notAsked.body.results[0].error).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    });

    it('needs the session only in the session operations', async () => {
      const questionnaireId = await requested();
      await as(patient)
        .post('/sync')
        .send({
          operations: [
            {
              id: randomUUID(),
              type: 'QUESTIONNAIRE_RESPONSE',
              occurredAt: madrid(`${TUE}T18:20`),
            },
          ],
        })
        .expect(400);
      await as(patient)
        .post('/sync')
        .send({
          operations: [
            {
              id: randomUUID(),
              type: 'SESSION_FEEDBACK',
              occurredAt: madrid(`${TUE}T18:20`),
              feedback: { id: randomUUID(), rating: 7, hasDoubt: false },
            },
          ],
        })
        .expect(400);
      await as(patient)
        .post('/sync')
        .send({
          operations: [
            {
              id: randomUUID(),
              type: 'QUESTIONNAIRE_RESPONSE',
              occurredAt: madrid(`${TUE}T18:20`),
              response: { questionnaireId, planId, answers: 'tot bé' },
            },
          ],
        })
        .expect(400);
    });
  });

  describe('GET /me/offline', () => {
    it('bundles the plans, the sessions and each phase’s exercises with the patient’s load', async () => {
      const res = await as(patient).get('/me/offline').expect(200);
      const bundle = res.body as OfflineBundle;
      expect(bundle).toMatchObject({ from: '2026-10-16', to: '2027-01-17' });
      expect(bundle.plans.map((p) => p.id)).toEqual([planId]);
      // Pla de 14 dies cada dia, tot dins de l'interval.
      expect(bundle.sessions).toHaveLength(14);
      expect(bundle.sessions.every((s) => s.planId === planId)).toBe(true);
      expect(bundle.phases).toHaveLength(1);
      const [phase] = bundle.phases;
      expect(phase).toMatchObject({ planId, phaseOrder: 0, pathology: 'Pròtesi de genoll' });
      expect(phase!.exercises.map((e) => e.title)).toEqual(['Flexió', 'Extensió']);
      expect(phase!.exercises[0]!.load).toMatchObject({ sets: 2, reps: 15 });
      expect(phase!.exercises[0]!.video).toMatchObject({
        mimeType: 'video/webm',
        sizeBytes: 54_321,
      });
      expect(phase!.exercises[0]!.video!.assetId).toMatch(/^[0-9a-f-]{36}$/);
      expect(phase!.exercises[0]!.subtitles.map((s) => [s.locale, s.mimeType])).toEqual([
        ['ca', 'text/vtt'],
        ['es', 'text/vtt'],
      ]);
      expect(phase!.exercises[0]!.subtitles.every((s) => s.assetId && s.sizeBytes === 120)).toBe(
        true,
      );
      expect(phase!.exercises[1]!.video).toBeNull();
      expect(phase!.exercises[1]!.subtitles).toEqual([]);
      expect(bundle.pendingQuestionnaires).toEqual([]);

      await as(physio).get('/me/offline').expect(403);
    });
  });

  describe('notification preferences', () => {
    it('saves the reminder settings without touching the calendar ones', async () => {
      expect((await as(patient).get('/me/preferences').expect(200)).body).toEqual({
        calendarColor: '#E5533D',
        calendarSize: 'NORMAL',
        notificationsEnabled: false,
        soundEnabled: true,
        soundName: 'default',
        advanceMinutes: 15,
      });
      await as(patient).put('/me/preferences').send({ calendarSize: 'LARGE' }).expect(200);
      const res = await as(patient)
        .put('/me/preferences')
        .send({ notificationsEnabled: true, advanceMinutes: 1440, soundName: 'marimba' })
        .expect(200);
      expect(res.body).toMatchObject({
        calendarSize: 'LARGE',
        notificationsEnabled: true,
        soundEnabled: true,
        soundName: 'marimba',
        advanceMinutes: 1440,
      });
      await as(patient).put('/me/preferences').send({ advanceMinutes: 10 }).expect(400);
      await as(patient).put('/me/preferences').send({ soundName: 'sirena' }).expect(400);
      await as(patient).put('/me/preferences').send({ soundEnabled: 'sí' }).expect(400);
    });
  });

  describe('devices and push', () => {
    async function physioWrites(): Promise<void> {
      const conversation = await as(patient).get('/conversations/mine').expect(200);
      await as(physio)
        .post(`/conversations/${conversation.body.id}/messages`)
        .send({ id: randomUUID(), kind: 'TEXT', body: 'Com va el genoll?' })
        .expect(201);
    }

    it('notifies the patient’s devices without health data, only with notifications on', async () => {
      await as(patient)
        .put('/me/devices/device-clara-1')
        .send({ platform: 'ANDROID', token: 'token-1' })
        .expect(204);
      await physioWrites();
      expect(pushOutbox(t.app).to(patient.id)).toHaveLength(0);

      await as(patient).put('/me/preferences').send({ notificationsEnabled: true }).expect(200);
      await physioWrites();
      const [sent] = pushOutbox(t.app).to(patient.id);
      expect(sent).toMatchObject({
        targets: [{ platform: 'ANDROID', token: 'token-1' }],
        message: { title: 'Missatge nou', route: '/tabs/xat' },
      });
      expect(JSON.stringify(sent!.message)).not.toContain('genoll');

      // Les sessions perdudes també avisen (tres seguides).
      clock.set('2026-11-19T00:15');
      await t.app.get(PlanJobsService).nightly(clock.now());
      expect(pushOutbox(t.app).to(patient.id)[0]!.message.route).toBe('/tabs/inici');

      await as(patient).delete('/me/devices/device-clara-1').expect(204);
      pushOutbox(t.app).clear();
      await physioWrites();
      expect(pushOutbox(t.app).to(patient.id)).toHaveLength(0);
    });

    it('forgets the device tokens that the push provider reports as invalid (ADR-072)', async () => {
      await as(patient).put('/me/preferences').send({ notificationsEnabled: true }).expect(200);
      for (const [device, token] of [
        ['device-clara-1', 'token-ok'],
        ['device-clara-2', 'token-gone'],
      ]) {
        await as(patient)
          .put(`/me/devices/${device}`)
          .send({ platform: 'ANDROID', token })
          .expect(204);
      }
      pushOutbox(t.app).invalid.add('token-gone');
      await physioWrites();
      expect(pushOutbox(t.app).to(patient.id)[0]!.targets).toHaveLength(2);
      const rows = await t.prisma.deviceToken.findMany({ where: { userId: patient.id } });
      expect(rows.map((r) => r.token)).toEqual(['token-ok']);
    });

    it('moves a token to the account that registers it last', async () => {
      await as(patient)
        .put('/me/devices/device-shared-1')
        .send({ platform: 'IOS', token: 'shared-token' })
        .expect(204);
      await as(otherPatient)
        .put('/me/devices/device-shared-2')
        .send({ platform: 'IOS', token: 'shared-token' })
        .expect(204);
      const rows = await t.prisma.deviceToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ userId: otherPatient.id, deviceId: 'device-shared-2' });

      await as(patient)
        .put('/me/devices/x')
        .send({ platform: 'IOS', token: 'shared-token' })
        .expect(400);
      await as(patient)
        .put('/me/devices/device-clara-1')
        .send({ platform: 'SYMBIAN', token: 't' })
        .expect(400);
    });
  });
});
