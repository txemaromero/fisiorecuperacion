import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import type { AppLinks, PublicConfig, PublicSponsor, Sponsor, SponsorView } from '@e-rehab/shared';
import { Public } from '../auth/decorators/public.decorator';
import type { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

/** Clau d'`AppSetting` amb els enllaços de la pantalla Configuració (RF-13, ADR-057). */
export const APP_LINKS_KEY = 'app.links';

export const DEFAULT_APP_LINKS: AppLinks = {
  social: [],
  appStore: null,
  googlePlay: null,
  supportEmail: null,
  website: null,
};

/** Enllaços de la app: xarxes de confiança, botigues, suport i web (l'editor és de la Fase 8). */
@Injectable()
export class AppLinksService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<AppLinks> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: APP_LINKS_KEY } });
    const value = (row?.value ?? {}) as Partial<AppLinks>;
    return {
      ...DEFAULT_APP_LINKS,
      ...value,
      social: Array.isArray(value.social) ? value.social : [],
    };
  }
}

/** Clau d'`AppSetting` amb els patrocinadors de la pantalla d'inici (RF-01, ADR-062). */
export const SPONSORS_KEY = 'app.sponsors';

/** Patrocinadors amb logotip (àmbit `BRANDING`): els edita l'administració i es veuen a la app. */
@Injectable()
export class SponsorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(): Promise<Sponsor[]> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: SPONSORS_KEY } });
    return Array.isArray(row?.value) ? (row.value as unknown as Sponsor[]) : [];
  }

  /** Amb el logotip signat (null si el fitxer ja no hi és). */
  async views(sponsors: readonly Sponsor[]): Promise<SponsorView[]> {
    const assets = await this.prisma.mediaAsset.findMany({
      where: {
        id: { in: sponsors.map((s) => s.logoAssetId) },
        scope: 'BRANDING',
        status: 'READY',
      },
    });
    return Promise.all(
      sponsors.map(async (sponsor) => {
        const asset = assets.find((a) => a.id === sponsor.logoAssetId);
        return { ...sponsor, logoUrl: asset ? await this.storage.readUrl(asset.key) : null };
      }),
    );
  }

  /** Els visibles, per a `/config`. */
  async publicSponsors(): Promise<PublicSponsor[]> {
    const views = await this.views((await this.list()).filter((s) => s.visible));
    return views
      .filter((s): s is SponsorView & { logoUrl: string } => s.logoUrl !== null)
      .map((s) => ({ name: s.name, url: s.url, logoUrl: s.logoUrl }));
  }
}

/** Configuració que necessiten els frontends abans d'iniciar sessió. */
@ApiTags('config')
@Public()
@Controller('config')
export class PublicConfigController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly links: AppLinksService,
    private readonly sponsors: SponsorsService,
  ) {}

  @Get()
  async get(): Promise<PublicConfig> {
    return {
      // El primer client ID és el web (GIS); la resta són els dels clients natius (Fase 9).
      googleClientId: this.config.get('GOOGLE_CLIENT_IDS', { infer: true })[0] ?? null,
      links: await this.links.get(),
      sponsors: await this.sponsors.publicSponsors(),
    };
  }
}

@Module({
  controllers: [PublicConfigController],
  providers: [AppLinksService, SponsorsService],
  exports: [AppLinksService, SponsorsService],
})
export class PublicConfigModule {}
