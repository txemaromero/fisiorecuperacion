import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DATA_RIGHTS_TYPE_LABELS,
  type DataRightsRequestType,
  type DataRightsRequestView,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { DataCipher } from '../crypto/data-cipher.service';
import type { DataRightsRequest } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Oposició, limitació i altres sol·licituds (art. 16, 18 i 21 RGPD, ADR-056): es desen amb el missatge
 * xifrat i s'avisa el delegat de protecció de dades. La gestió des del backoffice és de la Fase 8.
 */
@Injectable()
export class RightsService {
  private readonly logger = new Logger(RightsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: DataCipher,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private view(row: DataRightsRequest): DataRightsRequestView {
    return {
      id: row.id,
      type: row.type,
      message: row.messageEnc ? this.cipher.decrypt(row.messageEnc) : null,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      resolution: row.resolutionEnc ? this.cipher.decrypt(row.resolutionEnc) : null,
    };
  }

  async list(userId: string): Promise<DataRightsRequestView[]> {
    const rows = await this.prisma.dataRightsRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.view(row));
  }

  async create(
    actor: AuthPrincipal,
    input: { type: DataRightsRequestType; message?: string },
    ctx: RequestContext,
  ): Promise<DataRightsRequestView> {
    const message = input.message?.trim() || null;
    const row = await this.prisma.dataRightsRequest.create({
      data: {
        userId: actor.id,
        type: input.type,
        messageEnc: message ? this.cipher.encrypt(message) : null,
      },
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'rights.request',
      entity: 'DataRightsRequest',
      entityId: row.id,
      subjectUserId: actor.id,
      ip: ctx.ip,
      metadata: { type: input.type },
    });
    try {
      await this.mailer.send(
        MailTemplates.rightsRequest(
          this.config.get('LEGAL_DPO_EMAIL', { infer: true }),
          DATA_RIGHTS_TYPE_LABELS.ca[input.type],
          row.id,
          `${this.config.get('BACKOFFICE_PUBLIC_URL', { infer: true })}/drets`,
        ),
      );
    } catch (error) {
      this.logger.error("No s'ha pogut avisar el DPD", error as Error);
    }
    return this.view(row);
  }
}
