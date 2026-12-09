import { Injectable } from '@nestjs/common';
import {
  type CatalogExercise,
  type CatalogSearchResponse,
  type CatalogSubtitle,
  type CatalogTreatmentDetail,
  type CatalogTreatmentGroup,
  type CatalogTreatmentSummary,
  type CatalogZone,
  type ExerciseLoad,
  type Locale,
  normalizeForSearch,
  SEARCH_MIN_LENGTH,
  SUPPORTED_LOCALES,
  type ZoneTreatmentsResponse,
} from '@e-rehab/shared';
import { resolveText } from '../common/locale';
import { catalogNotFound as notFound } from './catalog-errors';
import type {
  BodyZone,
  Exercise,
  ExerciseSubtitle,
  MediaAsset,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

const PUBLISHED = 'PUBLISHED' as const;
const SEARCH_LIMIT = 20;

/** Només els tractaments publicats amb algun exercici publicat són visibles. */
const visibleTreatment: Prisma.TreatmentWhereInput = {
  status: PUBLISHED,
  exercises: { some: { exercise: { status: PUBLISHED } } },
};

type ZoneWithCount = BodyZone & { _count: { treatments: number } };
export type ExerciseWithMedia = Exercise & {
  videoAsset: MediaAsset | null;
  thumbnailAsset: MediaAsset | null;
  subtitles: (ExerciseSubtitle & { asset: MediaAsset })[];
};

/** Els fitxers que fa servir `exerciseView`: vídeo, miniatura i subtítols (ADR-083). */
export const EXERCISE_MEDIA_INCLUDE = {
  videoAsset: true,
  thumbnailAsset: true,
  subtitles: { include: { asset: true } },
} as const satisfies Prisma.ExerciseInclude;

/**
 * Catàleg públic (RF-04 a RF-07). Només retorna contingut PUBLISHED (criteri d'acceptació de la
 * Fase 2): zones amb algun tractament visible, tractaments publicats i, dins seu, exercicis publicats.
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  private zoneView(zone: ZoneWithCount, locale: Locale): CatalogZone {
    return {
      id: zone.id,
      slug: zone.slug,
      name: resolveText(zone.name, locale),
      view: zone.view,
      svgRegionIds: zone.svgRegionIds,
      cocreationGroup: zone.cocreationGroup,
      order: zone.order,
      treatmentCount: zone._count.treatments,
    };
  }

  private readonly zoneInclude = {
    _count: { select: { treatments: { where: visibleTreatment } } },
  } as const;

  async zones(locale: Locale): Promise<CatalogZone[]> {
    const zones = await this.prisma.bodyZone.findMany({
      where: { treatments: { some: visibleTreatment } },
      include: this.zoneInclude,
      orderBy: { order: 'asc' },
    });
    return zones.map((zone) => this.zoneView(zone, locale));
  }

  /** Tractaments d'una zona agrupats per patologia i ordenats per fase (RF-06). */
  async zoneTreatments(slug: string, locale: Locale): Promise<ZoneTreatmentsResponse> {
    const zone = await this.prisma.bodyZone.findFirst({
      where: { slug, treatments: { some: visibleTreatment } },
      include: this.zoneInclude,
    });
    if (!zone) throw notFound('zone');

    const treatments = await this.prisma.treatment.findMany({
      where: { ...visibleTreatment, zoneId: zone.id },
      include: {
        _count: { select: { exercises: { where: { exercise: { status: PUBLISHED } } } } },
      },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    const groups = new Map<string, CatalogTreatmentSummary[]>();
    for (const treatment of treatments) {
      const summary: CatalogTreatmentSummary = {
        id: treatment.id,
        name: resolveText(treatment.name, locale),
        pathology: resolveText(treatment.pathology, locale),
        phase: treatment.phase,
        exerciseCount: treatment._count.exercises,
      };
      groups.set(summary.pathology, [...(groups.get(summary.pathology) ?? []), summary]);
    }
    const ordered: CatalogTreatmentGroup[] = [...groups].map(([pathology, items]) => ({
      pathology,
      treatments: items.sort((a, b) => (a.phase ?? 0) - (b.phase ?? 0)),
    }));
    return { zone: this.zoneView(zone, locale), groups: ordered };
  }

  /** Tractament publicat amb els seus exercicis publicats, en ordre (RF-07). */
  async treatment(id: string, locale: Locale): Promise<CatalogTreatmentDetail> {
    const treatment = await this.prisma.treatment
      .findFirst({
        where: { ...visibleTreatment, id },
        include: {
          zone: true,
          exercises: {
            where: { exercise: { status: PUBLISHED } },
            include: { exercise: { include: EXERCISE_MEDIA_INCLUDE } },
            orderBy: { order: 'asc' },
          },
        },
      })
      .catch(() => null); // id que no és un UUID
    if (!treatment) throw notFound('treatment');

    return {
      id: treatment.id,
      name: resolveText(treatment.name, locale),
      pathology: resolveText(treatment.pathology, locale),
      phase: treatment.phase,
      description: resolveText(treatment.description, locale),
      sources: treatment.sources,
      zone: { slug: treatment.zone.slug, name: resolveText(treatment.zone.name, locale) },
      exercises: await Promise.all(
        treatment.exercises.map(({ exercise }) => this.exerciseView(exercise, locale)),
      ),
    };
  }

  /** Exercici publicat (targetes d'exercici del xat, ADR-040). */
  async exercise(id: string, locale: Locale): Promise<CatalogExercise> {
    const exercise = await this.prisma.exercise
      .findFirst({
        where: { id, status: PUBLISHED },
        include: EXERCISE_MEDIA_INCLUDE,
      })
      .catch(() => null); // id que no és un UUID
    if (!exercise) throw notFound('exercise');
    return this.exerciseView(exercise, locale);
  }

  /** Vista pública d'un exercici (la reutilitza la sessió del pla amb la càrrega ajustada). */
  async exerciseView(exercise: ExerciseWithMedia, locale: Locale): Promise<CatalogExercise> {
    const video = exercise.videoAsset?.status === 'READY' ? exercise.videoAsset : null;
    const thumbnail = exercise.thumbnailAsset?.status === 'READY' ? exercise.thumbnailAsset : null;
    const thumbnailUrl = thumbnail ? await this.storage.readUrl(thumbnail.key) : null;
    return {
      id: exercise.id,
      title: resolveText(exercise.title, locale),
      description: resolveText(exercise.description, locale),
      precautions: resolveText(exercise.precautions, locale),
      load: exercise.defaultLoad as ExerciseLoad,
      video: video
        ? {
            url: await this.storage.readUrl(video.key),
            mimeType: video.mimeType,
            assetId: video.id,
            sizeBytes: video.sizeBytes,
          }
        : exercise.videoUrl
          ? { url: exercise.videoUrl, mimeType: 'video/mp4' }
          : null,
      videoLicense: exercise.videoUrl ? exercise.videoLicense : null,
      thumbnailUrl: thumbnailUrl,
      thumbnail: thumbnail
        ? {
            url: thumbnailUrl as string,
            mimeType: thumbnail.mimeType,
            assetId: thumbnail.id,
            sizeBytes: thumbnail.sizeBytes,
          }
        : null,
      subtitles: await this.subtitleViews(exercise.subtitles),
      tags: exercise.tags,
    };
  }

  /** Subtítols a punt, en l'ordre dels idiomes de l'app, amb URL signada. */
  private async subtitleViews(rows: ExerciseWithMedia['subtitles']): Promise<CatalogSubtitle[]> {
    const ready = rows
      .filter((row) => row.asset.status === 'READY')
      .sort((a, b) => SUPPORTED_LOCALES.indexOf(a.locale) - SUPPORTED_LOCALES.indexOf(b.locale));
    return Promise.all(
      ready.map(async ({ locale, asset }) => ({
        locale,
        url: await this.storage.readUrl(asset.key),
        mimeType: asset.mimeType,
        assetId: asset.id,
        sizeBytes: asset.sizeBytes,
      })),
    );
  }

  /** Cerca tolerant a accents en zones, tractaments i exercicis publicats (RF-04). */
  async search(query: string, locale: Locale): Promise<CatalogSearchResponse> {
    const term = normalizeForSearch(query);
    if (term.length < SEARCH_MIN_LENGTH) {
      return { query, zones: [], treatments: [], exercises: [] };
    }
    const contains = { contains: term };

    const [zones, treatments, exercises] = await Promise.all([
      this.prisma.bodyZone.findMany({
        where: { searchText: contains, treatments: { some: visibleTreatment } },
        include: this.zoneInclude,
        orderBy: { order: 'asc' },
        take: SEARCH_LIMIT,
      }),
      this.prisma.treatment.findMany({
        where: { ...visibleTreatment, searchText: contains },
        include: {
          zone: true,
          _count: { select: { exercises: { where: { exercise: { status: PUBLISHED } } } } },
        },
        orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
        take: SEARCH_LIMIT,
      }),
      this.prisma.exercise.findMany({
        where: {
          status: PUBLISHED,
          searchText: contains,
          treatments: { some: { treatment: visibleTreatment } },
        },
        include: {
          treatments: { where: { treatment: visibleTreatment }, include: { treatment: true } },
        },
        take: SEARCH_LIMIT,
      }),
    ]);

    return {
      query,
      zones: zones.map((zone) => this.zoneView(zone, locale)),
      treatments: treatments.map((t) => ({
        id: t.id,
        name: resolveText(t.name, locale),
        pathology: resolveText(t.pathology, locale),
        phase: t.phase,
        exerciseCount: t._count.exercises,
        zone: { slug: t.zone.slug, name: resolveText(t.zone.name, locale) },
      })),
      exercises: exercises.map((e) => ({
        id: e.id,
        title: resolveText(e.title, locale),
        treatments: e.treatments.map(({ treatment }) => ({
          id: treatment.id,
          name: resolveText(treatment.name, locale),
        })),
      })),
    };
  }
}
