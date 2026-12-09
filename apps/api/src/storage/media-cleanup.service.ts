import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { APP_TIMEZONE, type Sponsor } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { Env } from '../config/env';
import type { MediaScope, Prisma } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { JobRunner } from '../jobs/job-runner.service';
import { localDateOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { SPONSORS_KEY } from '../public-config/public-config.module';
import { StorageService } from './storage.service';

const DAY_MS = 24 * 3_600_000;

/**
 * Una subida es pot confirmar durant 30 minuts (`UPLOAD_WINDOW_MS`): passat un dia, ja no s'acabarà.
 * També val per a les files `REJECTED`, que ja no tenen fitxer.
 */
export const PENDING_UPLOAD_TTL_MS = DAY_MS;

/**
 * Fitxers del pacient (xat, valoració i foto de perfil): marge per a la cua sense connexió, que pot
 * enviar l'enllaç d'un adjunt dies després si el mòbil no té xarxa (ADR-087).
 */
export const UNLINKED_PATIENT_FILE_DAYS = 7;

/** Contingut (catàleg i logotips): un editor pot tenir el fitxer en un formulari sense desar. */
export const UNLINKED_CONTENT_DAYS = 30;

/** Fitxers com a màxim per execució: la resta, la nit següent. */
export const MEDIA_CLEANUP_MAX = 1000;

const BATCH = 200;

const UNLINKED_SCOPES = ['CHAT', 'FEEDBACK', 'PROFILE', 'CATALOG', 'BRANDING'] as const;
const PATIENT_SCOPES: ReadonlySet<MediaScope> = new Set(['CHAT', 'FEEDBACK', 'PROFILE']);

export interface MediaCleanupResult {
  /** Subides que no es van confirmar. */
  pending: number;
  /** Files de fitxers rebutjats en confirmar-los. */
  rejected: number;
  /** Fitxers acabats que no fa servir res, per àmbit. */
  unlinked: Record<MediaScope, number>;
  /** Mida dels fitxers acabats que s'han esborrat. */
  bytes: number;
  /** Objectes que no s'han pogut esborrar de l'emmagatzematge (la fila sí). */
  objectErrors: number;
}

interface Candidate {
  id: string;
  key: string;
  sizeBytes: number;
  status: string;
}

/**
 * Neteja dels fitxers que no fa servir res (ADR-090): subides sense confirmar, fitxers rebutjats i
 * fitxers acabats que no s'han enllaçat mai o que s'han deixat d'enllaçar (p. ex., un vídeo substituït
 * o la foto que el pacient no va arribar a enviar). Un fitxer enllaçat no es toca mai.
 *
 * Si s'afegeix un àmbit o un enllaç nou a `MediaAsset`, s'ha d'afegir a `unlinked`.
 */
@Injectable()
export class MediaCleanupService {
  private readonly logger = new Logger(MediaCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly runner: JobRunner,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // Cada hora de 00:30 a 05:30; la clau és el dia (com `plans-nightly`, ADR-085).
  @Cron('30 0-5 * * *', { name: 'media-cleanup', timeZone: APP_TIMEZONE })
  async scheduled(): Promise<void> {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const now = this.clock.now();
    await this.runner
      .runOnce('media-cleanup', localDateOf(now), () => this.purge(now))
      .catch((error: unknown) => this.logger.error('Neteja dels fitxers fallida', error as Error));
  }

  /** `max`: fitxers com a màxim en aquesta execució (els tests el redueixen). */
  async purge(now: Date, max = MEDIA_CLEANUP_MAX): Promise<MediaCleanupResult> {
    const result: MediaCleanupResult = {
      pending: 0,
      rejected: 0,
      unlinked: { CHAT: 0, FEEDBACK: 0, PROFILE: 0, CATALOG: 0, BRANDING: 0 },
      bytes: 0,
      objectErrors: 0,
    };
    const before = (ms: number) => new Date(now.getTime() - ms);
    let budget = max;

    const expired = { createdAt: { lt: before(PENDING_UPLOAD_TTL_MS) } };
    result.pending = await this.sweep({ status: 'PENDING', ...expired }, budget, result);
    budget -= result.pending;
    result.rejected = await this.sweep({ status: 'REJECTED', ...expired }, budget, result);
    budget -= result.rejected;

    const logos = await this.sponsorLogoIds();
    for (const scope of UNLINKED_SCOPES) {
      const days = PATIENT_SCOPES.has(scope) ? UNLINKED_PATIENT_FILE_DAYS : UNLINKED_CONTENT_DAYS;
      const where: Prisma.MediaAssetWhereInput = {
        scope,
        status: 'READY',
        createdAt: { lt: before(days * DAY_MS) },
        ...unlinked(scope, logos),
      };
      const inUse = scope === 'PROFILE' ? (keys: string[]) => this.profilePhotos(keys) : undefined;
      result.unlinked[scope] = await this.sweep(where, budget, result, inUse);
      budget -= result.unlinked[scope];
    }

    const total = max - budget;
    if (total > 0) {
      // Només els totals: ni claus ni dades dels pacients.
      await this.audit.record({
        action: 'media.purged',
        entity: 'MediaAsset',
        metadata: { ...result, total },
      });
    }
    return result;
  }

  /**
   * Esborra fins a `budget` fitxers que compleixen `where`, per lots (per id, que és ordenat en el temps).
   * `inUse` diu quines claus del lot fa servir algú per una via que el filtre no pot expressar.
   */
  private async sweep(
    where: Prisma.MediaAssetWhereInput,
    budget: number,
    result: MediaCleanupResult,
    inUse?: (keys: string[]) => Promise<ReadonlySet<string>>,
  ): Promise<number> {
    let deleted = 0;
    let after: string | undefined;
    while (deleted < budget) {
      const batch: Candidate[] = await this.prisma.mediaAsset.findMany({
        where: after ? { AND: [where, { id: { gt: after } }] } : where,
        select: { id: true, key: true, sizeBytes: true, status: true },
        orderBy: { id: 'asc' },
        take: BATCH,
      });
      if (batch.length === 0) break;
      after = batch.at(-1)!.id;
      const used = inUse ? await inUse(batch.map((a) => a.key)) : new Set<string>();
      for (const asset of batch) {
        if (deleted >= budget) break;
        if (used.has(asset.key)) continue;
        if (await this.remove(asset, where, result)) deleted++;
      }
    }
    return deleted;
  }

  /**
   * Primer la fila, amb la mateixa condició: si mentrestant algú l'ha enllaçat, no s'esborra res.
   * Després, l'objecte; si falla, la fila ja no hi és i queda al registre de l'API.
   */
  private async remove(
    asset: Candidate,
    where: Prisma.MediaAssetWhereInput,
    result: MediaCleanupResult,
  ): Promise<boolean> {
    const { count } = await this.prisma.mediaAsset.deleteMany({
      where: { AND: [where, { id: asset.id }] },
    });
    if (count === 0) return false;
    if (asset.status === 'READY') result.bytes += asset.sizeBytes;
    try {
      await this.storage.backend.delete(asset.key);
    } catch (error) {
      result.objectErrors++;
      this.logger.warn(`No s'ha pogut esborrar ${asset.key}: ${(error as Error).message}`);
    }
    return true;
  }

  /** La foto de perfil s'enllaça per la clau (`PatientProfile.photoKey`), no per l'id. */
  private async profilePhotos(keys: string[]): Promise<ReadonlySet<string>> {
    const profiles = await this.prisma.patientProfile.findMany({
      where: { photoKey: { in: keys } },
      select: { photoKey: true },
    });
    return new Set(profiles.map((p) => p.photoKey!));
  }

  /** Els logotips dels patrocinadors desats (`AppSetting`, ADR-062). */
  private async sponsorLogoIds(): Promise<string[]> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: SPONSORS_KEY } });
    const sponsors = Array.isArray(row?.value) ? (row.value as unknown as Sponsor[]) : [];
    return sponsors.map((s) => s.logoAssetId);
  }
}

/** La condició de «no el fa servir res» de cada àmbit. */
function unlinked(
  scope: (typeof UNLINKED_SCOPES)[number],
  logos: readonly string[],
): Prisma.MediaAssetWhereInput {
  switch (scope) {
    case 'CHAT':
      return { chatMessages: { none: {} } };
    case 'FEEDBACK':
      return { feedbackId: null };
    case 'PROFILE':
      // Es comprova per lots amb `profilePhotos`.
      return {};
    case 'CATALOG':
      return {
        exerciseVideos: { none: {} },
        exerciseThumbs: { none: {} },
        exerciseSubs: { none: {} },
      };
    case 'BRANDING':
      return { id: { notIn: [...logos] } };
  }
}
