import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type BoQuestionnaireVersion,
  type BoRightsRequestView,
  DATA_RIGHTS_TYPE_LABELS,
  type I18nText,
  type QuestionnaireVersionInput,
  type QuestionTemplate,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { DataCipher } from '../crypto/data-cipher.service';
import { Prisma } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { PrismaService } from '../prisma/prisma.service';

const QUESTION_TYPES = ['SCALE', 'YES_NO', 'TEXT', 'SINGLE_CHOICE'] as const;
/** Identificador d'una pregunta o opció: també en camelCase, com els de la plantilla v1. */
const ID = /^[a-z][a-zA-Z0-9_]{0,39}$/;

const hasCatalan = (text: unknown): text is I18nText =>
  typeof text === 'object' &&
  text !== null &&
  typeof (text as I18nText).ca === 'string' &&
  (text as I18nText).ca.trim() !== '';

/** Comprova l'estructura de les preguntes d'una plantilla (ADR-034). Retorna els camins amb error. */
export function validateQuestions(questions: readonly QuestionTemplate[]): string[] {
  const errors: string[] = [];
  if (questions.length === 0 || questions.length > 40) errors.push('questions');
  const ids = new Set<string>();
  questions.forEach((q, i) => {
    const path = `questions.${i}`;
    if (!ID.test(q.id ?? '') || ids.has(q.id)) errors.push(`${path}.id`);
    ids.add(q.id);
    if (!QUESTION_TYPES.includes(q.type)) errors.push(`${path}.type`);
    if (!hasCatalan(q.label)) errors.push(`${path}.label`);
    if (typeof q.required !== 'boolean') errors.push(`${path}.required`);
    if (q.type === 'SCALE') {
      const min = q.min ?? 1;
      const max = q.max ?? 10;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 100 || min >= max) {
        errors.push(`${path}.max`);
      }
    }
    if (q.type === 'TEXT' && q.maxLength !== undefined && (q.maxLength < 1 || q.maxLength > 4000)) {
      errors.push(`${path}.maxLength`);
    }
    if (q.type === 'SINGLE_CHOICE') {
      const options = q.options ?? [];
      const values = new Set(options.map((o) => o.value));
      if (options.length < 2 || values.size !== options.length) errors.push(`${path}.options`);
      options.forEach((o, j) => {
        if (!ID.test(o.value ?? '') || !hasCatalan(o.label)) errors.push(`${path}.options.${j}`);
      });
    }
  });
  return errors;
}

/**
 * Sol·licituds de drets (resoldre-les amb una resposta i avisar per correu) i versions de les plantilles
 * de qüestionari (RF-BO-7, RF-15; ADR-062, ADR-063).
 */
@Injectable()
export class AdminRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: DataCipher,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async rightsRequests(
    actor: AuthPrincipal,
    status: 'OPEN' | 'RESOLVED' | undefined,
    ctx: RequestContext,
  ): Promise<BoRightsRequestView[]> {
    const rows = await this.prisma.dataRightsRequest.findMany({
      where: { status },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true } },
        resolvedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'rights.list',
      entity: 'DataRightsRequest',
      ip: ctx.ip,
      metadata: { count: rows.length },
    });
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      message: row.messageEnc ? this.cipher.decrypt(row.messageEnc) : null,
      createdAt: row.createdAt.toISOString(),
      user: row.user,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      resolvedBy: row.resolvedBy,
      resolution: row.resolutionEnc ? this.cipher.decrypt(row.resolutionEnc) : null,
    }));
  }

  async resolveRightsRequest(
    actor: AuthPrincipal,
    id: string,
    resolution: string,
    ctx: RequestContext,
  ): Promise<void> {
    const row = await this.prisma.dataRightsRequest
      .findFirst({ where: { id }, include: { user: true } })
      .catch(() => null);
    if (!row) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Sol·licitud no trobada',
        es: 'Solicitud no encontrada',
        en: 'Request not found',
      });
    }
    if (row.status === 'RESOLVED') {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Ja està resolta',
        es: 'Ya está resuelta',
        en: 'It has already been resolved',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.dataRightsRequest.update({
        where: { id: row.id },
        data: {
          status: 'RESOLVED',
          resolvedAt: new Date(),
          resolvedById: actor.id,
          resolutionEnc: this.cipher.encrypt(resolution.trim()),
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'rights.resolve',
          entity: 'DataRightsRequest',
          entityId: row.id,
          subjectUserId: row.userId,
          ip: ctx.ip,
          metadata: { type: row.type },
        },
        tx,
      );
    });
    if (row.user.status !== 'DELETED') {
      await this.auth.sendMail(
        MailTemplates.rightsResolved(
          row.user.email,
          row.user.fullName,
          {
            ca: DATA_RIGHTS_TYPE_LABELS.ca[row.type],
            es: DATA_RIGHTS_TYPE_LABELS.es[row.type],
            en: DATA_RIGHTS_TYPE_LABELS.en[row.type],
          },
          resolution.trim(),
          row.user.locale,
        ),
      );
    }
  }

  async questionnaires(): Promise<BoQuestionnaireVersion[]> {
    const rows = await this.prisma.questionnaire.findMany({
      include: { _count: { select: { responses: true } } },
      orderBy: [{ kind: 'asc' }, { createdAt: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      version: row.version,
      title: row.title as unknown as I18nText,
      questions: row.questions as unknown as QuestionTemplate[],
      active: row.active,
      createdAt: row.createdAt.toISOString(),
      responses: row._count.responses,
    }));
  }

  /**
   * Versió nova del qüestionari final: passa a ser la vigent i l'anterior es desactiva (les respostes
   * antigues continuen lligades a la seva versió).
   */
  async publishFinalQuestionnaire(
    actor: AuthPrincipal,
    input: QuestionnaireVersionInput,
    ctx: RequestContext,
  ): Promise<BoQuestionnaireVersion> {
    const errors = [
      ...(hasCatalan(input.title) ? [] : ['title']),
      ...validateQuestions(input.questions),
    ];
    if (errors.length > 0) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        { ca: 'Revisa les preguntes', es: 'Revisa las preguntas', en: 'Check the questions' },
        { fields: errors },
      );
    }
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.questionnaire.updateMany({
          where: { kind: 'FINAL', active: true },
          data: { active: false },
        });
        const created = await tx.questionnaire.create({
          data: {
            kind: 'FINAL',
            version: input.version.trim(),
            title: input.title as unknown as Prisma.InputJsonValue,
            questions: input.questions as unknown as Prisma.InputJsonValue,
          },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'questionnaire.publish',
            entity: 'Questionnaire',
            entityId: created.id,
            ip: ctx.ip,
            metadata: { kind: 'FINAL', version: created.version },
          },
          tx,
        );
        return created;
      });
      return {
        id: row.id,
        kind: row.kind,
        version: row.version,
        title: row.title as unknown as I18nText,
        questions: row.questions as unknown as QuestionTemplate[],
        active: row.active,
        createdAt: row.createdAt.toISOString(),
        responses: 0,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiException(
          HttpStatus.CONFLICT,
          ApiErrorCode.CONFLICT,
          {
            ca: 'Aquesta versió ja existeix',
            es: 'Esta versión ya existe',
            en: 'This version already exists',
          },
          { field: 'version' },
        );
      }
      throw error;
    }
  }
}
