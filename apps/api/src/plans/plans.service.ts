import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  type AttachmentView,
  type BoPlanDetail,
  type Locale,
  type PlanView,
  type QuestionTemplate,
  resolveQuestion,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException } from '../common/api-exception';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { PushMessages } from '../push/push-messages';
import { PushService } from '../push/push.service';
import { StorageService } from '../storage/storage.service';
import { Clock } from '../jobs/clock';
import type {
  CreatePlanDto,
  ExerciseOverrideDto,
  PlanDecisionDto,
  UpdatePlanDto,
  UpdatePlanPhaseDto,
} from './dto/plans.dto';
import { fromDateColumn, localDateOf, toDateColumn } from './local-time';
import { planInclude, planView, sessionInclude, sessionView } from './plan-views';
import { chainPhaseStarts, generateSessionTimes, phaseEndDate } from './schedule';

const notFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Pla no trobat',
    es: 'Plan no encontrado',
    en: 'Plan not found',
  });

const closedPlan = (): ApiException =>
  new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
    ca: 'El pla ja està tancat',
    es: 'El plan ya está cerrado',
    en: 'The plan is already closed',
  });

type Tx = Prisma.TransactionClient;

/**
 * Plans de tractament (RF-BO-2, ADR-030). El fisioterapeuta només treballa amb els seus pacients
 * (ADR-021); el cronograma es regenera sempre amb `reschedule`, que no toca el passat.
 */
@Injectable()
export class PlansService {
  private readonly logger = new Logger(PlansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly audit: AuditService,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly storage: StorageService,
    private readonly push: PushService,
  ) {}

  // ---------------------------------------------------------------------------
  // Cronograma
  // ---------------------------------------------------------------------------

  /**
   * Recalcula les dates de les fases i regenera les sessions futures pendents (ADR-030). Les sessions
   * passades, fetes, perdudes o descartades no es toquen. Un pla pausat no té sessions futures.
   */
  async reschedule(planId: string, now: Date, tx: Tx): Promise<void> {
    const plan = await tx.treatmentPlan.findUniqueOrThrow({
      where: { id: planId },
      include: { phases: { orderBy: { order: 'asc' } } },
    });
    const starts = chainPhaseStarts(
      fromDateColumn(plan.startDate),
      plan.phases.map((phase) => ({
        durationDays: phase.durationDays,
        completedOn: phase.completedAt ? localDateOf(phase.completedAt) : null,
      })),
    );

    for (const [i, phase] of plan.phases.entries()) {
      const startDate = starts[i]!;
      await tx.planPhase.update({
        where: { id: phase.id },
        data: { startDate: toDateColumn(startDate) },
      });
      if (phase.completedAt) continue;

      await tx.scheduledSession.deleteMany({
        where: { planPhaseId: phase.id, status: 'PENDING', scheduledAt: { gt: now } },
      });
      if (plan.status !== 'ACTIVE') continue;

      const kept = await tx.scheduledSession.count({
        where: { planPhaseId: phase.id, status: { not: 'SKIPPED' } },
      });
      const times = generateSessionTimes(
        {
          startDate,
          durationDays: phase.durationDays,
          weekdays: phase.weekdays,
          suggestedTime: phase.suggestedTime,
          maxSessions: phase.maxSessions,
        },
        { after: now, alreadyCounted: kept },
      );
      await tx.scheduledSession.createMany({
        data: times.map((scheduledAt) => ({
          planPhaseId: phase.id,
          patientId: plan.patientId,
          scheduledAt,
        })),
      });
    }

    const last = plan.phases.at(-1);
    if (last) {
      const endDate = last.completedAt
        ? localDateOf(last.completedAt)
        : phaseEndDate({ startDate: starts.at(-1)!, durationDays: last.durationDays });
      await tx.treatmentPlan.update({
        where: { id: planId },
        data: { endDate: toDateColumn(endDate) },
      });
    }
  }

  private async replaceOverrides(
    phaseId: string,
    overrides: readonly ExerciseOverrideDto[],
    tx: Tx,
  ): Promise<void> {
    await tx.planExerciseOverride.deleteMany({ where: { planPhaseId: phaseId } });
    if (overrides.length === 0) return;
    await tx.planExerciseOverride.createMany({
      data: overrides.map((o) => ({
        planPhaseId: phaseId,
        exerciseId: o.exerciseId,
        load: o.load as Prisma.InputJsonValue,
      })),
    });
  }

  // ---------------------------------------------------------------------------
  // Operacions del fisioterapeuta
  // ---------------------------------------------------------------------------

  private async findPlan(actor: AuthPrincipal, planId: string) {
    const plan = await this.prisma.treatmentPlan
      .findFirst({ where: { id: planId }, include: planInclude })
      .catch(() => null);
    if (!plan) throw notFound();
    await this.access.assertCanAccess(actor, plan.patientId).catch(() => {
      throw notFound();
    });
    return plan;
  }

  private async log(
    actor: AuthPrincipal,
    action: string,
    planId: string,
    patientId: string,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action,
      entity: 'TreatmentPlan',
      entityId: planId,
      subjectUserId: patientId,
      ip: ctx.ip,
      metadata,
    });
  }

  async create(
    actor: AuthPrincipal,
    dto: CreatePlanDto,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const patientId = await this.access.assertCanAccess(actor, dto.patientId);
    const now = this.clock.now();
    if (dto.startDate < localDateOf(now)) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: "El pla no pot començar abans d'avui",
          es: 'El plan no puede empezar antes de hoy',
          en: 'The plan cannot start before today',
        },
        { field: 'startDate' },
      );
    }

    const treatmentIds = dto.phases.map((p) => p.treatmentId);
    const published = await this.prisma.treatment.count({
      where: { id: { in: treatmentIds }, status: 'PUBLISHED' },
    });
    if (published !== new Set(treatmentIds).size) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: 'Totes les fases han de ser tractaments publicats del catàleg',
        es: 'Todas las fases tienen que ser tratamientos publicados del catálogo',
        en: 'All phases must be published treatments from the catalogue',
      });
    }
    // Un sol pla actiu per tractament i pacient.
    const clash = await this.prisma.planPhase.findFirst({
      where: {
        treatmentId: { in: treatmentIds },
        plan: { patientId, status: { in: ['ACTIVE', 'PAUSED'] } },
      },
    });
    if (clash) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ApiErrorCode.PLAN_CONFLICT,
        {
          ca: 'El pacient ja té un pla actiu amb aquest tractament',
          es: 'El paciente ya tiene un plan activo con este tratamiento',
          en: 'The patient already has an active plan with this treatment',
        },
        { planId: clash.planId },
      );
    }

    // Si qui el crea és administració, el pla és del fisioterapeuta assignat.
    const assignment = await this.prisma.physioAssignment.findFirst({
      where: { patientId, endedAt: null },
    });
    const physioId = actor.role === 'PHYSIO' ? actor.id : (assignment?.physioId ?? actor.id);

    const planId = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.treatmentPlan.create({
        data: {
          patientId,
          physioId,
          goal: dto.goal ?? null,
          startDate: toDateColumn(dto.startDate),
          endDate: toDateColumn(dto.startDate),
        },
      });
      for (const [order, phase] of dto.phases.entries()) {
        const created = await tx.planPhase.create({
          data: {
            planId: plan.id,
            treatmentId: phase.treatmentId,
            order,
            startDate: toDateColumn(dto.startDate),
            durationDays: phase.durationDays,
            weekdays: [...phase.weekdays].sort(),
            suggestedTime: phase.suggestedTime,
            maxSessions: phase.maxSessions ?? null,
            advanceAfterSessions: phase.advanceAfterSessions ?? null,
          },
        });
        await this.replaceOverrides(created.id, phase.overrides ?? [], tx);
      }
      await this.reschedule(plan.id, now, tx);
      return plan.id;
    });
    await this.log(actor, 'plan.create', planId, patientId, ctx);
    return this.view(planId, now, locale);
  }

  async update(
    actor: AuthPrincipal,
    planId: string,
    dto: UpdatePlanDto,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const plan = await this.findPlan(actor, planId);
    if (plan.status === 'FINISHED' || plan.status === 'CHANGED') throw closedPlan();
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.treatmentPlan.update({
        where: { id: planId },
        data: { goal: dto.goal, status: dto.status },
      });
      if (dto.status && dto.status !== plan.status) await this.reschedule(planId, now, tx);
    });
    await this.log(actor, 'plan.update', planId, plan.patientId, ctx, { ...dto });
    return this.view(planId, now, locale);
  }

  async updatePhase(
    actor: AuthPrincipal,
    planId: string,
    phaseId: string,
    dto: UpdatePlanPhaseDto,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const plan = await this.findPlan(actor, planId);
    if (plan.status === 'FINISHED' || plan.status === 'CHANGED') throw closedPlan();
    const phase = plan.phases.find((p) => p.id === phaseId);
    if (!phase) throw notFound();
    if (phase.completedAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Aquesta fase ja ha acabat',
        es: 'Esta fase ya ha terminado',
        en: 'This phase has already ended',
      });
    }
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.planPhase.update({
        where: { id: phaseId },
        data: {
          durationDays: dto.durationDays,
          weekdays: dto.weekdays ? [...dto.weekdays].sort() : undefined,
          suggestedTime: dto.suggestedTime,
          maxSessions: dto.maxSessions,
          advanceAfterSessions: dto.advanceAfterSessions,
        },
      });
      if (dto.overrides) await this.replaceOverrides(phaseId, dto.overrides, tx);
      await this.reschedule(planId, now, tx);
    });
    await this.log(actor, 'plan.phase.update', planId, plan.patientId, ctx, { phaseId });
    return this.view(planId, now, locale);
  }

  /** Pas de fase manual (RF-BO-2). */
  async advance(
    actor: AuthPrincipal,
    planId: string,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const plan = await this.findPlan(actor, planId);
    if (plan.status !== 'ACTIVE') throw closedPlan();
    const now = this.clock.now();
    await this.advancePlan(planId, now);
    await this.log(actor, 'plan.advance', planId, plan.patientId, ctx);
    return this.view(planId, now, locale);
  }

  /**
   * Acaba la fase actual: les seves sessions pendents passen a SKIPPED i la següent comença l'endemà.
   * Si era la darrera, el pla arriba al final i es demana el qüestionari final.
   */
  async advancePlan(planId: string, now: Date): Promise<void> {
    const reachedEnd = await this.prisma.$transaction(async (tx) => {
      const phases = await tx.planPhase.findMany({
        where: { planId },
        orderBy: { order: 'asc' },
      });
      const current = phases.find((p) => !p.completedAt);
      if (!current) return true;
      await tx.planPhase.update({ where: { id: current.id }, data: { completedAt: now } });
      await tx.scheduledSession.updateMany({
        where: { planPhaseId: current.id, status: 'PENDING', scheduledAt: { gt: now } },
        data: { status: 'SKIPPED' },
      });
      await this.reschedule(planId, now, tx);
      return current.id === phases.at(-1)?.id;
    });
    if (reachedEnd) await this.requestFinalQuestionnaire(planId, now);
  }

  /** Final del pla (RF-15): es demana el qüestionari final una sola vegada. */
  async requestFinalQuestionnaire(planId: string, now: Date): Promise<boolean> {
    const { count } = await this.prisma.treatmentPlan.updateMany({
      where: { id: planId, finalQuestionnaireRequestedAt: null, status: 'ACTIVE' },
      data: { finalQuestionnaireRequestedAt: now },
    });
    if (count === 0) return false;
    // Sense plantilla activa, l'enllaç donaria un 404: el pla queda marcat (el veurà pendent quan se
    // n'activi una), però no s'avisa el pacient (ADR-078).
    const questionnaire = await this.prisma.questionnaire.count({
      where: { kind: 'FINAL', active: true },
    });
    if (questionnaire === 0) {
      this.logger.warn(
        `Pla ${planId} acabat sense cap qüestionari final actiu: no s'avisa el pacient (check)`,
      );
      return true;
    }
    const plan = await this.prisma.treatmentPlan.findUniqueOrThrow({
      where: { id: planId },
      include: {
        patient: true,
        phases: { include: { treatment: true }, orderBy: { order: 'asc' } },
      },
    });
    const treatment = resolveText(plan.phases.at(-1)?.treatment.name ?? {}, plan.patient.locale);
    try {
      await this.mailer.send(
        MailTemplates.finalQuestionnaire(
          plan.patient.email,
          plan.patient.fullName,
          treatment,
          `${this.config.get('APP_PUBLIC_URL', { infer: true })}/questionari/${planId}`,
          plan.patient.locale,
        ),
      );
    } catch (error) {
      this.logger.error('No s’ha pogut enviar el correu del qüestionari final', error as Error);
    }
    await this.push.notify(plan.patientId, PushMessages.finalQuestionnaire(planId));
    return true;
  }

  /** Decisió després del qüestionari final (RF-15). */
  async decide(
    actor: AuthPrincipal,
    planId: string,
    dto: PlanDecisionDto,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const plan = await this.findPlan(actor, planId);
    if (plan.status === 'FINISHED' || plan.status === 'CHANGED') throw closedPlan();
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      const closing = dto.decision !== 'CONTINUE';
      await tx.treatmentPlan.update({
        where: { id: planId },
        data: {
          decision: dto.decision,
          decisionNote: dto.note ?? null,
          decidedAt: now,
          decidedById: actor.id,
          status:
            dto.decision === 'FINISHED'
              ? 'FINISHED'
              : dto.decision === 'CHANGE'
                ? 'CHANGED'
                : 'ACTIVE',
          // Si continua, quan torni a arribar al final es tornarà a preguntar.
          ...(!closing && { finalQuestionnaireRequestedAt: null }),
        },
      });
      if (closing) {
        const phases = await tx.planPhase.findMany({ where: { planId } });
        await tx.scheduledSession.updateMany({
          where: {
            planPhaseId: { in: phases.map((p) => p.id) },
            status: 'PENDING',
            scheduledAt: { gt: now },
          },
          data: { status: 'SKIPPED' },
        });
      }
    });
    await this.log(actor, 'plan.decision', planId, plan.patientId, ctx, { decision: dto.decision });
    return this.view(planId, now, locale);
  }

  // ---------------------------------------------------------------------------
  // Lectures (auditades)
  // ---------------------------------------------------------------------------

  async view(
    planId: string,
    now: Date = this.clock.now(),
    locale: Locale = 'ca',
  ): Promise<PlanView> {
    const plan = await this.prisma.treatmentPlan.findUniqueOrThrow({
      where: { id: planId },
      include: planInclude,
    });
    const [sessions, lastResponse] = await Promise.all([
      this.prisma.scheduledSession.findMany({
        where: { planPhase: { planId } },
        select: { scheduledAt: true, status: true },
      }),
      this.prisma.questionnaireResponse.findFirst({
        where: { planId },
        orderBy: { submittedAt: 'desc' },
      }),
    ]);
    const answered =
      plan.finalQuestionnaireRequestedAt !== null &&
      lastResponse !== null &&
      lastResponse.submittedAt >= plan.finalQuestionnaireRequestedAt;
    return planView(plan, sessions, answered, now, locale);
  }

  async listForPatient(
    actor: AuthPrincipal,
    patientId: string,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<PlanView[]> {
    await this.access.assertCanAccess(actor, patientId);
    const plans = await this.prisma.treatmentPlan.findMany({
      where: { patientId },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'plan.list',
      entity: 'TreatmentPlan',
      subjectUserId: patientId,
      ip: ctx.ip,
    });
    const now = this.clock.now();
    return Promise.all(plans.map((p) => this.view(p.id, now, locale)));
  }

  async detail(
    actor: AuthPrincipal,
    planId: string,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<BoPlanDetail> {
    const plan = await this.findPlan(actor, planId);
    const [base, sessions, responses, overrides] = await Promise.all([
      this.view(planId, undefined, locale),
      this.prisma.scheduledSession.findMany({
        where: { planPhase: { planId } },
        include: {
          ...sessionInclude,
          feedback: { include: { attachments: { where: { status: 'READY' } } } },
        },
        orderBy: { scheduledAt: 'asc' },
      }),
      this.prisma.questionnaireResponse.findMany({
        where: { planId },
        include: { questionnaire: true },
        orderBy: { submittedAt: 'asc' },
      }),
      this.prisma.planExerciseOverride.findMany({ where: { planPhase: { planId } } }),
    ]);
    await this.log(actor, 'plan.read', planId, plan.patientId, ctx);
    const views = sessions.map((s) => sessionView(s, locale));
    const feedback = await Promise.all(
      sessions.flatMap((s, i) =>
        s.feedback
          ? [
              (async () => ({
                sessionId: s.id,
                localDate: views[i]!.localDate,
                treatmentName: views[i]!.treatment.name,
                rating: s.feedback!.rating,
                hasDoubt: s.feedback!.hasDoubt,
                comment: s.feedback!.comment,
                attachments: await Promise.all(
                  s.feedback!.attachments.map(async (asset) => ({
                    id: asset.id,
                    // Els adjunts només poden ser fotos o vídeos (MediaService no admet SUBTITLE fora del catàleg).
                    kind: asset.kind as AttachmentView['kind'],
                    mimeType: asset.mimeType,
                    url: await this.storage.readUrl(asset.key),
                  })),
                ),
              }))(),
            ]
          : [],
      ),
    );
    return {
      ...base,
      sessions: views,
      feedback,
      finalResponses: responses.map((r) => ({
        id: r.id,
        planId: r.planId,
        submittedAt: r.submittedAt.toISOString(),
        questions: (r.questionnaire.questions as unknown as QuestionTemplate[]).map((q) =>
          resolveQuestion(q, locale),
        ),
        answers: r.answers as Record<string, number | boolean | string>,
      })),
      // Càrrega ajustada per exercici, per a l'editor del pla.
      overrides: overrides.map((o) => ({
        phaseId: o.planPhaseId,
        exerciseId: o.exerciseId,
        load: o.load as Record<string, number>,
      })),
    };
  }
}
