import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaScope, MediaStatus, User } from '../src/generated/prisma/client';
import { SPONSORS_KEY } from '../src/public-config/public-config.module';
import { MediaCleanupService } from '../src/storage/media-cleanup.service';
import { StorageService } from '../src/storage/storage.service';
import { createUser } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

const NOW = new Date('2026-12-08T01:30:00+01:00');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const text = (ca: string) => ({ ca });

/** Neteja dels fitxers que no fa servir res (ADR-090): què s'esborra, què es conserva i amb quins terminis. */
describe('Media cleanup (e2e)', () => {
  let t: TestApp;
  let service: MediaCleanupService;
  let storage: StorageService;
  let patient: User;
  let editor: User;

  beforeAll(async () => {
    t = await createTestApp();
    service = t.app.get(MediaCleanupService);
    storage = t.app.get(StorageService);
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    vi.restoreAllMocks();
    patient = await createUser(t.app, t.prisma, { email: 'anna@example.test' });
    editor = await createUser(t.app, t.prisma, {
      email: 'editor@example.test',
      role: 'CONTENT_EDITOR',
    });
  });

  /** Un fitxer amb el seu objecte a l'emmagatzematge (els `PENDING` i `REJECTED`, sense). */
  async function asset(
    scope: MediaScope,
    age: number,
    status: MediaStatus = 'READY',
    kind: 'IMAGE' | 'VIDEO' | 'SUBTITLE' = 'IMAGE',
  ) {
    const key = `test/${scope.toLowerCase()}/${randomUUID()}.bin`;
    const bytes = Buffer.from('fitxer de prova');
    if (status !== 'REJECTED') await storage.backend.put(key, bytes, 'application/octet-stream');
    return t.prisma.mediaAsset.create({
      data: {
        key,
        kind,
        mimeType: 'image/png',
        sizeBytes: bytes.length,
        status,
        scope,
        uploadedById: scope === 'CATALOG' || scope === 'BRANDING' ? editor.id : patient.id,
        createdAt: ago(age),
      },
    });
  }

  const exists = async (a: { id: string; key: string }) => ({
    row: (await t.prisma.mediaAsset.count({ where: { id: a.id } })) === 1,
    object: (await storage.backend.size(a.key)) !== null,
  });
  const kept = { row: true, object: true };
  const gone = { row: false, object: false };

  /** Una sessió feta del pacient amb la seva valoració. */
  async function feedback(): Promise<string> {
    const zone = await t.prisma.bodyZone.create({
      data: { slug: 'genoll', name: text('Genoll'), view: 'FRONT', cocreationGroup: 'EEII' },
    });
    const treatment = await t.prisma.treatment.create({
      data: {
        zoneId: zone.id,
        pathology: text('Gonartrosi'),
        name: text('Genoll'),
        description: text('Exercicis'),
        authorId: editor.id,
      },
    });
    const plan = await t.prisma.treatmentPlan.create({
      data: {
        patientId: patient.id,
        physioId: editor.id,
        startDate: new Date('2026-11-01'),
        endDate: new Date('2026-11-30'),
        phases: {
          create: {
            treatmentId: treatment.id,
            order: 1,
            startDate: new Date('2026-11-01'),
            durationDays: 30,
            suggestedTime: '18:00',
          },
        },
      },
      include: { phases: true },
    });
    const session = await t.prisma.scheduledSession.create({
      data: {
        planPhaseId: plan.phases[0]!.id,
        patientId: patient.id,
        scheduledAt: new Date('2026-11-10T17:00:00Z'),
        status: 'DONE',
      },
    });
    const row = await t.prisma.sessionFeedback.create({
      data: { id: randomUUID(), sessionId: session.id, rating: 7, hasDoubt: false },
    });
    return row.id;
  }

  it('deletes what nothing uses after its grace period and keeps the rest', async () => {
    const pendingOld = await asset('CHAT', 25 * HOUR, 'PENDING');
    const pendingNew = await asset('CHAT', 2 * HOUR, 'PENDING');
    const rejectedOld = await asset('FEEDBACK', 25 * HOUR, 'REJECTED');
    const rejectedNew = await asset('FEEDBACK', 2 * HOUR, 'REJECTED');

    // Fitxers del pacient: 7 dies.
    const chatOld = await asset('CHAT', 8 * DAY);
    const chatNew = await asset('CHAT', 6 * DAY);
    const feedbackOld = await asset('FEEDBACK', 8 * DAY);
    const profileOld = await asset('PROFILE', 8 * DAY);
    // Contingut: 30 dies.
    const catalogOld = await asset('CATALOG', 31 * DAY, 'READY', 'VIDEO');
    const catalogNew = await asset('CATALOG', 20 * DAY, 'READY', 'VIDEO');
    const logoOld = await asset('BRANDING', 31 * DAY);

    // Enllaçats, de qualsevol edat: no es toquen mai.
    const conversation = await t.prisma.conversation.create({ data: { patientId: patient.id } });
    const inMessage = await asset('CHAT', 400 * DAY);
    await t.prisma.message.create({
      data: {
        id: randomUUID(),
        conversationId: conversation.id,
        senderId: patient.id,
        fromStaff: false,
        kind: 'ATTACHMENT',
        attachmentId: inMessage.id,
        sentAt: ago(400 * DAY),
      },
    });
    const feedbackId = await feedback();
    const inFeedback = await asset('FEEDBACK', 400 * DAY);
    await t.prisma.mediaAsset.update({ where: { id: inFeedback.id }, data: { feedbackId } });
    const photo = await asset('PROFILE', 400 * DAY);
    await t.prisma.patientProfile.update({
      where: { userId: patient.id },
      data: { photoKey: photo.key },
    });
    const video = await asset('CATALOG', 400 * DAY, 'READY', 'VIDEO');
    const thumbnail = await asset('CATALOG', 400 * DAY);
    const subtitle = await asset('CATALOG', 400 * DAY, 'READY', 'SUBTITLE');
    await t.prisma.exercise.create({
      data: {
        title: text('Pont de glutis'),
        description: text('Descripció'),
        precautions: text('Precaucions'),
        defaultLoad: { sets: 3, reps: 10 },
        authorId: editor.id,
        videoAssetId: video.id,
        thumbnailAssetId: thumbnail.id,
        subtitles: { create: { locale: 'ca', assetId: subtitle.id } },
      },
    });
    const logo = await asset('BRANDING', 400 * DAY);
    await t.prisma.appSetting.create({
      data: {
        key: SPONSORS_KEY,
        value: [
          {
            id: randomUUID(),
            name: 'Patrocinador',
            url: null,
            logoAssetId: logo.id,
            visible: true,
          },
        ],
      },
    });

    const result = await service.purge(NOW);

    expect(result).toEqual({
      pending: 1,
      rejected: 1,
      unlinked: { CHAT: 1, FEEDBACK: 1, PROFILE: 1, CATALOG: 1, BRANDING: 1 },
      bytes: 5 * Buffer.byteLength('fitxer de prova'),
      objectErrors: 0,
    });
    for (const a of [pendingOld, chatOld, feedbackOld, profileOld, catalogOld, logoOld]) {
      expect(await exists(a)).toEqual(gone);
    }
    expect((await exists(rejectedOld)).row).toBe(false);
    for (const a of [pendingNew, chatNew, catalogNew]) expect(await exists(a)).toEqual(kept);
    expect((await exists(rejectedNew)).row).toBe(true);
    for (const a of [inMessage, inFeedback, photo, video, thumbnail, subtitle, logo]) {
      expect(await exists(a)).toEqual(kept);
    }

    // Només els totals a l'auditoria, sense actor (al backoffice, «Sistema»).
    const audit = await t.prisma.auditLog.findMany({ where: { action: 'media.purged' } });
    expect(audit).toEqual([
      expect.objectContaining({
        actorId: null,
        entity: 'MediaAsset',
        subjectUserId: null,
        metadata: expect.objectContaining({ total: 7, pending: 1, rejected: 1 }),
      }),
    ]);

    // Una segona passada no troba res ni deixa cap altra entrada.
    expect(await service.purge(NOW)).toMatchObject({ pending: 0, rejected: 0, bytes: 0 });
    expect(await t.prisma.auditLog.count({ where: { action: 'media.purged' } })).toBe(1);
  });

  it('deletes the attachments of a rating that no longer exists', async () => {
    const feedbackId = await feedback();
    const attachment = await asset('FEEDBACK', 10 * DAY);
    await t.prisma.mediaAsset.update({ where: { id: attachment.id }, data: { feedbackId } });
    expect((await service.purge(NOW)).unlinked.FEEDBACK).toBe(0);

    // Sense la valoració (p. ex., en esborrar-se el pla), el fitxer queda sense enllaçar.
    await t.prisma.sessionFeedback.delete({ where: { id: feedbackId } });
    expect((await service.purge(NOW)).unlinked.FEEDBACK).toBe(1);
    expect(await exists(attachment)).toEqual(gone);
  });

  it('deletes the row even if the object cannot be deleted, and logs it', async () => {
    const orphan = await asset('CHAT', 8 * DAY);
    vi.spyOn(storage.backend, 'delete').mockRejectedValueOnce(new Error('S3 no disponible'));
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const result = await service.purge(NOW);

    expect(result).toMatchObject({ unlinked: { CHAT: 1 }, objectErrors: 1 });
    expect(await exists(orphan)).toEqual({ row: false, object: true });
    expect(warned).toHaveBeenCalledWith(expect.stringContaining(orphan.key));
  });

  it('stops at the limit per run and leaves the rest for the next night', async () => {
    for (let i = 0; i < 3; i++) await asset('CHAT', 8 * DAY);
    await asset('PROFILE', 8 * DAY);

    expect(await service.purge(NOW, 2)).toMatchObject({ unlinked: { CHAT: 2, PROFILE: 0 } });
    expect(await service.purge(NOW, 2)).toMatchObject({ unlinked: { CHAT: 1, PROFILE: 1 } });
  });
});
