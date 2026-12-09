import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type AppLinks,
  type BoAppSettings,
  type BoAppSettingsInput,
  type Sponsor,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  APP_LINKS_KEY,
  AppLinksService,
  SPONSORS_KEY,
  SponsorsService,
} from '../public-config/public-config.module';
import { UPLOAD_LIMITS_KEY, UploadLimitsService } from '../storage/upload-limits.service';

/**
 * Ajustos de la app editables per l'administració (RF-BO-7, ADR-062): enllaços (xarxes, botigues,
 * suport), patrocinadors amb logotip (àmbit `BRANDING`) i límits dels fitxers.
 */
@Injectable()
export class AppSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly links: AppLinksService,
    private readonly limits: UploadLimitsService,
    private readonly sponsorsService: SponsorsService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<BoAppSettings> {
    const overrides = await this.limits.overrides();
    return {
      links: await this.links.get(),
      sponsors: await this.sponsorsService.views(await this.sponsorsService.list()),
      limits: await this.limits.current(),
      limitDefaults: this.limits.defaults,
      limitsFromEnv: overrides === null,
    };
  }

  async update(
    actor: AuthPrincipal,
    input: BoAppSettingsInput,
    ctx: RequestContext,
  ): Promise<BoAppSettings> {
    const writes: { key: string; value: unknown }[] = [];
    if (input.links) writes.push({ key: APP_LINKS_KEY, value: normalizeLinks(input.links) });
    if (input.sponsors) {
      await this.assertLogos(input.sponsors);
      writes.push({ key: SPONSORS_KEY, value: input.sponsors });
    }
    await this.prisma.$transaction(async (tx) => {
      for (const { key, value } of writes) {
        const json = value as Prisma.InputJsonValue;
        await tx.appSetting.upsert({
          where: { key },
          update: { value: json, updatedById: actor.id },
          create: { key, value: json, updatedById: actor.id },
        });
      }
      if (input.limits === null) {
        await tx.appSetting.deleteMany({ where: { key: UPLOAD_LIMITS_KEY } });
      } else if (input.limits) {
        const json = input.limits as unknown as Prisma.InputJsonValue;
        await tx.appSetting.upsert({
          where: { key: UPLOAD_LIMITS_KEY },
          update: { value: json, updatedById: actor.id },
          create: { key: UPLOAD_LIMITS_KEY, value: json, updatedById: actor.id },
        });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'settings.app.update',
          entity: 'AppSetting',
          ip: ctx.ip,
          metadata: {
            links: input.links !== undefined,
            sponsors: input.sponsors?.length ?? null,
            limits:
              input.limits === undefined ? 'unchanged' : input.limits === null ? 'env' : 'custom',
          },
        },
        tx,
      );
    });
    this.limits.invalidate();
    return this.get();
  }

  /** Cada logotip ha de ser una imatge `BRANDING` ja pujada i comprovada. */
  private async assertLogos(sponsors: readonly Sponsor[]): Promise<void> {
    const ids = [...new Set(sponsors.map((s) => s.logoAssetId))];
    const ready = await this.prisma.mediaAsset.count({
      where: { id: { in: ids }, scope: 'BRANDING', status: 'READY', kind: 'IMAGE' },
    });
    if (ready !== ids.length) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: 'Algun logotip no existeix o encara no s’ha pujat',
          es: 'Algún logotipo no existe o todavía no se ha subido',
          en: 'A logo does not exist or has not been uploaded yet',
        },
        { fields: ['sponsors'] },
      );
    }
  }
}

function normalizeLinks(links: AppLinks): AppLinks {
  const clean = (value: string | null) => (value?.trim() ? value.trim() : null);
  return {
    social: links.social.map((s) => ({ network: s.network.trim(), url: s.url.trim() })),
    appStore: clean(links.appStore),
    googlePlay: clean(links.googlePlay),
    supportEmail: clean(links.supportEmail),
    website: clean(links.website),
  };
}
