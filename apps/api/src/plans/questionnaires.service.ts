import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type Answers,
  type Locale,
  type PendingQuestionnaire,
  type QuestionnaireView,
  type QuestionTemplate,
  resolveQuestion,
  validateAnswers,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import type { Prisma, Questionnaire } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Clock } from '../jobs/clock';

export function questionnaireView(q: Questionnaire, locale: Locale = 'ca'): QuestionnaireView {
  return {
    id: q.id,
    kind: q.kind,
    version: q.version,
    title: resolveText(q.title, locale),
    questions: (q.questions as unknown as QuestionTemplate[]).map((question) =>
      resolveQuestion(question, locale),
    ),
  };
}

/** Qüestionari final del pla (RF-15, ADR-034). */
@Injectable()
export class QuestionnairesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Plantilla final vigent (la versió activa més recent). */
  async activeFinal(): Promise<Questionnaire | null> {
    return this.prisma.questionnaire.findFirst({
      where: { kind: 'FINAL', active: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** Plans actius que esperen el qüestionari final i encara no l'han rebut. */
  async pending(patientId: string, locale: Locale = 'ca'): Promise<PendingQuestionnaire[]> {
    const questionnaire = await this.activeFinal();
    if (!questionnaire) return [];
    const plans = await this.prisma.treatmentPlan.findMany({
      where: { patientId, status: 'ACTIVE', finalQuestionnaireRequestedAt: { not: null } },
      include: {
        phases: { include: { treatment: true }, orderBy: { order: 'desc' }, take: 1 },
        questionnaireResponses: { orderBy: { submittedAt: 'desc' }, take: 1 },
      },
    });
    return plans
      .filter((plan) => {
        const last = plan.questionnaireResponses[0];
        return !last || last.submittedAt < plan.finalQuestionnaireRequestedAt!;
      })
      .map((plan) => ({
        questionnaire: questionnaireView(questionnaire, locale),
        planId: plan.id,
        treatmentName: resolveText(plan.phases[0]?.treatment.name ?? {}, locale),
      }));
  }

  /**
   * Desa les respostes del qüestionari final d'un pla. La mateixa regla amb connexió i des de la cua
   * sense connexió (ADR-086):
   * - el pla és del pacient i té el qüestionari demanat i sense respondre. No es mira l'estat del pla: si
   *   el fisioterapeuta l'ha tancat mentre el pacient responia sense connexió, les respostes es desen;
   * - la plantilla és la versió que ha vist el pacient (qualsevol de tipus FINAL, no només l'activa);
   * - l'hora és la del dispositiu (`at`, mai futura) i mai anterior a la petició.
   */
  async respond(
    patientId: string,
    questionnaireId: string,
    planId: string,
    answers: Answers,
    ctx: RequestContext,
    options: { at?: Date } = {},
  ): Promise<{ id: string }> {
    const [plan, questionnaire] = await Promise.all([
      this.prisma.treatmentPlan.findFirst({
        where: { id: planId, patientId },
        select: {
          finalQuestionnaireRequestedAt: true,
          questionnaireResponses: {
            orderBy: { submittedAt: 'desc' },
            take: 1,
            select: { submittedAt: true },
          },
        },
      }),
      this.prisma.questionnaire.findFirst({ where: { id: questionnaireId, kind: 'FINAL' } }),
    ]);
    const requestedAt = plan?.finalQuestionnaireRequestedAt;
    if (!plan || !requestedAt || !questionnaire) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'No hi ha cap qüestionari pendent per a aquest pla',
        es: 'No hay ningún cuestionario pendiente para este plan',
        en: 'There is no pending questionnaire for this plan',
      });
    }
    const last = plan.questionnaireResponses[0];
    if (last && last.submittedAt >= requestedAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Ja has respost aquest qüestionari',
        es: 'Ya has respondido este cuestionario',
        en: 'You have already answered this questionnaire',
      });
    }
    const invalid = validateAnswers(questionnaireView(questionnaire).questions, answers);
    if (invalid.length > 0) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        { ca: 'Revisa les respostes', es: 'Revisa las respuestas', en: 'Check your answers' },
        { questions: invalid },
      );
    }
    const now = this.clock.now();
    const at = options.at && options.at < now ? options.at : now;
    const response = await this.prisma.questionnaireResponse.create({
      data: {
        questionnaireId,
        patientId,
        planId,
        answers: answers as Prisma.InputJsonValue,
        // Un rellotge del dispositiu endarrerit no pot deixar la resposta abans de la petició.
        submittedAt: at < requestedAt ? requestedAt : at,
      },
    });
    await this.audit.recordSafely({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'questionnaire.respond',
      entity: 'QuestionnaireResponse',
      entityId: response.id,
      subjectUserId: patientId,
      ip: ctx.ip,
    });
    return { id: response.id };
  }
}
