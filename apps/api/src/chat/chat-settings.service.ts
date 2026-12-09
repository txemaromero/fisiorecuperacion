import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type ChatInfo,
  type ChatSettings,
  DEFAULT_CHAT_SETTINGS,
  chatHoursText,
  type Locale,
  slaText,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isOpen, minutesOf, nextOpening } from './business-hours';

const KEY = 'chat';

/**
 * Horari d'atenció i SLA del xat (ADR-039): valors per defecte de l'especificació (dl–dv, 8:00–20:00, 48 h),
 * editables per l'administració. Es desen a `AppSetting` perquè es puguin canviar sense redesplegar.
 */
@Injectable()
export class ChatSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<ChatSettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: KEY } });
    return {
      ...DEFAULT_CHAT_SETTINGS,
      ...((row?.value as Partial<ChatSettings> | undefined) ?? {}),
    };
  }

  async update(
    actor: AuthPrincipal,
    settings: ChatSettings,
    ctx: RequestContext,
  ): Promise<ChatSettings> {
    if (minutesOf(settings.openTime) >= minutesOf(settings.closeTime)) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: "L'hora d'obertura ha de ser anterior a la de tancament",
          es: 'La hora de apertura tiene que ser anterior a la de cierre',
          en: 'The opening time must be earlier than the closing time',
        },
        { field: 'closeTime' },
      );
    }
    const value: ChatSettings = {
      openDays: [...new Set(settings.openDays)].sort((a, b) => a - b),
      openTime: settings.openTime,
      closeTime: settings.closeTime,
      slaHours: settings.slaHours,
    };
    await this.prisma.appSetting.upsert({
      where: { key: KEY },
      update: { value: value as unknown as Prisma.InputJsonValue, updatedById: actor.id },
      create: { key: KEY, value: value as unknown as Prisma.InputJsonValue, updatedById: actor.id },
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'settings.chat.update',
      entity: 'AppSetting',
      entityId: KEY,
      ip: ctx.ip,
      metadata: { ...value },
    });
    return value;
  }

  info(settings: ChatSettings, now: Date, locale: Locale = 'ca'): ChatInfo {
    const open = isOpen(now, settings);
    return {
      settings,
      hoursText: chatHoursText(settings, locale),
      slaText: slaText(settings.slaHours, locale),
      open,
      nextOpenAt: open ? null : (nextOpening(now, settings)?.toISOString() ?? null),
    };
  }
}
