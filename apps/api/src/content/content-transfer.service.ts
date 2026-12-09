import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable } from '@nestjs/common';
import {
  hasDemoContentNotice,
  type I18nText,
  type LegalDocumentType,
  type Locale,
  type MediaKind,
  type QuestionTemplate,
  type Role,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { validateQuestions } from '../admin/admin-requests.service';
import { AuditService } from '../audit/audit.service';
import { EDITOR_ROLES } from '../catalog/editorial-policy';
import { cleanI18nText, i18nTextOf, quickReplyView } from '../chat/quick-reply-text';
import { EXERCISE_MEDIA_INCLUDE } from '../catalog/catalog.service';
import { buildSearchText } from '../catalog/search-text';
import type { Prisma } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { PrismaService } from '../prisma/prisma.service';
import {
  detectMediaType,
  isAllowedMediaType,
  isValidWebVtt,
  SNIFF_BYTES,
} from '../storage/media-type';
import { ObjectStorage } from '../storage/object-storage';
import { UploadLimitsService } from '../storage/upload-limits.service';
import {
  CONTENT_FORMAT,
  CONTENT_FORMAT_VERSION,
  type ContentManifest,
  contentManifestSchema,
  MANIFEST_FILE,
  MEDIA_DIR,
  type ManifestExercise,
  type ManifestTreatment,
} from './content-manifest';

/** Un paquet que no es pot importar: la llista de problemes, sense haver escrit res. */
export class ContentPackageError extends Error {
  constructor(readonly problems: string[]) {
    super(`El paquet no es pot fer servir:\n- ${problems.join('\n- ')}`);
  }
}

export interface ImportOptions {
  /** Email de qui importa (CONTENT_EDITOR o ADMIN): consta com a autor. */
  author: string;
  /** Email del fisioterapeuta que ha validat el contingut (el dosier signat). */
  validator: string;
  dryRun?: boolean;
  /** Accepta contingut amb la marca de demostració (només per provar). */
  allowDemo?: boolean;
}

export interface Changes {
  created: number;
  updated: number;
  unchanged: number;
}

export interface ImportReport {
  dryRun: boolean;
  exportedAt: string;
  zones: Changes;
  exercises: Changes;
  treatments: Changes;
  media: { uploaded: number; reused: number };
  legal: { published: LegalDocumentType[]; skipped: LegalDocumentType[] };
  questionnaire: 'published' | 'skipped' | 'absent';
  quickReplies: Changes;
}

export interface ExportReport {
  zones: number;
  exercises: number;
  treatments: number;
  media: number;
  legal: number;
  questionnaire: boolean;
  quickReplies: number;
  warnings: string[];
}

const changes = (): Changes => ({ created: 0, updated: 0, unchanged: 0 });
/** JSON amb les claus ordenades: l'ordre en què les desa cada entorn no compta com a canvi. */
const stable = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(stable)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, stable((value as Record<string, unknown>)[key])]),
        )
      : value;
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
const byLocale = (a: { locale: Locale }, b: { locale: Locale }): number =>
  SUPPORTED_LOCALES.indexOf(a.locale) - SUPPORTED_LOCALES.indexOf(b.locale);
/** Subtítols d'un exercici com al manifest: idioma i clau del fitxer, en l'ordre dels idiomes. */
const subtitleFiles = (rows: { locale: Locale; asset: { key: string } }[]) =>
  [...rows].sort(byLocale).map(({ locale, asset }) => ({ locale, file: asset.key }));
const json = (value: unknown) => value as Prisma.InputJsonValue;
/** Treu les claus buides (`es`, `en` sense text) perquè la comparació no depengui de l'origen. */
const i18n = (value: unknown): I18nText =>
  Object.fromEntries(
    Object.entries((value ?? {}) as Record<string, unknown>).filter(
      ([, v]) => typeof v === 'string' && v !== '',
    ),
  ) as I18nText;

const DEMO_SOURCES = 'Contingut de demostració';

/**
 * Exporta i importa el contingut validat entre entorns (ADR-079). L'export pren el catàleg
 * PUBLICAT i els seus fitxers; l'import ho valida tot abans d'escriure res, crea o actualitza (mai no
 * esborra) i ho deixa publicat amb el fisioterapeuta que ha signat el dosier com a validador.
 */
@Injectable()
export class ContentTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
    private readonly limits: UploadLimitsService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  // ---------------------------------------------------------------------------
  // Exportar
  // ---------------------------------------------------------------------------

  async exportTo(dir: string): Promise<ExportReport> {
    await this.assertEmptyDir(dir);
    const warnings: string[] = [];
    const now = this.clock.now();

    const exerciseRows = await this.prisma.exercise.findMany({
      where: { status: 'PUBLISHED' },
      include: EXERCISE_MEDIA_INCLUDE,
      orderBy: { id: 'asc' },
    });
    const published = new Set(exerciseRows.map((e) => e.id));
    const treatmentRows = await this.prisma.treatment.findMany({
      where: { status: 'PUBLISHED' },
      include: { zone: true, exercises: { orderBy: { order: 'asc' } } },
      orderBy: [{ zone: { order: 'asc' } }, { order: 'asc' }, { id: 'asc' }],
    });

    const media = new Map<string, { key: string; kind: MediaKind; mimeType: string }>();
    const assetKey = (
      asset: { key: string; kind: MediaKind; mimeType: string; status: string } | null,
      label: string,
    ): string | null => {
      if (!asset) return null;
      if (asset.status !== 'READY') {
        warnings.push(`${label}: el fitxer ${asset.key} no està llest i no s'exporta`);
        return null;
      }
      media.set(asset.key, { key: asset.key, kind: asset.kind, mimeType: asset.mimeType });
      return asset.key;
    };

    const exercises: ManifestExercise[] = exerciseRows.map((e) => ({
      id: e.id,
      title: i18n(e.title),
      description: i18n(e.description),
      precautions: i18n(e.precautions),
      defaultLoad: (e.defaultLoad ?? {}) as ManifestExercise['defaultLoad'],
      tags: e.tags,
      video: assetKey(e.videoAsset, `Exercici ${e.id}`),
      thumbnail: assetKey(e.thumbnailAsset, `Exercici ${e.id}`),
      videoUrl: e.videoUrl,
      videoLicense: e.videoLicense,
      subtitles: [...e.subtitles].sort(byLocale).flatMap(({ locale, asset }) => {
        const file = assetKey(asset, `Exercici ${e.id} (subtítols ${locale})`);
        return file ? [{ locale, file }] : [];
      }),
    }));

    const treatments: ManifestTreatment[] = [];
    for (const t of treatmentRows) {
      const linked = t.exercises.map((link) => link.exerciseId);
      const kept = linked.filter((id) => published.has(id));
      if (kept.length === 0) {
        warnings.push(`Tractament ${t.id}: sense exercicis publicats, no s'exporta`);
        continue;
      }
      if (kept.length < linked.length) {
        warnings.push(
          `Tractament ${t.id}: ${linked.length - kept.length} exercici(s) no publicat(s) queden fora`,
        );
      }
      treatments.push({
        id: t.id,
        zone: t.zone.slug,
        pathology: i18n(t.pathology),
        name: i18n(t.name),
        description: i18n(t.description),
        phase: t.phase,
        order: t.order,
        sources: t.sources,
        tags: t.tags,
        exercises: kept,
      });
    }

    const zoneSlugs = new Set(treatments.map((t) => t.zone));
    const zones = treatmentRows
      .map((t) => t.zone)
      .filter((z, i, all) => zoneSlugs.has(z.slug) && all.findIndex((x) => x.id === z.id) === i)
      .map((z) => ({
        slug: z.slug,
        name: i18n(z.name),
        svgRegionIds: z.svgRegionIds,
        view: z.view,
        cocreationGroup: z.cocreationGroup,
        order: z.order,
      })) as ContentManifest['zones'];

    // Textos legals vigents: el més recent publicat de cada tipus i idioma.
    const legalRows = await this.prisma.legalDocument.findMany({
      where: { publishedAt: { lte: now } },
      orderBy: { publishedAt: 'desc' },
    });
    const legal = legalRows
      .filter((d, i, all) => all.findIndex((x) => x.type === d.type && x.locale === d.locale) === i)
      .map((d) => ({
        type: d.type,
        version: d.version,
        locale: d.locale,
        title: d.title,
        body: d.body,
      }));

    const questionnaireRow = await this.prisma.questionnaire.findFirst({
      where: { kind: 'FINAL', active: true },
      orderBy: { createdAt: 'desc' },
    });
    const quickReplies = (
      await this.prisma.quickReply.findMany({
        where: { ownerId: null },
        orderBy: { createdAt: 'asc' },
        select: { title: true, body: true },
      })
    ).map((r) => ({ title: i18nTextOf(r.title), body: i18nTextOf(r.body) }));

    const files: ContentManifest['media'] = [];
    for (const item of media.values()) {
      const target = join(dir, MEDIA_DIR, item.key);
      await mkdir(dirname(target), { recursive: true });
      const { sha256, size } = await this.copyWithHash(await this.storage.read(item.key), target);
      files.push({ ...item, sizeBytes: size, sha256 });
    }

    const manifest: ContentManifest = {
      format: CONTENT_FORMAT,
      version: CONTENT_FORMAT_VERSION,
      exportedAt: now.toISOString(),
      zones,
      exercises,
      treatments,
      media: files,
      legal,
      questionnaire: questionnaireRow && {
        version: questionnaireRow.version,
        title: i18n(questionnaireRow.title),
        questions: questionnaireRow.questions as Record<string, unknown>[],
      },
      quickReplies,
    };
    await writeFile(join(dir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
    return {
      zones: zones.length,
      exercises: exercises.length,
      treatments: treatments.length,
      media: files.length,
      legal: legal.length,
      questionnaire: questionnaireRow !== null,
      quickReplies: quickReplies.length,
      warnings,
    };
  }

  // ---------------------------------------------------------------------------
  // Importar
  // ---------------------------------------------------------------------------

  async importFrom(dir: string, options: ImportOptions): Promise<ImportReport> {
    const manifest = await this.readManifest(dir);
    const problems = this.checkConsistency(manifest, options.allowDemo === true);
    const people = await this.resolvePeople(options, problems);
    await this.checkFiles(dir, manifest, problems);
    if (problems.length > 0 || !people) throw new ContentPackageError(problems);

    const plan = await this.plan(manifest);
    const report: ImportReport = {
      dryRun: options.dryRun === true,
      exportedAt: manifest.exportedAt,
      zones: plan.zones.counts,
      exercises: plan.exercises.counts,
      treatments: plan.treatments.counts,
      media: { uploaded: plan.uploads.length, reused: manifest.media.length - plan.uploads.length },
      legal: plan.legal,
      questionnaire: plan.questionnaire,
      quickReplies: plan.quickReplies.counts,
    };
    if (options.dryRun) return report;

    // Primer els fitxers (idempotent per clau): si després falla la BD, tornar a importar els reaprofita.
    for (const item of plan.uploads) {
      const path = join(dir, MEDIA_DIR, item.key);
      await this.storage.put(item.key, createReadStream(path), item.mimeType, item.sizeBytes);
    }
    await this.write(manifest, plan, people);
    return report;
  }

  private async readManifest(dir: string): Promise<ContentManifest> {
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(join(dir, MANIFEST_FILE), 'utf8'));
    } catch (error) {
      throw new ContentPackageError([
        `No es pot llegir ${MANIFEST_FILE} a ${dir}: ${(error as Error).message}`,
      ]);
    }
    const parsed = contentManifestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ContentPackageError(
        parsed.error.issues.map(
          (issue) => `${issue.path.join('.') || 'manifest'}: ${issue.message}`,
        ),
      );
    }
    return parsed.data;
  }

  /** Coherència interna del paquet (referències, duplicats, plantilla, marca de demostració). */
  private checkConsistency(m: ContentManifest, allowDemo: boolean): string[] {
    const problems: string[] = [];
    const duplicates = (label: string, values: string[]) => {
      const seen = new Set<string>();
      for (const value of values) {
        if (seen.has(value)) problems.push(`${label} repetit: ${value}`);
        seen.add(value);
      }
    };
    duplicates(
      'Zona',
      m.zones.map((z) => z.slug),
    );
    duplicates(
      'Exercici',
      m.exercises.map((e) => e.id),
    );
    duplicates(
      'Tractament',
      m.treatments.map((t) => t.id),
    );
    duplicates(
      'Fitxer',
      m.media.map((f) => f.key),
    );
    duplicates(
      'Resposta ràpida',
      m.quickReplies.map((r) => r.title.ca),
    );

    const zones = new Set(m.zones.map((z) => z.slug));
    const exercises = new Set(m.exercises.map((e) => e.id));
    const media = new Map(m.media.map((f) => [f.key, f]));
    for (const f of m.media) {
      if (!isAllowedMediaType(f.kind, f.mimeType)) {
        problems.push(`Fitxer ${f.key}: el tipus ${f.mimeType} no és vàlid per a ${f.kind}`);
      }
    }
    for (const e of m.exercises) {
      for (const [field, kind] of [
        ['video', 'VIDEO'],
        ['thumbnail', 'IMAGE'],
      ] as const) {
        const key = e[field];
        if (key && media.get(key)?.kind !== kind) {
          problems.push(`Exercici ${e.id}: ${field} (${key}) no és cap fitxer ${kind} del paquet`);
        }
      }
      for (const subtitle of e.subtitles) {
        if (media.get(subtitle.file)?.kind !== 'SUBTITLE') {
          problems.push(
            `Exercici ${e.id}: subtítols ${subtitle.locale} (${subtitle.file}) no és cap fitxer SUBTITLE del paquet`,
          );
        }
      }
      if (new Set(e.subtitles.map((s) => s.locale)).size !== e.subtitles.length) {
        problems.push(`Exercici ${e.id}: subtítols repetits per a un mateix idioma`);
      }
      if (e.videoUrl && !e.videoLicense) {
        problems.push(`Exercici ${e.id}: un vídeo extern necessita la llicència`);
      }
    }
    for (const t of m.treatments) {
      if (!zones.has(t.zone))
        problems.push(`Tractament ${t.id}: la zona ${t.zone} no és al paquet`);
      for (const id of t.exercises) {
        if (!exercises.has(id))
          problems.push(`Tractament ${t.id}: l'exercici ${id} no és al paquet`);
      }
      if (new Set(t.exercises).size !== t.exercises.length) {
        problems.push(`Tractament ${t.id}: exercicis repetits`);
      }
    }
    if (m.questionnaire) {
      const errors = validateQuestions(m.questionnaire.questions as unknown as QuestionTemplate[]);
      for (const error of errors) problems.push(`Qüestionari: ${error}`);
    }
    if (!allowDemo) {
      const marked = [
        ...m.exercises
          .filter((e) => [e.title, e.description, e.precautions].some((t) => this.hasDemoMark(t)))
          .map((e) => `exercici ${e.id}`),
        ...m.treatments
          .filter(
            (t) =>
              [t.name, t.pathology, t.description].some((x) => this.hasDemoMark(x)) ||
              (t.sources ?? '').includes(DEMO_SOURCES),
          )
          .map((t) => `tractament ${t.id}`),
      ];
      if (marked.length > 0) {
        problems.push(
          `Hi ha contingut amb la marca de demostració (${marked.length}): ${marked.slice(0, 5).join(', ')}${marked.length > 5 ? '…' : ''}. Treu-la en validar-lo o fes servir --allow-demo per provar.`,
        );
      }
    }
    return problems;
  }

  private hasDemoMark(text: I18nText): boolean {
    return Object.values(text).some((value) => hasDemoContentNotice(value ?? ''));
  }

  private async resolvePeople(
    options: ImportOptions,
    problems: string[],
  ): Promise<{ author: { id: string; role: Role }; validator: { id: string } } | null> {
    const find = (email: string) =>
      this.prisma.user.findUnique({
        where: { email: email.trim().toLowerCase() },
        select: { id: true, role: true, status: true },
      });
    const [author, validator] = await Promise.all([find(options.author), find(options.validator)]);
    if (!author || author.status !== 'ACTIVE' || !EDITOR_ROLES.includes(author.role)) {
      problems.push(`--author: ${options.author} ha de ser un CONTENT_EDITOR o ADMIN actiu`);
    }
    if (!validator || validator.status !== 'ACTIVE' || validator.role !== 'PHYSIO') {
      problems.push(`--validator: ${options.validator} ha de ser un fisioterapeuta (PHYSIO) actiu`);
    }
    if (author && validator && author.id === validator.id) {
      problems.push("--validator no pot ser l'autor (ADR-026)");
    }
    return author && validator ? { author, validator } : null;
  }

  /** Cada fitxer: hi és, té la mida i l'empremta del manifest, el tipus real i cap dins del límit. */
  private async checkFiles(dir: string, m: ContentManifest, problems: string[]): Promise<void> {
    for (const f of m.media) {
      const path = join(dir, MEDIA_DIR, f.key);
      let size: number;
      try {
        size = (await stat(path)).size;
      } catch {
        problems.push(`Fitxer ${f.key}: no és a ${MEDIA_DIR}/`);
        continue;
      }
      if (size !== f.sizeBytes) {
        problems.push(`Fitxer ${f.key}: fa ${size} bytes i el manifest en diu ${f.sizeBytes}`);
        continue;
      }
      const max = await this.limits.maxBytes('CATALOG', f.kind);
      if (size > max) problems.push(`Fitxer ${f.key}: supera el límit del catàleg (${max} bytes)`);
      const detected = detectMediaType(await this.readStart(path));
      if (detected !== f.mimeType) {
        problems.push(
          `Fitxer ${f.key}: el contingut és ${detected ?? 'desconegut'}, no ${f.mimeType}`,
        );
      } else if (f.kind === 'SUBTITLE' && size <= max && !isValidWebVtt(await readFile(path))) {
        // Un fitxer de text no es reconeix pels primers bytes: es comprova sencer (ADR-083).
        problems.push(`Fitxer ${f.key}: no és un fitxer WebVTT vàlid (UTF-8)`);
      }
      if ((await this.hashFile(path)) !== f.sha256) {
        problems.push(`Fitxer ${f.key}: l'empremta (sha256) no coincideix`);
      }
    }
  }

  /** Què s'ha de crear o actualitzar a la destinació (el que fa `--dry-run`). */
  private async plan(m: ContentManifest) {
    const zoneRows = await this.prisma.bodyZone.findMany({
      where: { slug: { in: m.zones.map((z) => z.slug) } },
    });
    const zonesBySlug = new Map(zoneRows.map((z) => [z.slug, z]));
    const zones = { counts: changes(), write: [] as ContentManifest['zones'] };
    for (const z of m.zones) {
      const current = zonesBySlug.get(z.slug);
      const equal =
        current &&
        same(i18n(current.name), z.name) &&
        same(current.svgRegionIds, z.svgRegionIds) &&
        current.view === z.view &&
        current.cocreationGroup === z.cocreationGroup &&
        current.order === z.order;
      this.count(zones, current, equal, z);
    }

    const exerciseRows = await this.prisma.exercise.findMany({
      where: { id: { in: m.exercises.map((e) => e.id) } },
      include: EXERCISE_MEDIA_INCLUDE,
    });
    const exercisesById = new Map(exerciseRows.map((e) => [e.id, e]));
    const exercises = { counts: changes(), write: [] as ManifestExercise[] };
    for (const e of m.exercises) {
      const current = exercisesById.get(e.id);
      const equal =
        current &&
        current.status === 'PUBLISHED' &&
        same(
          [i18n(current.title), i18n(current.description), i18n(current.precautions)],
          [e.title, e.description, e.precautions],
        ) &&
        same(current.defaultLoad, e.defaultLoad) &&
        same(current.tags, e.tags) &&
        (current.videoAsset?.key ?? null) === e.video &&
        (current.thumbnailAsset?.key ?? null) === e.thumbnail &&
        current.videoUrl === e.videoUrl &&
        current.videoLicense === e.videoLicense &&
        same(subtitleFiles(current.subtitles), [...e.subtitles].sort(byLocale));
      this.count(exercises, current, equal, e);
    }

    const treatmentRows = await this.prisma.treatment.findMany({
      where: { id: { in: m.treatments.map((t) => t.id) } },
      include: { zone: true, exercises: { orderBy: { order: 'asc' } } },
    });
    const treatmentsById = new Map(treatmentRows.map((t) => [t.id, t]));
    const treatments = { counts: changes(), write: [] as ManifestTreatment[] };
    for (const t of m.treatments) {
      const current = treatmentsById.get(t.id);
      const equal =
        current &&
        current.status === 'PUBLISHED' &&
        current.zone.slug === t.zone &&
        same(
          [i18n(current.pathology), i18n(current.name), i18n(current.description)],
          [t.pathology, t.name, t.description],
        ) &&
        current.phase === t.phase &&
        current.order === t.order &&
        current.sources === t.sources &&
        same(current.tags, t.tags) &&
        same(
          current.exercises.map((link) => link.exerciseId),
          t.exercises,
        ) &&
        // Si la zona o un exercici canvien, el tractament es torna a desar (cerca, estat).
        !zones.write.some((z) => z.slug === t.zone);
      this.count(treatments, current, equal, t);
    }

    const assets = await this.prisma.mediaAsset.findMany({
      where: { key: { in: m.media.map((f) => f.key) } },
    });
    const assetsByKey = new Map(assets.map((a) => [a.key, a]));
    const uploads = [];
    for (const f of m.media) {
      const current = assetsByKey.get(f.key);
      const stored = current?.status === 'READY' ? await this.storage.size(f.key) : null;
      if (stored !== f.sizeBytes) uploads.push(f);
    }

    // Textos legals i qüestionari: només si a la destinació no n'hi ha cap (ADR-079).
    const legalTypes = [...new Set(m.legal.map((d) => d.type))];
    const present = await this.prisma.legalDocument.findMany({
      where: { type: { in: legalTypes } },
      select: { type: true },
      distinct: ['type'],
    });
    const presentTypes = new Set(present.map((d) => d.type));
    const legal = {
      published: legalTypes.filter((type) => !presentTypes.has(type)),
      skipped: legalTypes.filter((type) => presentTypes.has(type)),
    };
    const hasQuestionnaire =
      (await this.prisma.questionnaire.count({ where: { kind: 'FINAL' } })) > 0;
    const questionnaire: ImportReport['questionnaire'] = !m.questionnaire
      ? 'absent'
      : hasQuestionnaire
        ? 'skipped'
        : 'published';

    // Les compartides s'emparellen pel títol en català (ADR-084): no hi ha `in` sobre un camp `Json`,
    // però en són poques.
    const replies = (await this.prisma.quickReply.findMany({ where: { ownerId: null } })).map(
      quickReplyView,
    );
    const repliesByTitle = new Map(replies.map((r) => [r.title.ca, r]));
    const quickReplies = {
      counts: changes(),
      write: [] as { title: I18nText; body: I18nText; id?: string }[],
    };
    for (const r of m.quickReplies) {
      const title = cleanI18nText(r.title)!;
      const body = cleanI18nText(r.body)!;
      const current = repliesByTitle.get(title.ca);
      const equal = current && same(current.title, title) && same(current.body, body);
      this.count(quickReplies, current, equal, { title, body, id: current?.id });
    }

    return {
      zones,
      exercises,
      treatments,
      uploads,
      legal,
      questionnaire,
      quickReplies,
      previous: { exercises: exercisesById, treatments: treatmentsById },
    };
  }

  private count<T>(
    target: { counts: Changes; write: T[] },
    current: unknown,
    equal: boolean | undefined | null | 0 | '',
    item: T,
  ): void {
    if (!current) {
      target.counts.created += 1;
      target.write.push(item);
    } else if (equal) {
      target.counts.unchanged += 1;
    } else {
      target.counts.updated += 1;
      target.write.push(item);
    }
  }

  private async write(
    m: ContentManifest,
    plan: Awaited<ReturnType<ContentTransferService['plan']>>,
    people: { author: { id: string; role: Role }; validator: { id: string } },
  ): Promise<void> {
    const now = this.clock.now();
    const comment = `Importat del paquet ${m.exportedAt}; validat amb el dosier signat`;
    const { author, validator } = people;

    await this.prisma.$transaction(
      async (tx) => {
        // Fitxers: una fila READY per clau (ja són a l'emmagatzematge).
        const assetIds = new Map<string, string>();
        for (const f of m.media) {
          const row = await tx.mediaAsset.upsert({
            where: { key: f.key },
            update: { kind: f.kind, mimeType: f.mimeType, sizeBytes: f.sizeBytes, status: 'READY' },
            create: {
              key: f.key,
              kind: f.kind,
              mimeType: f.mimeType,
              sizeBytes: f.sizeBytes,
              status: 'READY',
              scope: 'CATALOG',
              uploadedById: author.id,
            },
          });
          assetIds.set(f.key, row.id);
        }

        const zoneIds = new Map<string, string>();
        for (const z of plan.zones.write) {
          const data = {
            name: json(z.name),
            svgRegionIds: z.svgRegionIds,
            view: z.view,
            cocreationGroup: z.cocreationGroup,
            order: z.order,
            searchText: buildSearchText(z.name, z.slug),
          };
          await tx.bodyZone.upsert({
            where: { slug: z.slug },
            update: data,
            create: { slug: z.slug, ...data },
          });
        }
        const zones = await tx.bodyZone.findMany({
          where: { slug: { in: m.zones.map((z) => z.slug) } },
        });
        for (const z of zones) zoneIds.set(z.slug, z.id);
        // Si una zona canvia de nom, la cerca dels seus altres tractaments també (com al CMS).
        for (const z of zones.filter((x) => plan.zones.write.some((w) => w.slug === x.slug))) {
          const others = await tx.treatment.findMany({
            where: { zoneId: z.id, id: { notIn: m.treatments.map((t) => t.id) } },
          });
          for (const t of others) {
            await tx.treatment.update({
              where: { id: t.id },
              data: {
                searchText: buildSearchText(
                  t.name as I18nText,
                  t.pathology as I18nText,
                  t.tags,
                  z.name as I18nText,
                ),
              },
            });
          }
        }

        const publication = (previousPublishedAt: Date | null | undefined) => ({
          status: 'PUBLISHED' as const,
          authorId: author.id,
          validatedById: validator.id,
          validatedAt: now,
          publishedAt: previousPublishedAt ?? now,
        });

        for (const e of plan.exercises.write) {
          const previous = plan.previous.exercises.get(e.id);
          const data = {
            title: json(e.title),
            description: json(e.description),
            precautions: json(e.precautions),
            defaultLoad: json(e.defaultLoad),
            tags: e.tags,
            videoAssetId: e.video ? assetIds.get(e.video)! : null,
            thumbnailAssetId: e.thumbnail ? assetIds.get(e.thumbnail)! : null,
            videoUrl: e.videoUrl,
            videoLicense: e.videoLicense,
            searchText: buildSearchText(e.title, e.tags),
            ...publication(previous?.publishedAt),
          };
          const subtitles = e.subtitles.map(({ locale, file }) => ({
            locale,
            assetId: assetIds.get(file)!,
          }));
          await tx.exercise.upsert({
            where: { id: e.id },
            // Els subtítols del paquet substitueixen els que hi hagués.
            update: { ...data, subtitles: { deleteMany: {}, create: subtitles } },
            create: { id: e.id, ...data, subtitles: { create: subtitles } },
          });
          await tx.editorialEvent.create({
            data: {
              entity: 'EXERCISE',
              entityId: e.id,
              fromStatus: previous?.status ?? 'DRAFT',
              toStatus: 'PUBLISHED',
              actorId: author.id,
              comment,
            },
          });
        }

        for (const t of plan.treatments.write) {
          const previous = plan.previous.treatments.get(t.id);
          const zone = zones.find((z) => z.slug === t.zone)!;
          const data = {
            zoneId: zoneIds.get(t.zone)!,
            pathology: json(t.pathology),
            name: json(t.name),
            description: json(t.description),
            phase: t.phase,
            order: t.order,
            sources: t.sources,
            tags: t.tags,
            searchText: buildSearchText(t.name, t.pathology, t.tags, zone.name as I18nText),
            ...publication(previous?.publishedAt),
          };
          await tx.treatment.upsert({
            where: { id: t.id },
            update: data,
            create: { id: t.id, ...data },
          });
          await tx.treatmentExercise.deleteMany({ where: { treatmentId: t.id } });
          await tx.treatmentExercise.createMany({
            data: t.exercises.map((exerciseId, order) => ({
              treatmentId: t.id,
              exerciseId,
              order,
            })),
          });
          await tx.editorialEvent.create({
            data: {
              entity: 'TREATMENT',
              entityId: t.id,
              fromStatus: previous?.status ?? 'DRAFT',
              toStatus: 'PUBLISHED',
              actorId: author.id,
              comment,
            },
          });
        }

        for (const doc of m.legal.filter((d) => plan.legal.published.includes(d.type))) {
          await tx.legalDocument.create({
            data: { ...doc, publishedAt: now, createdById: author.id },
          });
        }
        if (plan.questionnaire === 'published' && m.questionnaire) {
          await tx.questionnaire.create({
            data: {
              kind: 'FINAL',
              version: m.questionnaire.version,
              title: json(m.questionnaire.title),
              questions: json(m.questionnaire.questions),
              active: true,
            },
          });
        }
        for (const r of plan.quickReplies.write) {
          if (r.id) {
            await tx.quickReply.update({
              where: { id: r.id },
              data: { title: json(r.title), body: json(r.body) },
            });
          } else {
            await tx.quickReply.create({
              data: { title: json(r.title), body: json(r.body), ownerId: null },
            });
          }
        }

        await this.audit.record(
          {
            actorId: author.id,
            actorRole: author.role,
            action: 'content.import',
            entity: 'content',
            metadata: {
              exportedAt: m.exportedAt,
              validatorId: validator.id,
              zones: json(plan.zones.counts),
              exercises: json(plan.exercises.counts),
              treatments: json(plan.treatments.counts),
              media: plan.uploads.length,
              legal: plan.legal.published,
              questionnaire: plan.questionnaire,
              quickReplies: json(plan.quickReplies.counts),
            },
          },
          tx,
        );
      },
      { timeout: 120_000 },
    );
  }

  // ---------------------------------------------------------------------------
  // Fitxers
  // ---------------------------------------------------------------------------

  private async assertEmptyDir(dir: string): Promise<void> {
    try {
      const entries = await readdir(dir);
      if (entries.length > 0) throw new ContentPackageError([`${dir} no és buit`]);
    } catch (error) {
      if (error instanceof ContentPackageError) throw error;
      await mkdir(dir, { recursive: true });
    }
  }

  private async copyWithHash(
    source: NodeJS.ReadableStream,
    target: string,
  ): Promise<{ sha256: string; size: number }> {
    const hash = createHash('sha256');
    let size = 0;
    const tap = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        size += chunk.length;
        callback(null, chunk);
      },
    });
    await pipeline(source, tap, createWriteStream(target));
    return { sha256: hash.digest('hex'), size };
  }

  private async hashFile(path: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return hash.digest('hex');
  }

  private async readStart(path: string): Promise<Buffer> {
    const file = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(SNIFF_BYTES);
      const { bytesRead } = await file.read(buffer, 0, SNIFF_BYTES, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }
}
