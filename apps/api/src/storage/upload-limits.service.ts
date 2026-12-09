import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MediaKind, SUBTITLE_MAX_BYTES, type UploadLimits } from '@e-rehab/shared';
import type { Env } from '../config/env';
import type { MediaScope } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Clau d'`AppSetting` amb els límits que s'han canviat des del backoffice (ADR-062). */
export const UPLOAD_LIMITS_KEY = 'media.limits';

const MB = 1024 * 1024;
const CACHE_MS = 30_000;

/**
 * Límits de mida dels fitxers: els de l'entorn (`MEDIA_MAX_*`, `CHAT_MAX_*`) llevat que l'administració
 * els hagi canviat al backoffice, que guanyen. Es guarden en memòria uns segons per no consultar la BD a
 * cada pujada; en desar-los es buida la memòria.
 */
@Injectable()
export class UploadLimitsService {
  readonly defaults: UploadLimits;
  private cached: { value: UploadLimits | null; until: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    const mb = (key: keyof Env) => Number(config.get(key, { infer: true }));
    this.defaults = {
      catalogVideoMb: mb('MEDIA_MAX_VIDEO_MB'),
      catalogImageMb: mb('MEDIA_MAX_IMAGE_MB'),
      chatVideoMb: mb('CHAT_MAX_VIDEO_MB'),
      chatImageMb: mb('CHAT_MAX_IMAGE_MB'),
    };
  }

  /** Els límits desats al backoffice (null si no se n'han desat). */
  async overrides(): Promise<UploadLimits | null> {
    if (this.cached && this.cached.until > Date.now()) return this.cached.value;
    const row = await this.prisma.appSetting.findUnique({ where: { key: UPLOAD_LIMITS_KEY } });
    const value = (row?.value as UploadLimits | null | undefined) ?? null;
    this.cached = { value, until: Date.now() + CACHE_MS };
    return value;
  }

  async current(): Promise<UploadLimits> {
    return { ...this.defaults, ...((await this.overrides()) ?? {}) };
  }

  invalidate(): void {
    this.cached = null;
  }

  /** Bytes màxims per a un àmbit i una mena de fitxer. */
  async maxBytes(scope: MediaScope, kind: MediaKind): Promise<number> {
    // Subtítols (ADR-083): mida fixa i només al catàleg.
    if (kind === 'SUBTITLE') return scope === 'CATALOG' ? SUBTITLE_MAX_BYTES : 0;
    const limits = await this.current();
    const mb = (value: number) => Math.round(value * MB);
    switch (scope) {
      case 'CATALOG':
        return mb(kind === 'VIDEO' ? limits.catalogVideoMb : limits.catalogImageMb);
      // Adjunts de la valoració (ADR-044): els mateixos límits que el xat.
      case 'CHAT':
      case 'FEEDBACK':
        return mb(kind === 'VIDEO' ? limits.chatVideoMb : limits.chatImageMb);
      // Foto de perfil (ADR-053) i logotips (ADR-062): només imatges, amb el límit del catàleg.
      case 'PROFILE':
      case 'BRANDING':
        return kind === 'VIDEO' ? 0 : mb(limits.catalogImageMb);
    }
  }
}
