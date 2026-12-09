import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type AuditEntryView,
  type LegalDocumentResponse,
  type LegalDocumentSummary,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import { Prisma } from '../generated/prisma/client';
import { LegalService, toSummary } from '../legal/legal.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditQueryDto, PublishLegalDto } from './dto/backoffice.dto';

/** Administració: textos legals versionats i registre d'auditoria (RF-BO-7, ADR-062). */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('bo')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legal: LegalService,
    private readonly audit: AuditService,
  ) {}

  @Get('legal')
  async legalVersions(): Promise<LegalDocumentSummary[]> {
    const docs = await this.prisma.legalDocument.findMany({
      orderBy: [{ type: 'asc' }, { publishedAt: 'desc' }],
    });
    return docs.map(toSummary);
  }

  /** Una versió amb el Markdown original (sense substituir les dades del responsable), per a l'editor. */
  @Get('legal/:id')
  async legalVersion(@Param('id', ParseUUIDPipe) id: string): Promise<LegalDocumentResponse> {
    const doc = await this.prisma.legalDocument.findUnique({ where: { id } });
    if (!doc) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Text no trobat',
        es: 'Texto no encontrado',
        en: 'Text not found',
      });
    }
    return { ...toSummary(doc), body: doc.body };
  }

  @Post('legal')
  async publishLegal(
    @Body() dto: PublishLegalDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<LegalDocumentSummary> {
    // Una data passada canviaria la història del que es va acceptar: només ara o més endavant.
    if (dto.publishedAt && dto.publishedAt.getTime() < Date.now() - 5 * 60_000) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: "La data d'entrada en vigor no pot ser passada",
          es: 'La fecha de entrada en vigor no puede ser pasada',
          en: 'The effective date cannot be in the past',
        },
        { fields: ['publishedAt'] },
      );
    }
    try {
      const doc = await this.legal.publish(dto, principal.id);
      await this.audit.record({
        actorId: principal.id,
        actorRole: principal.role,
        action: 'legal.publish',
        entity: 'LegalDocument',
        entityId: doc.id,
        ip: ctx.ip,
        metadata: {
          type: doc.type,
          version: doc.version,
          locale: doc.locale,
          publishedAt: doc.publishedAt.toISOString(),
        },
      });
      return toSummary(doc);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.VALIDATION_FAILED, {
          ca: 'Aquesta versió ja existeix per a aquest idioma',
          es: 'Esta versión ya existe para este idioma',
          en: 'This version already exists for this language',
        });
      }
      throw error;
    }
  }

  /** Qui ha accedit a quines dades i quan. La consulta mateixa també queda auditada. */
  @Get('audit')
  async auditLog(
    @Query() query: AuditQueryDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<AuditEntryView[]> {
    const entries = await this.prisma.auditLog.findMany({
      where: {
        subjectUserId: query.subjectUserId,
        actorId: query.actorId,
        // Prefix: `patient.` troba totes les accions sobre pacients.
        action: query.action ? { startsWith: query.action } : undefined,
        at:
          query.before || query.after
            ? {
                ...(query.before && { lt: query.before }),
                ...(query.after && { gte: query.after }),
              }
            : undefined,
      },
      include: { actor: { select: { id: true, fullName: true } } },
      orderBy: { at: 'desc' },
      take: query.limit ?? 50,
    });
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'audit.read',
      entity: 'AuditLog',
      subjectUserId: query.subjectUserId ?? null,
      ip: ctx.ip,
    });
    return entries.map((entry) => ({
      id: entry.id,
      at: entry.at.toISOString(),
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      actor: entry.actor && { ...entry.actor, role: entry.actorRole },
      subjectUserId: entry.subjectUserId,
      ip: entry.ip,
      metadata: entry.metadata,
    }));
  }
}
