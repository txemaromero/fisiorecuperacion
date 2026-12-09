import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsService } from '../src/analytics/analytics.module';
import { ChatSlaService } from '../src/chat/chat-sla.service';
import { DataCipher } from '../src/crypto/data-cipher.service';
import type { User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { PlanJobsService } from '../src/plans/plan-jobs.service';
import { MediaCleanupService } from '../src/storage/media-cleanup.service';
import { toDateColumn } from '../src/plans/local-time';
import { TeleconsultationRemindersService } from '../src/teleconsultations/teleconsultation-reminders.service';
import { createUser, mailbox } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

// L'AppModule valida l'entorn en importar-se: les tasques s'activen abans dels imports (només aquest
// fitxer; `setup-env.ts` les desactiva per a la resta).
const previousJobsEnabled = vi.hoisted(() => {
  const previous = process.env['JOBS_ENABLED'];
  process.env['JOBS_ENABLED'] = 'true';
  return previous;
});

/** Rellotge simulat; hora de Madrid a l'hivern (UTC+1). */
class FakeClock extends Clock {
  current = new Date('2026-11-25T00:15:00+01:00');
  override now(): Date {
    return new Date(this.current);
  }
  set(local: string): void {
    this.current = new Date(`${local}:00+01:00`);
  }
}

const at = (local: string) => new Date(`${local}:00+01:00`);
const HOUR = 3_600_000;

/** Tasques programades amb `JOBS_ENABLED=true`: el `@Cron`, l'execució única i els reintents (ADR-031). */
describe('Scheduled jobs (e2e)', () => {
  let t: TestApp;
  const clock = new FakeClock();
  let physio: User;
  let patient: User;

  const jobRuns = (name: string) =>
    t.prisma.jobRun.findMany({ where: { name }, orderBy: { startedAt: 'asc' } });

  beforeAll(async () => {
    t = await createTestApp((builder) => builder.overrideProvider(Clock).useValue(clock));
    // Els tests criden `scheduled()` directament: que el temporitzador real no s'hi encavalqui.
    for (const job of t.app.get(SchedulerRegistry).getCronJobs().values()) job.stop();
  });

  afterAll(async () => {
    await t?.close();
    if (previousJobsEnabled === undefined) delete process.env['JOBS_ENABLED'];
    else process.env['JOBS_ENABLED'] = previousJobsEnabled;
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    vi.restoreAllMocks();
    clock.set('2026-11-25T00:15');
    physio = await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
    patient = await createUser(t.app, t.prisma, { email: 'anna@example.test' });
    await t.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id },
    });
  });

  it('registers every scheduled job with the cron scheduler', () => {
    const names = [...t.app.get(SchedulerRegistry).getCronJobs().keys()];
    expect(names).toEqual(
      expect.arrayContaining([
        'plans-nightly',
        'teleconsultation-reminders',
        'chat-sla',
        'analytics-retention',
        'media-cleanup',
      ]),
    );
    // Les nocturnes es tornen a provar cada hora fins a les 5 (ADR-085).
    const cron = (name: string) =>
      String(t.app.get(SchedulerRegistry).getCronJob(name).cronTime.source);
    expect(cron('plans-nightly')).toBe('15 0-5 * * *');
    expect(cron('analytics-retention')).toBe('45 0-5 * * *');
    expect(cron('media-cleanup')).toBe('30 0-5 * * *');
  });

  describe('plans nightly job', () => {
    async function pendingSession(local: string) {
      const zone = await t.prisma.bodyZone.upsert({
        where: { slug: 'genoll' },
        update: {},
        create: {
          slug: 'genoll',
          name: { ca: 'Genoll' },
          svgRegionIds: ['knee-l'],
          view: 'FRONT',
          cocreationGroup: 'EEII',
          searchText: 'genoll',
        },
      });
      const treatment = await t.prisma.treatment.create({
        data: {
          zoneId: zone.id,
          name: { ca: 'Pròtesi de genoll' },
          pathology: { ca: 'Pròtesi de genoll' },
          description: { ca: '' },
          searchText: 'protesi genoll',
          status: 'PUBLISHED',
          authorId: physio.id,
        },
      });
      const plan = await t.prisma.treatmentPlan.create({
        data: {
          patientId: patient.id,
          physioId: physio.id,
          startDate: toDateColumn('2026-11-01'),
          endDate: toDateColumn('2026-12-31'),
          phases: {
            create: {
              treatmentId: treatment.id,
              order: 0,
              startDate: toDateColumn('2026-11-01'),
              durationDays: 60,
              weekdays: [1, 2, 3, 4, 5, 6, 7],
              suggestedTime: '10:00',
            },
          },
        },
        include: { phases: true },
      });
      return t.prisma.scheduledSession.create({
        data: { planPhaseId: plan.phases[0]!.id, patientId: patient.id, scheduledAt: at(local) },
      });
    }

    const statusOf = async (id: string) =>
      (await t.prisma.scheduledSession.findUniqueOrThrow({ where: { id } })).status;

    it('runs once per local day, even if the cron fires again', async () => {
      const yesterday = await pendingSession('2026-11-24T10:00');
      const jobs = t.app.get(PlanJobsService);

      await jobs.scheduled();
      expect(await statusOf(yesterday.id)).toBe('MISSED');
      const [run] = await jobRuns('plans-nightly');
      expect(run).toMatchObject({ runKey: '2026-11-25', finishedAt: expect.any(Date) });

      // Una segona execució el mateix dia (una altra instància de l'API) no fa res.
      const late = await pendingSession('2026-11-24T18:00');
      clock.set('2026-11-25T03:00');
      await jobs.scheduled();
      expect(await statusOf(late.id)).toBe('PENDING');
      expect(await jobRuns('plans-nightly')).toHaveLength(1);

      clock.set('2026-11-26T00:15');
      await jobs.scheduled();
      expect(await statusOf(late.id)).toBe('MISSED');
      expect((await jobRuns('plans-nightly')).map((r) => r.runKey)).toEqual([
        '2026-11-25',
        '2026-11-26',
      ]);
    });

    it('forgets a failed run so that it can be retried the same day', async () => {
      const session = await pendingSession('2026-11-24T10:00');
      const jobs = t.app.get(PlanJobsService);
      vi.spyOn(jobs, 'nightly').mockRejectedValueOnce(new Error('BD no disponible'));

      await expect(jobs.scheduled()).rejects.toThrow('BD no disponible');
      expect(await jobRuns('plans-nightly')).toEqual([]);
      expect(await statusOf(session.id)).toBe('PENDING');

      await jobs.scheduled();
      expect(await statusOf(session.id)).toBe('MISSED');
      expect(await jobRuns('plans-nightly')).toEqual([
        expect.objectContaining({ runKey: '2026-11-25', finishedAt: expect.any(Date) }),
      ]);
    });

    it('takes over a run that an instance left unfinished, but not one in progress (ADR-085)', async () => {
      const session = await pendingSession('2026-11-24T10:00');
      const jobs = t.app.get(PlanJobsService);
      // Una instància la va començar fa 10 minuts: encara pot estar treballant.
      await t.prisma.jobRun.create({
        data: {
          name: 'plans-nightly',
          runKey: '2026-11-25',
          startedAt: new Date(Date.now() - 10 * 60_000),
        },
      });
      await jobs.scheduled();
      expect(await statusOf(session.id)).toBe('PENDING');
      expect(await jobRuns('plans-nightly')).toEqual([
        expect.objectContaining({ runKey: '2026-11-25', finishedAt: null }),
      ]);

      // Fa més de 30 minuts i no ha acabat: la instància es va aturar. La propera hora la reprèn.
      await t.prisma.jobRun.updateMany({
        where: { name: 'plans-nightly' },
        data: { startedAt: new Date(Date.now() - 31 * 60_000) },
      });
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      clock.set('2026-11-25T01:15');
      await jobs.scheduled();
      expect(await statusOf(session.id)).toBe('MISSED');
      const [run] = await jobRuns('plans-nightly');
      expect(run).toMatchObject({ runKey: '2026-11-25', finishedAt: expect.any(Date) });
      expect(run!.startedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    });
  });

  describe('teleconsultation reminders', () => {
    const scheduledTele = () => {
      const cipher = t.app.get(DataCipher);
      return t.prisma.teleconsultation.create({
        data: {
          patientId: patient.id,
          physioId: physio.id,
          origin: 'PATIENT',
          reasonEnc: cipher.encrypt('Dubte sobre els exercicis'),
          preferredSlots: [],
          status: 'SCHEDULED',
          scheduledAt: at('2026-11-27T17:00'),
          provider: 'MEET',
          meetingUrlEnc: cipher.encrypt('https://meet.google.com/abc-defg-hij'),
        },
      });
    };
    const sent = () =>
      mailbox(t.app)
        .to(patient.email)
        .filter((m) => m.subject.includes('Recordatori')).length;

    it('sends the reminders once per quarter of an hour', async () => {
      const tele = await scheduledTele();
      const reminders = t.app.get(TeleconsultationRemindersService);

      clock.set('2026-11-26T17:37');
      await reminders.scheduled();
      expect(sent()).toBe(1);
      expect(await jobRuns('teleconsultation-reminders')).toEqual([
        expect.objectContaining({ runKey: '2026-11-26T16:30:00.000Z' }),
      ]);

      // Si es reprograma, es torna a enviar, però no fins al quart d'hora següent.
      await t.prisma.teleconsultation.update({
        where: { id: tele.id },
        data: { reminderSentAt: null },
      });
      clock.set('2026-11-26T17:44');
      await reminders.scheduled();
      expect(sent()).toBe(1);
      clock.set('2026-11-26T17:45');
      await reminders.scheduled();
      expect(sent()).toBe(2);
      expect(await jobRuns('teleconsultation-reminders')).toHaveLength(2);
    });

    it('tries again in the next quarter when the mail cannot be sent', async () => {
      const tele = await scheduledTele();
      const reminders = t.app.get(TeleconsultationRemindersService);
      vi.spyOn(mailbox(t.app), 'send').mockRejectedValueOnce(new Error('SMTP no disponible'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      clock.set('2026-11-26T17:37');
      await reminders.scheduled();
      expect(logged).toHaveBeenCalledWith('No s’ha pogut enviar el recordatori', expect.any(Error));
      expect(sent()).toBe(0);
      const pending = await t.prisma.teleconsultation.findUniqueOrThrow({ where: { id: tele.id } });
      expect(pending.reminderSentAt).toBeNull();

      clock.set('2026-11-26T17:52');
      await reminders.scheduled();
      expect(sent()).toBe(1);
    });
  });

  describe('chat SLA', () => {
    async function waitingConversation(user: User, since: Date) {
      const conversation = await t.prisma.conversation.create({ data: { patientId: user.id } });
      const messageId = randomUUID();
      await t.prisma.message.create({
        data: {
          id: messageId,
          conversationId: conversation.id,
          senderId: user.id,
          fromStaff: false,
          kind: 'TEXT',
          sentAt: since,
        },
      });
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { waitingSince: since, waitingMessageId: messageId, lastMessageAt: since },
      });
      return conversation;
    }

    it('checks the SLA once per quarter of an hour', async () => {
      clock.set('2026-11-25T10:05');
      const now = clock.now().getTime();
      await waitingConversation(patient, new Date(now - 49 * HOUR));
      const sla = t.app.get(ChatSlaService);

      await sla.scheduled();
      expect(await t.prisma.alert.count({ where: { type: 'SLA_BREACH' } })).toBe(1);
      expect(mailbox(t.app).to(physio.email)[0]?.subject).toContain('sense resposta');

      // Una altra conversa fora del SLA: no es veu fins a la següent execució.
      const pau = await createUser(t.app, t.prisma, { email: 'pau@example.test' });
      await waitingConversation(pau, new Date(now - 50 * HOUR));
      clock.set('2026-11-25T10:14');
      await sla.scheduled();
      expect(await t.prisma.alert.count({ where: { type: 'SLA_BREACH' } })).toBe(1);

      clock.set('2026-11-25T10:15');
      await sla.scheduled();
      expect(await t.prisma.alert.count({ where: { type: 'SLA_BREACH' } })).toBe(2);
      expect((await jobRuns('chat-sla')).map((r) => r.runKey)).toEqual([
        '2026-11-25T09:00:00.000Z',
        '2026-11-25T09:15:00.000Z',
      ]);
    });

    it('keeps the alert even if the mail to the physio fails', async () => {
      clock.set('2026-11-25T10:05');
      await waitingConversation(patient, new Date(clock.now().getTime() - 49 * HOUR));
      vi.spyOn(mailbox(t.app), 'send').mockRejectedValueOnce(new Error('SMTP no disponible'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      await t.app.get(ChatSlaService).scheduled();
      expect(logged).toHaveBeenCalledWith(
        'No s’ha pogut enviar el correu del SLA',
        expect.any(Error),
      );
      expect(await t.prisma.alert.count({ where: { type: 'SLA_BREACH' } })).toBe(1);
      expect(await jobRuns('chat-sla')).toEqual([
        expect.objectContaining({ finishedAt: expect.any(Date) }),
      ]);
    });
  });

  describe('analytics retention', () => {
    const visit = (day: string) => ({ userId: patient.id, day: toDateColumn(day), screen: '/' });

    it('purges the old visits once a day and retries after a failure', async () => {
      await t.prisma.screenVisit.createMany({
        data: [
          { ...visit('2025-11-20'), count: 1 },
          { ...visit('2026-11-20'), count: 1 },
        ],
      });
      const analytics = t.app.get(AnalyticsService);
      vi.spyOn(analytics, 'purge').mockRejectedValueOnce(new Error('BD no disponible'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // La fallada queda al log (no atura la resta de tasques) i l'execució es pot repetir.
      await expect(analytics.scheduled()).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledWith(
        'Purga de l’analítica fallida',
        expect.objectContaining({ message: 'BD no disponible' }),
      );
      expect(await jobRuns('analytics-retention')).toEqual([]);
      expect(await t.prisma.screenVisit.count()).toBe(2);

      await analytics.scheduled();
      expect(await t.prisma.screenVisit.count()).toBe(1);
      expect(await jobRuns('analytics-retention')).toEqual([
        expect.objectContaining({ runKey: '2026-11-25', finishedAt: expect.any(Date) }),
      ]);

      // El mateix dia no es torna a executar.
      await t.prisma.screenVisit.create({ data: { ...visit('2025-11-21'), count: 1 } });
      await analytics.scheduled();
      expect(await t.prisma.screenVisit.count()).toBe(2);
    });
  });

  describe('media cleanup (ADR-090)', () => {
    const orphan = (createdAt: Date) =>
      t.prisma.mediaAsset.create({
        data: {
          key: `chat/${randomUUID()}.png`,
          kind: 'IMAGE',
          mimeType: 'image/png',
          sizeBytes: 10,
          status: 'PENDING',
          scope: 'CHAT',
          uploadedById: patient.id,
          createdAt,
        },
      });

    it('cleans the files once a day and retries after a failure', async () => {
      await orphan(new Date(clock.now().getTime() - 2 * 24 * HOUR));
      const cleanup = t.app.get(MediaCleanupService);
      vi.spyOn(cleanup, 'purge').mockRejectedValueOnce(new Error('BD no disponible'));
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      // La fallada queda al log (no atura la resta de tasques) i l'execució es pot repetir.
      await expect(cleanup.scheduled()).resolves.toBeUndefined();
      expect(logged).toHaveBeenCalledWith(
        'Neteja dels fitxers fallida',
        expect.objectContaining({ message: 'BD no disponible' }),
      );
      expect(await jobRuns('media-cleanup')).toEqual([]);
      expect(await t.prisma.mediaAsset.count()).toBe(1);

      await cleanup.scheduled();
      expect(await t.prisma.mediaAsset.count()).toBe(0);
      expect(await jobRuns('media-cleanup')).toEqual([
        expect.objectContaining({ runKey: '2026-11-25', finishedAt: expect.any(Date) }),
      ]);

      // El mateix dia no es torna a executar.
      await orphan(new Date(clock.now().getTime() - 2 * 24 * HOUR));
      await cleanup.scheduled();
      expect(await t.prisma.mediaAsset.count()).toBe(1);
    });
  });
});
