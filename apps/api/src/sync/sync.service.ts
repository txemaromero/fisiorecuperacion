import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  DEFAULT_LOCALE,
  type Locale,
  type SyncOperationResult,
  type SyncResponse,
} from '@e-rehab/shared';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { Prisma, type SyncOperation } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { PatientSessionsService } from '../plans/patient-sessions.service';
import { QuestionnairesService } from '../plans/questionnaires.service';
import { PrismaService } from '../prisma/prisma.service';
import type { SyncOperationDto } from './sync.dto';

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

type Outcome = Omit<SyncOperationResult, 'id'>;

/**
 * Cua sense connexió (ADR-046): les operacions s'apliquen en ordre amb les mateixes regles que les
 * peticions en línia i el resultat es desa amb l'id del client. Si el mateix id torna a arribar (p. ex.,
 * la resposta es va perdre), es respon el mateix sense tornar-la a aplicar.
 */
@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: PatientSessionsService,
    private readonly questionnaires: QuestionnairesService,
    private readonly clock: Clock,
  ) {}

  async sync(
    patientId: string,
    operations: SyncOperationDto[],
    ctx: RequestContext,
    locale: Locale = DEFAULT_LOCALE,
  ): Promise<SyncResponse> {
    const results: SyncOperationResult[] = [];
    for (const operation of operations) {
      results.push(await this.apply(patientId, operation, ctx, locale));
    }
    return { results };
  }

  private async apply(
    patientId: string,
    op: SyncOperationDto,
    ctx: RequestContext,
    locale: Locale,
  ): Promise<SyncOperationResult> {
    const previous = await this.prisma.syncOperation.findUnique({ where: { id: op.id } });
    if (previous) return replay(patientId, previous, locale);

    // L'hora del dispositiu s'accepta fins a la del servidor (un rellotge avançat no fa futur).
    const now = this.clock.now();
    const occurredAt = new Date(op.occurredAt);
    const at = occurredAt > now ? now : occurredAt;

    const outcome = await this.run(patientId, op, at, ctx, locale);
    try {
      await this.prisma.syncOperation.create({
        data: {
          id: op.id,
          userId: patientId,
          type: op.type,
          sessionId: op.sessionId ?? null,
          status: outcome.status === 'REJECTED' ? 'REJECTED' : 'APPLIED',
          result: outcome.result
            ? (outcome.result as unknown as Prisma.InputJsonValue)
            : Prisma.DbNull,
          errorStatus: outcome.error?.statusCode,
          errorCode: outcome.error?.code,
          errorMessage: outcome.error?.message,
          occurredAt: at,
        },
      });
    } catch (error) {
      // Dos lots alhora amb la mateixa operació: el segon respon el que ha desat el primer.
      if (!isUniqueViolation(error)) throw error;
      const stored = await this.prisma.syncOperation.findUniqueOrThrow({ where: { id: op.id } });
      return replay(patientId, stored, locale);
    }
    return { id: op.id, ...outcome };
  }

  /**
   * Els errors de negoci (4xx) es tornen com a rebuig, en l'idioma de la petició (ADR-089); els altres fan
   * fallar el lot (es reintentarà).
   */
  private async run(
    patientId: string,
    op: SyncOperationDto,
    at: Date,
    ctx: RequestContext,
    locale: Locale,
  ): Promise<Outcome> {
    try {
      let result: SyncOperationResult['result'];
      if (op.type === 'SESSION_COMPLETE' && op.sessionId && op.complete) {
        const startedAt = op.complete.startedAt ? new Date(op.complete.startedAt) : undefined;
        result = await this.sessions.complete(
          patientId,
          op.sessionId,
          { exercises: op.complete.exercises },
          ctx,
          { at, startedAt },
        );
      } else if (op.type === 'SESSION_FEEDBACK' && op.sessionId && op.feedback) {
        result = await this.sessions.feedback(patientId, op.sessionId, op.feedback, ctx, { at });
      } else if (op.type === 'FEEDBACK_ATTACHMENTS' && op.sessionId && op.attach) {
        result = await this.sessions.attachToFeedback(
          patientId,
          op.sessionId,
          op.attach.feedbackId,
          op.attach.attachmentIds,
          ctx,
        );
      } else if (op.type === 'QUESTIONNAIRE_RESPONSE' && op.response) {
        const { questionnaireId, planId, answers } = op.response;
        result = await this.questionnaires.respond(
          patientId,
          questionnaireId,
          planId,
          answers,
          ctx,
          { at },
        );
      } else {
        throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
          ca: 'Operació incompleta',
          es: 'Operación incompleta',
          en: 'Incomplete operation',
        });
      }
      return { status: 'APPLIED', result };
    } catch (error) {
      if (!(error instanceof ApiException) || error.getStatus() >= 500) throw error;
      const { statusCode, code, message } = error.bodyFor(locale);
      return { status: 'REJECTED', error: { statusCode, code, message } };
    }
  }
}

/** Resposta d'una operació repetida: el rebuig desat és en l'idioma de la primera petició. */
function replay(patientId: string, stored: SyncOperation, locale: Locale): SyncOperationResult {
  if (stored.userId !== patientId) {
    return {
      id: stored.id,
      status: 'REJECTED',
      error: {
        statusCode: HttpStatus.CONFLICT,
        code: ApiErrorCode.CONFLICT,
        message: {
          ca: "Aquest identificador d'operació ja està fet servir",
          es: 'Este identificador de operación ya está en uso',
          en: 'This operation ID is already in use',
        }[locale],
      },
    };
  }
  if (stored.status === 'APPLIED') {
    return {
      id: stored.id,
      status: 'DUPLICATE',
      result: stored.result as unknown as SyncOperationResult['result'],
    };
  }
  return {
    id: stored.id,
    status: 'REJECTED',
    error: {
      statusCode: stored.errorStatus ?? HttpStatus.CONFLICT,
      code: (stored.errorCode as ApiErrorCode | null) ?? ApiErrorCode.CONFLICT,
      message: stored.errorMessage ?? '',
    },
  };
}
