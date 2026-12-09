import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEMO_CONTENT_NOTICE_CA } from '@e-rehab/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSearchText } from '../src/catalog/search-text';
import { parseCommand } from '../src/cli/args';
import { runCommand } from '../src/cli/commands';
import { BootstrapService, SetupError } from '../src/content/bootstrap.service';
import type { ContentManifest } from '../src/content/content-manifest';
import {
  ContentPackageError,
  ContentTransferService,
} from '../src/content/content-transfer.service';
import { InstallCheckService } from '../src/content/install-check.service';
import { finalQuestionnaireData } from '../src/plans/final-questionnaire';
import { ObjectStorage } from '../src/storage/object-storage';
import { createUser, mailbox, seedLegalDocuments } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 7)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(500, 1),
]);
const VTT = Buffer.from(
  ['WEBVTT', '', '00:00.000 --> 00:02.000', 'Doblega el genoll', ''].join('\n'),
  'utf8',
);
const VIDEO_KEY = 'catalog/videos/genoll-flexio.webm';
const THUMB_KEY = 'catalog/images/genoll-flexio.png';
const SUBTITLE_KEY = 'catalog/subtitles/genoll-flexio-ca.vtt';
const ID = {
  flexion: '01900000-0000-7000-8000-000000000001',
  squat: '01900000-0000-7000-8000-000000000002',
  draft: '01900000-0000-7000-8000-000000000003',
  knee: '01900000-0000-7000-8000-000000000011',
  onlyDraft: '01900000-0000-7000-8000-000000000012',
} as const;

/** Resposta ràpida compartida, amb traducció (ADR-084). */
const GEL = {
  title: { ca: 'Gel', es: 'Hielo' },
  body: { ca: 'Gel 15 minuts.', es: 'Hielo 15 minutos.' },
};
const gelReply = { title: { path: ['ca'], equals: 'Gel' } };
const read = async (stream: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/**
 * Posada en marxa d'una instal·lació i paquet de contingut (ADR-078, ADR-079): exportar el catàleg
 * publicat d'un entorn i importar-lo en una BD buida, amb el validador del dosier.
 */
describe('Setup and validated content transfer (e2e)', () => {
  let t: TestApp;
  let transfer: ContentTransferService;
  let storage: ObjectStorage;
  let dir: string;

  beforeAll(async () => {
    t = await createTestApp();
    transfer = t.app.get(ContentTransferService);
    storage = t.app.get(ObjectStorage);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    dir = await mkdtemp(join(tmpdir(), 'erehab-content-'));
    return () => rm(dir, { recursive: true, force: true });
  });

  const people = async () => ({
    editor: await createUser(t.app, t.prisma, {
      email: 'editora@example.test',
      role: 'CONTENT_EDITOR',
    }),
    physio: await createUser(t.app, t.prisma, {
      email: 'fisio@example.test',
      role: 'PHYSIO',
      fullName: 'Laia Fisio',
    }),
  });

  /** Un entorn d'origen: dos exercicis publicats (un amb vídeo i miniatura), un esborrany i textos. */
  async function sourceEnvironment(): Promise<void> {
    const { editor, physio } = await people();
    await storage.put(VIDEO_KEY, WEBM, 'video/webm');
    await storage.put(THUMB_KEY, PNG, 'image/png');
    await storage.put(SUBTITLE_KEY, VTT, 'text/vtt');
    const subtitle = await t.prisma.mediaAsset.create({
      data: {
        key: SUBTITLE_KEY,
        kind: 'SUBTITLE',
        mimeType: 'text/vtt',
        sizeBytes: VTT.length,
        status: 'READY',
      },
    });
    const video = await t.prisma.mediaAsset.create({
      data: {
        key: VIDEO_KEY,
        kind: 'VIDEO',
        mimeType: 'video/webm',
        sizeBytes: WEBM.length,
        status: 'READY',
      },
    });
    const thumb = await t.prisma.mediaAsset.create({
      data: {
        key: THUMB_KEY,
        kind: 'IMAGE',
        mimeType: 'image/png',
        sizeBytes: PNG.length,
        status: 'READY',
      },
    });
    const zone = await t.prisma.bodyZone.create({
      data: {
        slug: 'genoll',
        name: { ca: 'Genoll', es: 'Rodilla' },
        svgRegionIds: ['knee-l', 'knee-r'],
        view: 'FRONT',
        cocreationGroup: 'EEII',
        order: 3,
        searchText: buildSearchText({ ca: 'Genoll' }, 'genoll'),
      },
    });
    const published = {
      status: 'PUBLISHED' as const,
      authorId: editor.id,
      validatedById: physio.id,
      validatedAt: new Date(),
      publishedAt: new Date('2026-11-01T10:00:00Z'),
    };
    await t.prisma.exercise.create({
      data: {
        id: ID.flexion,
        title: { ca: 'Flexió de genoll', es: 'Flexión de rodilla' },
        description: { ca: 'Doblega el genoll a poc a poc.' },
        precautions: { ca: 'Sense dolor.' },
        defaultLoad: { sets: 3, reps: 10, restSec: 30 },
        tags: ['genoll'],
        videoAssetId: video.id,
        thumbnailAssetId: thumb.id,
        subtitles: { create: { locale: 'ca', assetId: subtitle.id } },
        searchText: 'x',
        ...published,
      },
    });
    await t.prisma.exercise.create({
      data: {
        id: ID.squat,
        title: { ca: 'Mig esquat' },
        description: { ca: 'Amb suport.' },
        precautions: { ca: 'Els genolls darrere les puntes.' },
        defaultLoad: { sets: 2 },
        tags: [],
        searchText: 'x',
        ...published,
      },
    });
    await t.prisma.exercise.create({
      data: {
        id: ID.draft,
        title: { ca: 'Esborrany' },
        description: { ca: '-' },
        precautions: { ca: '-' },
        defaultLoad: {},
        tags: [],
        searchText: 'x',
        status: 'DRAFT',
        authorId: editor.id,
      },
    });
    const treatment = (id: string, name: string, exercises: string[]) =>
      t.prisma.treatment.create({
        data: {
          id,
          zoneId: zone.id,
          pathology: { ca: 'Pròtesi de genoll' },
          name: { ca: name },
          description: { ca: 'Primeres setmanes.' },
          phase: 1,
          order: 0,
          sources: 'Guia clínica (2025).',
          tags: [],
          searchText: 'x',
          ...published,
          exercises: { create: exercises.map((exerciseId, order) => ({ exerciseId, order })) },
        },
      });
    await treatment(ID.knee, 'Pròtesi de genoll (Fase 1)', [ID.flexion, ID.draft, ID.squat]);
    await treatment(ID.onlyDraft, 'Només esborranys', [ID.draft]);
    await seedLegalDocuments(t.prisma);
    await t.prisma.questionnaire.create({ data: finalQuestionnaireData() });
    await t.prisma.quickReply.create({ data: { title: GEL.title, body: GEL.body } });
    await t.prisma.quickReply.create({
      data: { title: { ca: 'Personal' }, body: { ca: 'Només meva.' }, ownerId: physio.id },
    });
  }

  /** Exporta l'origen i deixa la destinació buida (BD i fitxers), com una instal·lació nova. */
  async function exportAndWipe(): Promise<void> {
    await sourceEnvironment();
    await transfer.exportTo(dir);
    await resetDatabase(t.prisma);
    await storage.delete(VIDEO_KEY);
    await storage.delete(THUMB_KEY);
    await storage.delete(SUBTITLE_KEY);
  }

  const manifest = async (): Promise<ContentManifest> =>
    JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as ContentManifest;
  const saveManifest = (m: ContentManifest) =>
    writeFile(join(dir, 'manifest.json'), JSON.stringify(m));
  const importErrors = async (options: {
    author: string;
    validator: string;
    allowDemo?: boolean;
  }) => {
    const error = await transfer.importFrom(dir, options).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContentPackageError);
    return (error as ContentPackageError).problems.join('\n');
  };

  it('exports the published catalogue with its files and imports it into an empty installation', async () => {
    await sourceEnvironment();
    const exported = await transfer.exportTo(dir);
    expect(exported).toMatchObject({
      zones: 1,
      exercises: 2,
      treatments: 1,
      media: 3,
      legal: 4,
      questionnaire: true,
      quickReplies: 1,
    });
    expect(exported.warnings).toEqual([
      expect.stringContaining('1 exercici(s) no publicat(s)'),
      expect.stringContaining("sense exercicis publicats, no s'exporta"),
    ]);
    const m = await manifest();
    expect(m.treatments[0]!.exercises).toEqual([ID.flexion, ID.squat]);
    expect(m.media.map((f) => f.key).sort()).toEqual([THUMB_KEY, SUBTITLE_KEY, VIDEO_KEY]);
    expect(m.exercises.find((e) => e.id === ID.flexion)!.subtitles).toEqual([
      { locale: 'ca', file: SUBTITLE_KEY },
    ]);
    expect(m.exercises.find((e) => e.id === ID.squat)!.subtitles).toEqual([]);
    // Només les compartides, amb les traduccions (ADR-084).
    expect(m.quickReplies).toEqual([GEL]);
    await expect(transfer.exportTo(dir)).rejects.toThrow(ContentPackageError);

    await resetDatabase(t.prisma);
    await storage.delete(VIDEO_KEY);
    await storage.delete(THUMB_KEY);
    await storage.delete(SUBTITLE_KEY);
    const { editor, physio } = await people();
    const options = { author: editor.email, validator: physio.email };

    const dry = await transfer.importFrom(dir, { ...options, dryRun: true });
    expect(dry).toMatchObject({
      dryRun: true,
      zones: { created: 1, updated: 0, unchanged: 0 },
      exercises: { created: 2 },
      treatments: { created: 1 },
      media: { uploaded: 3, reused: 0 },
      questionnaire: 'published',
      quickReplies: { created: 1 },
    });
    expect(await t.prisma.exercise.count()).toBe(0);
    expect(await storage.size(VIDEO_KEY)).toBeNull();

    const report = await transfer.importFrom(dir, options);
    expect(report.dryRun).toBe(false);
    expect(report.legal.published.sort()).toEqual(
      ['HEALTH_DATA', 'INFORMED_CONSENT', 'PRIVACY', 'TERMS'].sort(),
    );

    const flexion = await t.prisma.exercise.findUniqueOrThrow({
      where: { id: ID.flexion },
      include: { videoAsset: true, thumbnailAsset: true, subtitles: { include: { asset: true } } },
    });
    expect(flexion).toMatchObject({
      status: 'PUBLISHED',
      authorId: editor.id,
      validatedById: physio.id,
      searchText: buildSearchText({ ca: 'Flexió de genoll', es: 'Flexión de rodilla' }, ['genoll']),
      defaultLoad: { sets: 3, reps: 10, restSec: 30 },
    });
    expect(flexion.videoAsset).toMatchObject({ key: VIDEO_KEY, status: 'READY', scope: 'CATALOG' });
    expect((await read(await storage.read(VIDEO_KEY))).equals(WEBM)).toBe(true);
    expect((await read(await storage.read(THUMB_KEY))).equals(PNG)).toBe(true);
    expect(flexion.subtitles).toEqual([
      expect.objectContaining({
        locale: 'ca',
        asset: expect.objectContaining({ key: SUBTITLE_KEY, kind: 'SUBTITLE', status: 'READY' }),
      }),
    ]);
    expect((await read(await storage.read(SUBTITLE_KEY))).equals(VTT)).toBe(true);

    const knee = await t.prisma.treatment.findUniqueOrThrow({
      where: { id: ID.knee },
      include: { zone: true, exercises: { orderBy: { order: 'asc' } } },
    });
    expect(knee.status).toBe('PUBLISHED');
    expect(knee.validatedById).toBe(physio.id);
    expect(knee.zone.slug).toBe('genoll');
    expect(knee.exercises.map((link) => link.exerciseId)).toEqual([ID.flexion, ID.squat]);

    const events = await t.prisma.editorialEvent.findMany();
    expect(events).toHaveLength(3);
    expect(events.every((e) => e.toStatus === 'PUBLISHED' && e.actorId === editor.id)).toBe(true);
    expect(events[0]!.comment).toContain('validat amb el dosier signat');
    expect(await t.prisma.legalDocument.count()).toBe(4);
    expect(await t.prisma.questionnaire.count({ where: { kind: 'FINAL', active: true } })).toBe(1);
    expect(
      await t.prisma.quickReply.findMany({ select: { title: true, body: true, ownerId: true } }),
    ).toEqual([{ ...GEL, ownerId: null }]);
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'content.import' } });
    expect(audit).toMatchObject({ actorId: editor.id, actorRole: 'CONTENT_EDITOR' });

    // Tornar-lo a importar no canvia res.
    const again = await transfer.importFrom(dir, options);
    expect(again).toMatchObject({
      zones: { created: 0, updated: 0, unchanged: 1 },
      exercises: { created: 0, updated: 0, unchanged: 2 },
      treatments: { created: 0, updated: 0, unchanged: 1 },
      media: { uploaded: 0, reused: 3 },
      questionnaire: 'skipped',
      quickReplies: { unchanged: 1 },
    });
    expect(again.legal.published).toEqual([]);
    expect(await t.prisma.editorialEvent.count()).toBe(3);
  });

  it('updates what has changed and keeps what is not in the package', async () => {
    await exportAndWipe();
    const { editor, physio } = await people();
    const options = { author: editor.email, validator: physio.email };
    await transfer.importFrom(dir, options);
    const firstPublication = (
      await t.prisma.treatment.findUniqueOrThrow({ where: { id: ID.knee } })
    ).publishedAt;

    // A producció hi ha un exercici propi que el paquet no porta: no s'esborra.
    await t.prisma.exercise.create({
      data: {
        title: { ca: 'Propi' },
        description: { ca: '-' },
        precautions: { ca: '-' },
        defaultLoad: {},
        tags: [],
        searchText: 'propi',
        status: 'DRAFT',
        authorId: editor.id,
      },
    });
    await t.prisma.quickReply.updateMany({ where: gelReply, data: { body: { ca: 'Antic.' } } });
    const m = await manifest();
    m.exercises[1]!.description = { ca: 'Amb suport i sense dolor.' };
    m.zones[0]!.name = { ca: 'Genoll i ròtula' };
    await saveManifest(m);

    const report = await transfer.importFrom(dir, options);
    expect(report).toMatchObject({
      zones: { updated: 1 },
      exercises: { updated: 1, unchanged: 1 },
      // La zona canvia de nom: el tractament es torna a indexar.
      treatments: { updated: 1 },
      quickReplies: { updated: 1 },
    });
    expect(await t.prisma.exercise.count()).toBe(3);
    const knee = await t.prisma.treatment.findUniqueOrThrow({ where: { id: ID.knee } });
    expect(knee.searchText).toContain('rotula');
    // Es torna a validar, però conserva la data en què es va publicar per primer cop.
    expect(knee.publishedAt).toEqual(firstPublication);
    expect((await t.prisma.quickReply.findFirstOrThrow({ where: gelReply })).body).toEqual(
      GEL.body,
    );
  });

  it('still imports the quick replies of a package from before the translations (ADR-084)', async () => {
    await exportAndWipe();
    const { editor, physio } = await people();
    const options = { author: editor.email, validator: physio.email };
    // Format anterior: un text pla, que és el català.
    const m = await manifest();
    (m as unknown as { quickReplies: unknown }).quickReplies = [
      { title: 'Gel', body: 'Gel 15 minuts.' },
      { title: 'Visita', body: 'Et trucarem.' },
    ];
    await saveManifest(m);

    const report = await transfer.importFrom(dir, options);
    expect(report).toMatchObject({ quickReplies: { created: 2 } });
    const replies = await t.prisma.quickReply.findMany({ orderBy: { createdAt: 'asc' } });
    expect(replies.map((r) => [r.title, r.body, r.ownerId])).toEqual([
      [{ ca: 'Gel' }, { ca: 'Gel 15 minuts.' }, null],
      [{ ca: 'Visita' }, { ca: 'Et trucarem.' }, null],
    ]);
    // S'emparellen pel títol en català: la traducció nova del paquet actualitza la que hi ha.
    m.quickReplies = [GEL];
    await saveManifest(m);
    const again = await transfer.importFrom(dir, options);
    expect(again).toMatchObject({ quickReplies: { updated: 1 } });
    expect(await t.prisma.quickReply.count()).toBe(2);
    expect((await t.prisma.quickReply.findFirstOrThrow({ where: gelReply })).body).toEqual(
      GEL.body,
    );
  });

  it('only publishes legal texts and the questionnaire when the installation has none', async () => {
    await exportAndWipe();
    const { editor, physio } = await people();
    await seedLegalDocuments(t.prisma, '2.0');
    await t.prisma.questionnaire.create({ data: { ...finalQuestionnaireData(), version: '7' } });

    const report = await transfer.importFrom(dir, {
      author: editor.email,
      validator: physio.email,
    });
    expect(report.legal).toEqual({
      published: [],
      skipped: expect.arrayContaining(['TERMS', 'PRIVACY', 'INFORMED_CONSENT', 'HEALTH_DATA']),
    });
    expect(report.questionnaire).toBe('skipped');
    expect(await t.prisma.legalDocument.count()).toBe(4);
    expect(await t.prisma.questionnaire.findMany({ select: { version: true } })).toEqual([
      { version: '7' },
    ]);
  });

  it('refuses a package with damaged or disguised files, without writing anything', async () => {
    await exportAndWipe();
    const { editor, physio } = await people();
    const options = { author: editor.email, validator: physio.email };

    const m = await manifest();
    const video = m.media.find((f) => f.key === VIDEO_KEY)!;
    await saveManifest({
      ...m,
      media: m.media.map((f) => (f.key === VIDEO_KEY ? { ...f, sha256: '0'.repeat(64) } : f)),
    });
    expect(await importErrors(options)).toContain("l'empremta (sha256) no coincideix");

    // Un PNG amb el nom i l'empremta d'un vídeo: el tipus real no coincideix.
    const disguised = Buffer.concat([PNG, Buffer.alloc(WEBM.length - PNG.length, 1)]);
    await writeFile(join(dir, 'media', VIDEO_KEY), disguised);
    await saveManifest({
      ...m,
      media: m.media.map((f) =>
        f.key === VIDEO_KEY ? { ...video, sha256: sha256(disguised) } : f,
      ),
    });
    expect(await importErrors(options)).toContain('el contingut és image/png, no video/webm');

    await writeFile(join(dir, 'media', VIDEO_KEY), WEBM.subarray(0, 100));
    expect(await importErrors(options)).toContain('el manifest en diu');

    // Uns subtítols que comencen bé però no són UTF-8 (ADR-083), amb la mida i l'empremta al dia.
    const brokenVtt = Buffer.concat([VTT.subarray(0, VTT.length - 1), Buffer.from([0xff])]);
    await writeFile(join(dir, 'media', SUBTITLE_KEY), brokenVtt);
    await saveManifest({
      ...m,
      media: m.media.map((f) => (f.key === SUBTITLE_KEY ? { ...f, sha256: sha256(brokenVtt) } : f)),
    });
    expect(await importErrors(options)).toContain('no és un fitxer WebVTT vàlid');
    // Un subtítol que apunta a un fitxer que no és de subtítols.
    await saveManifest({
      ...m,
      exercises: m.exercises.map((e) =>
        e.id === ID.flexion ? { ...e, subtitles: [{ locale: 'es', file: THUMB_KEY }] } : e,
      ),
    });
    expect(await importErrors(options)).toContain('no és cap fitxer SUBTITLE del paquet');

    expect(await t.prisma.exercise.count()).toBe(0);
    expect(await t.prisma.mediaAsset.count()).toBe(0);
    expect(await storage.size(VIDEO_KEY)).toBeNull();
  });

  it('refuses demo content, wrong people and unknown regions', async () => {
    await exportAndWipe();
    const { editor, physio } = await people();
    const options = { author: editor.email, validator: physio.email };
    const m = await manifest();

    await saveManifest({
      ...m,
      exercises: m.exercises.map((e, i) =>
        i === 0 ? { ...e, description: { ca: `Text.\n\n${DEMO_CONTENT_NOTICE_CA}.` } } : e,
      ),
    });
    expect(await importErrors(options)).toContain('marca de demostració (1)');
    // Per provar-ho amb el seed de demostració.
    await expect(
      transfer.importFrom(dir, { ...options, allowDemo: true, dryRun: true }),
    ).resolves.toMatchObject({ exercises: { created: 2 } });

    await saveManifest(m);
    expect(await importErrors({ author: physio.email, validator: physio.email })).toContain(
      "no pot ser l'autor",
    );
    expect(await importErrors({ author: editor.email, validator: editor.email })).toContain(
      'ha de ser un fisioterapeuta (PHYSIO) actiu',
    );
    expect(await importErrors({ author: 'ningu@example.test', validator: physio.email })).toContain(
      '--author: ningu@example.test',
    );

    await saveManifest({ ...m, zones: [{ ...m.zones[0]!, svgRegionIds: ['genoll-l' as never] }] });
    expect(await importErrors(options)).toContain('zones.0.svgRegionIds.0');
    await saveManifest({ ...m, treatments: [{ ...m.treatments[0]!, zone: 'colze' }] });
    expect(await importErrors(options)).toContain('la zona colze no és al paquet');
    await writeFile(join(dir, 'manifest.json'), '{ no és JSON');
    expect(await importErrors(options)).toContain('No es pot llegir manifest.json');
    expect(await t.prisma.exercise.count()).toBe(0);
  });

  it('creates the first ADMIN without a password and sends the link to choose one', async () => {
    const setup = t.app.get(BootstrapService);
    const admin = await setup.createAdmin({
      email: ' Admin@Example.test ',
      fullName: 'Coordinació',
    });
    expect(admin.email).toBe('admin@example.test');
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'admin@example.test' } });
    expect(user).toMatchObject({ role: 'ADMIN', status: 'ACTIVE', passwordHash: null });
    expect(user.emailVerifiedAt).not.toBeNull();
    const [mail] = mailbox(t.app).to('admin@example.test');
    expect(mail?.text).toContain('/restablir-contrasenya');
    expect(
      await t.prisma.auditLog.count({
        where: { action: 'user.admin_bootstrap', entityId: user.id },
      }),
    ).toBe(1);

    await expect(
      setup.createAdmin({ email: 'admin@example.test', fullName: 'Una altra' }),
    ).rejects.toThrow(SetupError);
    await expect(setup.createAdmin({ email: 'no-és-un-correu', fullName: 'Nom' })).rejects.toThrow(
      'El correu no és vàlid',
    );
    await expect(setup.createAdmin({ email: 'b@example.test', fullName: 'X' })).rejects.toThrow(
      'El nom',
    );
    await expect(
      setup.createAdmin({ email: 'c@example.test', fullName: 'Nom', locale: 'fr' }),
    ).rejects.toThrow('Idioma no vàlid');
  });

  it('checks what a new installation still needs before opening', async () => {
    const check = () => t.app.get(InstallCheckService).check();
    const empty = await check();
    expect(empty.ok).toBe(false);
    const errors = empty.items.filter((i) => i.level === 'error').map((i) => i.message);
    expect(errors).toEqual([
      expect.stringContaining('Comptes ADMIN actius: 0'),
      expect.stringContaining('Fisioterapeutes actius: 0'),
      expect.stringContaining('Falten textos legals'),
      'No hi ha cap qüestionari final actiu',
      expect.stringContaining('Tractaments publicats amb exercicis: 0'),
    ]);
    expect(empty.items).toContainEqual({
      level: 'warning',
      message: expect.stringContaining('Amb un sol professional'),
    });

    await exportAndWipe();
    const { editor, physio } = await people();
    await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    await transfer.importFrom(dir, { author: editor.email, validator: physio.email });
    const ready = await check();
    expect(ready.ok).toBe(true);
    // L'únic avís: el vídeo WebM, que els iPhone amb iOS anterior al 17.4 no reprodueixen (ADR-083).
    expect(ready.items.filter((i) => i.level !== 'ok')).toEqual([
      {
        level: 'warning',
        message: expect.stringContaining('1 exercici(s) publicats amb vídeo WebM'),
      },
    ]);

    // Dades de demostració: avís, no error.
    await createUser(t.app, t.prisma, { email: 'pacient1@erehab.test' });
    await t.prisma.exercise.update({
      where: { id: ID.squat },
      data: { description: { ca: `Amb suport.\n\n${DEMO_CONTENT_NOTICE_CA}.` } },
    });
    const demo = await check();
    expect(demo.ok).toBe(true);
    expect(demo.items.filter((i) => i.level === 'warning').map((i) => i.message)).toEqual([
      expect.stringContaining('compte(s) de demostració'),
      expect.stringContaining('1 element(s) publicats amb la marca de demostració'),
      expect.stringContaining('vídeo WebM'),
    ]);
  });

  it('runs the commands the way the container does', async () => {
    const lines: string[] = [];
    const run = (...argv: string[]) => runCommand(parseCommand(argv), t.app, (l) => lines.push(l));

    expect(await run('check')).toBe(1);
    expect(lines.at(-1)).toBe('Encara no pot obrir: corregeix els ✖.');
    expect(lines.some((l) => l.startsWith('✖ Comptes ADMIN actius: 0'))).toBe(true);

    expect(
      await run('admin:create', '--email', 'admin@example.test', '--name', 'Coordinació'),
    ).toBe(0);
    expect(lines).toContain('Compte ADMIN creat: admin@example.test');
    expect(
      await run('admin:create', '--email', 'admin@example.test', '--name', 'Coordinació'),
    ).toBe(1);
    expect(lines.at(-1)).toBe('Ja hi ha un compte amb el correu admin@example.test');

    expect(await run('help')).toBe(0);
    expect(
      await run('content:import', '--from', dir, '--author', 'a@x.test', '--validator', 'b@x.test'),
    ).toBe(1);
    expect(lines.at(-1)).toContain('No es pot llegir manifest.json');

    await sourceEnvironment();
    const out = join(dir, 'paquet');
    expect(await run('content:export', '--out', out)).toBe(0);
    expect(lines).toContain('Zones: 1 · exercicis: 2 · tractaments: 1 · fitxers: 3');
    expect(
      await run(
        'content:import',
        '--from',
        out,
        '--author',
        'editora@example.test',
        '--validator',
        'fisio@example.test',
        '--dry-run',
      ),
    ).toBe(0);
    expect(lines).toContain('Exercicis: 0 nous, 0 actualitzats, 2 iguals');
    expect(lines.at(-1)).toContain('Simulació (--dry-run)');
  });
});

describe('ContentPackageError', () => {
  it('lists every problem in the message the CLI prints, without a stack trace', () => {
    const error = new ContentPackageError(['a', 'b']);
    expect(error.message).toBe('El paquet no es pot fer servir:\n- a\n- b');
    expect(error.problems).toEqual(['a', 'b']);
  });
});
