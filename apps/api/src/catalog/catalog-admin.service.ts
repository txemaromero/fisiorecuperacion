import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type BoCatalogExercise,
  type BoCatalogTreatment,
  type BoCatalogZone,
  type ContentStatus,
  type EditorialEventView,
  type ExerciseLoad,
  type I18nText,
  type Locale,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { catalogNotFound as notFound } from './catalog-errors';
import {
  type BodyZone,
  type CatalogEntity,
  type Exercise,
  Prisma,
  type Treatment,
  type User,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../storage/media.service';
import { StorageService } from '../storage/storage.service';
import type {
  CatalogListQueryDto,
  CreateExerciseDto,
  CreateTreatmentDto,
  CreateZoneDto,
  TransitionDto,
  UpdateExerciseDto,
  UpdateTreatmentDto,
  UpdateZoneDto,
} from './dto/catalog.dto';
import { assertTransition } from './editorial-policy';
import { buildSearchText } from './search-text';

type Person = Pick<User, 'id' | 'fullName'>;
const person = { select: { id: true, fullName: true } } as const;
const treatmentInclude = {
  author: person,
  validatedBy: person,
  zone: true,
  exercises: { orderBy: { order: 'asc' as const }, select: { exerciseId: true } },
} as const;
const mediaRef = { select: { key: true, status: true, mimeType: true } } as const;
const exerciseInclude = {
  author: person,
  validatedBy: person,
  videoAsset: mediaRef,
  thumbnailAsset: mediaRef,
  subtitles: { select: { locale: true, assetId: true, asset: mediaRef } },
} as const;

const byLocale = (a: { locale: Locale }, b: { locale: Locale }): number =>
  SUPPORTED_LOCALES.indexOf(a.locale) - SUPPORTED_LOCALES.indexOf(b.locale);

const notEditable = (): ApiException =>
  new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONTENT_NOT_EDITABLE, {
    ca: "Només es pot editar el contingut en esborrany (DRAFT). Retorna'l a esborrany primer.",
    es: 'Solo se puede editar el contenido en borrador (DRAFT). Devuélvelo primero a borrador.',
    en: 'Only draft content (DRAFT) can be edited. Return it to draft first.',
  });

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

function zoneView(zone: BodyZone): BoCatalogZone {
  return {
    id: zone.id,
    slug: zone.slug,
    name: zone.name as I18nText,
    svgRegionIds: zone.svgRegionIds,
    view: zone.view,
    cocreationGroup: zone.cocreationGroup,
    order: zone.order,
  };
}

function editorial(item: {
  status: ContentStatus;
  author: Person;
  validatedBy: Person | null;
  validatedAt: Date | null;
  publishedAt: Date | null;
  updatedAt: Date;
}) {
  return {
    status: item.status,
    author: item.author,
    validatedBy: item.validatedBy,
    validatedAt: iso(item.validatedAt),
    publishedAt: iso(item.publishedAt),
    updatedAt: item.updatedAt.toISOString(),
  };
}

type TreatmentRow = Treatment & {
  author: Person;
  validatedBy: Person | null;
  zone: BodyZone;
  exercises: { exerciseId: string }[];
};

function treatmentView(t: TreatmentRow): BoCatalogTreatment {
  return {
    id: t.id,
    zoneId: t.zoneId,
    pathology: t.pathology as I18nText,
    name: t.name as I18nText,
    description: t.description as I18nText,
    phase: t.phase,
    order: t.order,
    sources: t.sources,
    tags: t.tags,
    exerciseIds: t.exercises.map((e) => e.exerciseId),
    ...editorial(t),
  };
}

function exerciseView(
  e: Exercise & {
    author: Person;
    validatedBy: Person | null;
    subtitles: { locale: Locale; assetId: string }[];
  },
): BoCatalogExercise {
  return {
    id: e.id,
    title: e.title as I18nText,
    description: e.description as I18nText,
    precautions: e.precautions as I18nText,
    defaultLoad: e.defaultLoad as ExerciseLoad,
    videoAssetId: e.videoAssetId,
    videoUrl: e.videoUrl,
    videoLicense: e.videoLicense,
    thumbnailAssetId: e.thumbnailAssetId,
    subtitles: [...e.subtitles].sort(byLocale).map(({ locale, assetId }) => ({ locale, assetId })),
    tags: e.tags,
    ...editorial(e),
  };
}

/**
 * Gestió del catàleg (RF-BO-6; la interfície arriba a la Fase 8). Zones: estructura, sense flux.
 * Tractaments i exercicis: flux editorial (ADR-026); només s'editen en esborrany.
 */
@Injectable()
export class CatalogAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private async log(
    actor: AuthPrincipal,
    action: string,
    entity: string,
    entityId: string,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await this.audit.record(
      { actorId: actor.id, actorRole: actor.role, action, entity, entityId, ip: ctx.ip, metadata },
      tx,
    );
  }

  // ---------------------------------------------------------------------------
  // Zones
  // ---------------------------------------------------------------------------

  async listZones(): Promise<BoCatalogZone[]> {
    const zones = await this.prisma.bodyZone.findMany({ orderBy: { order: 'asc' } });
    return zones.map(zoneView);
  }

  async createZone(
    dto: CreateZoneDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogZone> {
    try {
      const zone = await this.prisma.bodyZone.create({
        data: { ...dto, name: asJson(dto.name), searchText: buildSearchText(dto.name, dto.slug) },
      });
      await this.log(actor, 'catalog.zone.create', 'BodyZone', zone.id, ctx);
      return zoneView(zone);
    } catch (error) {
      throw this.uniqueSlug(error);
    }
  }

  async updateZone(
    id: string,
    dto: UpdateZoneDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogZone> {
    const current = await this.prisma.bodyZone.findFirst({ where: { id } }).catch(() => null);
    if (!current) throw notFound('zone');
    const name = (dto.name ?? current.name) as I18nText;
    const slug = dto.slug ?? current.slug;
    try {
      const zone = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.bodyZone.update({
          where: { id },
          data: {
            ...dto,
            name: dto.name ? asJson(dto.name) : undefined,
            searchText: buildSearchText(name, slug),
          },
        });
        // El nom de la zona també forma part de la cerca dels seus tractaments.
        if (dto.name) await this.reindexZoneTreatments(id, tx);
        await this.log(actor, 'catalog.zone.update', 'BodyZone', id, ctx, undefined, tx);
        return updated;
      });
      return zoneView(zone);
    } catch (error) {
      throw this.uniqueSlug(error);
    }
  }

  async deleteZone(id: string, actor: AuthPrincipal, ctx: RequestContext): Promise<void> {
    const zone = await this.prisma.bodyZone
      .findFirst({ where: { id }, include: { _count: { select: { treatments: true } } } })
      .catch(() => null);
    if (!zone) throw notFound('zone');
    if (zone._count.treatments > 0) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'La zona té tractaments: no es pot esborrar',
        es: 'La zona tiene tratamientos: no se puede borrar',
        en: 'The area has treatments: it cannot be deleted',
      });
    }
    await this.prisma.bodyZone.delete({ where: { id } });
    await this.log(actor, 'catalog.zone.delete', 'BodyZone', id, ctx);
  }

  private uniqueSlug(error: unknown): unknown {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
      ? new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
          ca: 'Ja hi ha una zona amb aquest slug',
          es: 'Ya hay una zona con este slug',
          en: 'There is already an area with this slug',
        })
      : error;
  }

  // ---------------------------------------------------------------------------
  // Tractaments
  // ---------------------------------------------------------------------------

  private treatmentSearchText(
    t: { name: unknown; pathology: unknown; tags: string[] },
    zone: BodyZone,
  ): string {
    return buildSearchText(
      t.name as I18nText,
      t.pathology as I18nText,
      t.tags,
      zone.name as I18nText,
    );
  }

  private async reindexZoneTreatments(zoneId: string, tx: Prisma.TransactionClient): Promise<void> {
    const zone = await tx.bodyZone.findUniqueOrThrow({ where: { id: zoneId } });
    const treatments = await tx.treatment.findMany({ where: { zoneId } });
    for (const t of treatments) {
      await tx.treatment.update({
        where: { id: t.id },
        data: { searchText: this.treatmentSearchText(t, zone) },
      });
    }
  }

  async listTreatments(query: CatalogListQueryDto): Promise<BoCatalogTreatment[]> {
    const rows = await this.prisma.treatment.findMany({
      where: { status: query.status, zoneId: query.zoneId },
      include: treatmentInclude,
      orderBy: [{ zoneId: 'asc' }, { order: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(treatmentView);
  }

  private async findTreatment(id: string, tx: Prisma.TransactionClient = this.prisma) {
    const row = await tx.treatment
      .findFirst({ where: { id }, include: treatmentInclude })
      .catch(() => null);
    if (!row) throw notFound('treatment');
    return row;
  }

  async getTreatment(id: string): Promise<BoCatalogTreatment> {
    return treatmentView(await this.findTreatment(id));
  }

  async createTreatment(
    dto: CreateTreatmentDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    const zone = await this.prisma.bodyZone.findFirst({ where: { id: dto.zoneId } });
    if (!zone) throw notFound('zone');
    const tags = dto.tags ?? [];
    const created = await this.prisma.treatment.create({
      data: {
        zoneId: zone.id,
        pathology: asJson(dto.pathology),
        name: asJson(dto.name),
        description: asJson(dto.description),
        phase: dto.phase ?? null,
        order: dto.order ?? 0,
        sources: dto.sources ?? null,
        tags,
        searchText: this.treatmentSearchText({ ...dto, tags }, zone),
        authorId: actor.id,
      },
    });
    await this.log(actor, 'catalog.treatment.create', 'Treatment', created.id, ctx);
    return this.getTreatment(created.id);
  }

  async updateTreatment(
    id: string,
    dto: UpdateTreatmentDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    const current = await this.findTreatment(id);
    if (current.status !== 'DRAFT') throw notEditable();
    const zone = dto.zoneId
      ? await this.prisma.bodyZone.findFirst({ where: { id: dto.zoneId } })
      : current.zone;
    if (!zone) throw notFound('zone');
    const merged = {
      name: dto.name ?? current.name,
      pathology: dto.pathology ?? current.pathology,
      tags: dto.tags ?? current.tags,
    };
    await this.prisma.treatment.update({
      where: { id },
      data: {
        zoneId: zone.id,
        pathology: dto.pathology ? asJson(dto.pathology) : undefined,
        name: dto.name ? asJson(dto.name) : undefined,
        description: dto.description ? asJson(dto.description) : undefined,
        phase: dto.phase,
        order: dto.order,
        sources: dto.sources,
        tags: dto.tags,
        searchText: this.treatmentSearchText(merged, zone),
      },
    });
    await this.log(actor, 'catalog.treatment.update', 'Treatment', id, ctx);
    return this.getTreatment(id);
  }

  async setTreatmentExercises(
    id: string,
    exerciseIds: string[],
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    const current = await this.findTreatment(id);
    if (current.status !== 'DRAFT') throw notEditable();
    const found = await this.prisma.exercise.count({ where: { id: { in: exerciseIds } } });
    if (found !== exerciseIds.length) throw notFound('exercise');
    await this.prisma.$transaction(async (tx) => {
      await tx.treatmentExercise.deleteMany({ where: { treatmentId: id } });
      await tx.treatmentExercise.createMany({
        data: exerciseIds.map((exerciseId, order) => ({ treatmentId: id, exerciseId, order })),
      });
      await this.log(actor, 'catalog.treatment.exercises', 'Treatment', id, ctx, exerciseIds, tx);
    });
    return this.getTreatment(id);
  }

  async deleteTreatment(id: string, actor: AuthPrincipal, ctx: RequestContext): Promise<void> {
    const current = await this.findTreatment(id);
    if (current.status !== 'DRAFT' || current.publishedAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONTENT_NOT_EDITABLE, {
        ca: "Només s'esborren els esborranys que no s'han publicat mai (la resta s'arxiven)",
        es: 'Solo se borran los borradores que nunca se han publicado (el resto se archivan)',
        en: 'Only drafts that have never been published can be deleted (the rest are archived)',
      });
    }
    await this.prisma.treatment.delete({ where: { id } });
    await this.log(actor, 'catalog.treatment.delete', 'Treatment', id, ctx);
  }

  // ---------------------------------------------------------------------------
  // Exercicis
  // ---------------------------------------------------------------------------

  async listExercises(query: CatalogListQueryDto): Promise<BoCatalogExercise[]> {
    const rows = await this.prisma.exercise.findMany({
      where: { status: query.status },
      include: exerciseInclude,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(exerciseView);
  }

  private async findExercise(id: string) {
    const row = await this.prisma.exercise
      .findFirst({ where: { id }, include: exerciseInclude })
      .catch(() => null);
    if (!row) throw notFound('exercise');
    return row;
  }

  /** Detall amb les URLs signades dels fitxers pujats, per previsualitzar-los al CMS. */
  async getExercise(id: string): Promise<BoCatalogExercise> {
    const row = await this.findExercise(id);
    const ready = (asset: { key: string; status: string } | null) =>
      asset?.status === 'READY' ? asset : null;
    const video = ready(row.videoAsset);
    const thumbnail = ready(row.thumbnailAsset);
    return {
      ...exerciseView(row),
      preview: {
        videoUrl: video ? await this.storage.readUrl(video.key) : null,
        videoMimeType: video ? row.videoAsset!.mimeType : null,
        thumbnailUrl: thumbnail ? await this.storage.readUrl(thumbnail.key) : null,
        subtitles: await Promise.all(
          row.subtitles
            .filter((subtitle) => subtitle.asset.status === 'READY')
            .sort(byLocale)
            .map(async ({ locale, asset }) => ({
              locale,
              url: await this.storage.readUrl(asset.key),
            })),
        ),
      },
    };
  }

  private async assertMedia(dto: UpdateExerciseDto): Promise<void> {
    if (dto.videoAssetId) await this.media.assertReady(dto.videoAssetId, 'VIDEO');
    if (dto.thumbnailAssetId) await this.media.assertReady(dto.thumbnailAssetId, 'IMAGE');
    for (const subtitle of dto.subtitles ?? []) {
      await this.media.assertReady(subtitle.assetId, 'SUBTITLE');
    }
    if (dto.videoUrl && !dto.videoLicense) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: "Un vídeo extern necessita la llicència d'ús (videoLicense)",
        es: 'Un vídeo externo necesita la licencia de uso (videoLicense)',
        en: 'An external video needs a usage licence (videoLicense)',
      });
    }
  }

  async createExercise(
    dto: CreateExerciseDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogExercise> {
    await this.assertMedia(dto);
    const tags = dto.tags ?? [];
    const created = await this.prisma.exercise.create({
      data: {
        title: asJson(dto.title),
        description: asJson(dto.description),
        precautions: asJson(dto.precautions),
        defaultLoad: asJson(dto.defaultLoad),
        videoAssetId: dto.videoAssetId ?? null,
        videoUrl: dto.videoUrl ?? null,
        videoLicense: dto.videoLicense ?? null,
        thumbnailAssetId: dto.thumbnailAssetId ?? null,
        subtitles: dto.subtitles?.length
          ? { create: dto.subtitles.map(({ locale, assetId }) => ({ locale, assetId })) }
          : undefined,
        tags,
        searchText: buildSearchText(dto.title, tags),
        authorId: actor.id,
      },
    });
    await this.log(actor, 'catalog.exercise.create', 'Exercise', created.id, ctx);
    return this.getExercise(created.id);
  }

  async updateExercise(
    id: string,
    dto: UpdateExerciseDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogExercise> {
    const current = await this.findExercise(id);
    if (current.status !== 'DRAFT') throw notEditable();
    await this.assertMedia({
      ...dto,
      videoLicense: dto.videoLicense ?? current.videoLicense,
    });
    await this.prisma.exercise.update({
      where: { id },
      data: {
        title: dto.title ? asJson(dto.title) : undefined,
        description: dto.description ? asJson(dto.description) : undefined,
        precautions: dto.precautions ? asJson(dto.precautions) : undefined,
        defaultLoad: dto.defaultLoad ? asJson(dto.defaultLoad) : undefined,
        videoAssetId: dto.videoAssetId,
        videoUrl: dto.videoUrl,
        videoLicense: dto.videoLicense,
        thumbnailAssetId: dto.thumbnailAssetId,
        // La llista nova substitueix l'anterior (dins de la mateixa escriptura).
        subtitles: dto.subtitles
          ? {
              deleteMany: {},
              create: dto.subtitles.map(({ locale, assetId }) => ({ locale, assetId })),
            }
          : undefined,
        tags: dto.tags,
        searchText: buildSearchText(
          (dto.title ?? current.title) as I18nText,
          dto.tags ?? current.tags,
        ),
      },
    });
    await this.log(actor, 'catalog.exercise.update', 'Exercise', id, ctx);
    return this.getExercise(id);
  }

  async deleteExercise(id: string, actor: AuthPrincipal, ctx: RequestContext): Promise<void> {
    const current = await this.findExercise(id);
    if (current.status !== 'DRAFT' || current.publishedAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONTENT_NOT_EDITABLE, {
        ca: "Només s'esborren els esborranys que no s'han publicat mai (la resta s'arxiven)",
        es: 'Solo se borran los borradores que nunca se han publicado (el resto se archivan)',
        en: 'Only drafts that have never been published can be deleted (the rest are archived)',
      });
    }
    await this.prisma.exercise.delete({ where: { id } });
    await this.log(actor, 'catalog.exercise.delete', 'Exercise', id, ctx);
  }

  // ---------------------------------------------------------------------------
  // Flux editorial (ADR-026)
  // ---------------------------------------------------------------------------

  async transition(
    entity: CatalogEntity,
    id: string,
    dto: TransitionDto,
    actor: AuthPrincipal,
    ctx: RequestContext,
  ): Promise<BoCatalogTreatment | BoCatalogExercise> {
    await this.prisma.$transaction(async (tx) => {
      const item =
        entity === 'TREATMENT'
          ? await tx.treatment.findFirst({ where: { id } }).catch(() => null)
          : await tx.exercise.findFirst({ where: { id } }).catch(() => null);
      if (!item) throw notFound(entity === 'TREATMENT' ? 'treatment' : 'exercise');

      const from = item.status;
      assertTransition({
        from,
        to: dto.to,
        actor,
        authorId: item.authorId,
        validatedById: item.validatedById,
      });

      if (entity === 'TREATMENT' && dto.to === 'PUBLISHED') {
        const published = await tx.treatmentExercise.count({
          where: { treatmentId: id, exercise: { status: 'PUBLISHED' } },
        });
        if (published === 0) {
          throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONTENT_INCOMPLETE, {
            ca: 'Per publicar un tractament cal que tingui algun exercici publicat',
            es: 'Para publicar un tratamiento, tiene que tener algún ejercicio publicado',
            en: 'A treatment needs at least one published exercise before it can be published',
          });
        }
      }

      const now = new Date();
      const data = {
        status: dto.to,
        ...(dto.to === 'VALIDATED' && { validatedById: actor.id, validatedAt: now }),
        ...(dto.to === 'PUBLISHED' && { publishedAt: now }),
        // Tornar a esborrany invalida la validació: caldrà tornar-la a revisar.
        ...(dto.to === 'DRAFT' && { validatedById: null, validatedAt: null }),
      };
      // La condició sobre l'estat evita que dues transicions simultànies s'encavalquin.
      const { count } =
        entity === 'TREATMENT'
          ? await tx.treatment.updateMany({ where: { id, status: from }, data })
          : await tx.exercise.updateMany({ where: { id, status: from }, data });
      if (count === 0) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
          ca: "L'estat ha canviat mentrestant. Torna-ho a provar.",
          es: 'El estado ha cambiado mientras tanto. Vuelve a intentarlo.',
          en: 'The status has changed in the meantime. Please try again.',
        });
      }

      await tx.editorialEvent.create({
        data: {
          entity,
          entityId: id,
          fromStatus: from,
          toStatus: dto.to,
          actorId: actor.id,
          comment: dto.comment ?? null,
        },
      });
      await this.log(
        actor,
        'catalog.transition',
        entity === 'TREATMENT' ? 'Treatment' : 'Exercise',
        id,
        ctx,
        { from, to: dto.to },
        tx,
      );
    });
    return entity === 'TREATMENT' ? this.getTreatment(id) : this.getExercise(id);
  }

  async history(entity: CatalogEntity, id: string): Promise<EditorialEventView[]> {
    const events = await this.prisma.editorialEvent
      .findMany({
        where: { entity, entityId: id },
        include: { actor: person },
        orderBy: { at: 'asc' },
      })
      .catch(() => []);
    return events.map((event) => ({
      id: event.id,
      from: event.fromStatus,
      to: event.toStatus,
      actor: event.actor,
      comment: event.comment,
      at: event.at.toISOString(),
    }));
  }
}
