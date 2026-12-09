import { HttpStatus, Injectable } from '@nestjs/common';
import {
  alertTypeForFeedback,
  ApiErrorCode,
  type CatalogExercise,
  type ExerciseLoad,
  FEEDBACK_MAX_ATTACHMENTS,
  type FeedbackAttachmentsResult,
  type FeedbackResult,
  type Locale,
  type MediaAssetView,
  type MediaKind,
  type MediaUploadResponse,
  type MeSummary,
  OFFLINE_FUTURE_DAYS,
  OFFLINE_PAST_DAYS,
  type OfflineBundle,
  type OfflinePhase,
  type PlanSessionDetail,
  type PlanSessionView,
  type PlanView,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { CatalogService, EXERCISE_MEDIA_INCLUDE } from '../catalog/catalog.service';
import { MediaService } from '../storage/media.service';
import { UploadLimitsService } from '../storage/upload-limits.service';
import { ApiException, type ErrorText } from '../common/api-exception';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { AlertsService } from './alerts.service';
import { Clock } from '../jobs/clock';
import type { CompleteSessionDto, FeedbackDto } from './dto/plans.dto';
import { addLocalDays, atLocal, localDateOf } from './local-time';
import { sessionInclude, sessionView } from './plan-views';
import { PlansService } from './plans.service';
import { QuestionnairesService } from './questionnaires.service';

const notFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Sessió no trobada',
    es: 'Sesión no encontrada',
    en: 'Session not found',
  });

const unavailable = (message: ErrorText): ApiException =>
  new ApiException(HttpStatus.CONFLICT, ApiErrorCode.SESSION_NOT_AVAILABLE, message);

const MAX_RANGE_DAYS = 93;

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Opcions de la cua sense connexió (ADR-046). */
export interface OfflineOptions {
  /** Quan es va fer al dispositiu (ja limitat a «ara» com a màxim). */
  at: Date;
  /** Quan es va obrir la sessió al dispositiu. */
  startedAt?: Date;
}

/** Plans i sessions del pacient (RF-03, RF-07, RF-08, RF-10). */
@Injectable()
export class PatientSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly plans: PlansService,
    private readonly alerts: AlertsService,
    private readonly questionnaires: QuestionnairesService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly media: MediaService,
    private readonly limits: UploadLimitsService,
  ) {}

  private async session(patientId: string, sessionId: string) {
    const session = await this.prisma.scheduledSession
      .findFirst({
        where: { id: sessionId, patientId },
        include: { ...sessionInclude, planPhase: { include: { treatment: true, plan: true } } },
      })
      .catch(() => null);
    if (!session) throw notFound();
    return session;
  }

  async activePlans(patientId: string, locale: Locale = 'ca'): Promise<PlanView[]> {
    const plans = await this.prisma.treatmentPlan.findMany({
      where: { patientId, status: { in: ['ACTIVE', 'PAUSED'] } },
      orderBy: { startDate: 'asc' },
      select: { id: true },
    });
    const now = this.clock.now();
    return Promise.all(plans.map((plan) => this.plans.view(plan.id, now, locale)));
  }

  async plan(patientId: string, planId: string, locale: Locale = 'ca'): Promise<PlanView> {
    const plan = await this.prisma.treatmentPlan
      .findFirst({ where: { id: planId, patientId } })
      .catch(() => null);
    if (!plan)
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Pla no trobat',
        es: 'Plan no encontrado',
        en: 'Plan not found',
      });
    return this.plans.view(planId, undefined, locale);
  }

  /** Sessions entre dues dates locals (incloses), per al calendari. */
  async sessions(
    patientId: string,
    from: string,
    to: string,
    locale: Locale = 'ca',
  ): Promise<PlanSessionView[]> {
    if (to < from || addLocalDays(from, MAX_RANGE_DAYS) < to) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: `Interval no vàlid (màxim ${MAX_RANGE_DAYS} dies)`,
        es: `Intervalo no válido (máximo ${MAX_RANGE_DAYS} días)`,
        en: `Invalid range (${MAX_RANGE_DAYS} days at most)`,
      });
    }
    const sessions = await this.prisma.scheduledSession.findMany({
      where: {
        patientId,
        scheduledAt: { gte: atLocal(from, '00:00'), lt: atLocal(addLocalDays(to, 1), '00:00') },
      },
      include: sessionInclude,
      orderBy: { scheduledAt: 'asc' },
    });
    return sessions.map((s) => sessionView(s, locale));
  }

  /** Pantalla d'inici (RF-03): les sessions d'avui, la següent, el progrés i els qüestionaris. */
  async summary(patientId: string, locale: Locale = 'ca'): Promise<MeSummary> {
    const now = this.clock.now();
    const today = localDateOf(now);
    const [todaySessions, next, plans, pendingQuestionnaires] = await Promise.all([
      this.sessions(patientId, today, today, locale),
      this.prisma.scheduledSession.findFirst({
        where: {
          patientId,
          status: 'PENDING',
          scheduledAt: { gte: atLocal(addLocalDays(today, 1), '00:00') },
        },
        include: sessionInclude,
        orderBy: { scheduledAt: 'asc' },
      }),
      this.activePlans(patientId, locale),
      this.questionnaires.pending(patientId, locale),
    ]);
    return {
      today: todaySessions.filter((s) => s.status !== 'SKIPPED'),
      next: next ? sessionView(next, locale) : null,
      plans,
      pendingQuestionnaires,
    };
  }

  /** Exercicis publicats d'una fase amb la càrrega ajustada per al pacient (RF-07, RF-BO-2). */
  private async phaseExercises(
    phase: { id: string; treatmentId: string },
    locale: Locale = 'ca',
  ): Promise<CatalogExercise[]> {
    const [links, overrides] = await Promise.all([
      this.prisma.treatmentExercise.findMany({
        where: { treatmentId: phase.treatmentId, exercise: { status: 'PUBLISHED' } },
        include: { exercise: { include: EXERCISE_MEDIA_INCLUDE } },
        orderBy: { order: 'asc' },
      }),
      this.prisma.planExerciseOverride.findMany({ where: { planPhaseId: phase.id } }),
    ]);
    const loadFor = new Map(overrides.map((o) => [o.exerciseId, o.load as ExerciseLoad]));
    return Promise.all(
      links.map(async ({ exercise }) => {
        const view = await this.catalog.exerciseView(exercise, locale);
        return { ...view, load: { ...view.load, ...loadFor.get(exercise.id) } };
      }),
    );
  }

  /** Exercicis de la sessió amb la càrrega ajustada per al pacient (RF-07, RF-BO-2). */
  async detail(
    patientId: string,
    sessionId: string,
    locale: Locale = 'ca',
  ): Promise<PlanSessionDetail> {
    const session = await this.session(patientId, sessionId);
    const phase = session.planPhase;
    const [phaseExercises, logs] = await Promise.all([
      this.phaseExercises(phase, locale),
      this.prisma.sessionExerciseLog.findMany({ where: { sessionId } }),
    ]);
    const doneFor = new Map(logs.map((l) => [l.exerciseId, l.done]));
    const exercises = phaseExercises.map((exercise) => ({
      ...exercise,
      done: doneFor.get(exercise.id) ?? false,
    }));
    const base = sessionView(session, locale);
    return {
      ...base,
      treatment: { ...base.treatment, pathology: resolveText(phase.treatment.pathology, locale) },
      exercises,
    };
  }

  /**
   * Paquet sense connexió (ADR-045): els plans, les sessions del mes anterior als dos següents i els
   * exercicis de cada fase, perquè la app pugui mostrar l'inici, el calendari i les sessions sense xarxa.
   */
  async offlineBundle(patientId: string, locale: Locale = 'ca'): Promise<OfflineBundle> {
    const now = this.clock.now();
    const today = localDateOf(now);
    const from = addLocalDays(today, -OFFLINE_PAST_DAYS);
    const to = addLocalDays(today, OFFLINE_FUTURE_DAYS);
    const [plans, sessions, pendingQuestionnaires, phases, imageBytes, videoBytes] =
      await Promise.all([
        this.activePlans(patientId, locale),
        this.sessions(patientId, from, to, locale),
        this.questionnaires.pending(patientId, locale),
        this.prisma.planPhase.findMany({
          where: { plan: { patientId, status: { in: ['ACTIVE', 'PAUSED'] } } },
          include: { treatment: true },
          orderBy: [{ planId: 'asc' }, { order: 'asc' }],
        }),
        this.limits.maxBytes('FEEDBACK', 'IMAGE'),
        this.limits.maxBytes('FEEDBACK', 'VIDEO'),
      ]);
    const offlinePhases: OfflinePhase[] = await Promise.all(
      phases.map(async (phase) => ({
        planId: phase.planId,
        phaseOrder: phase.order,
        pathology: resolveText(phase.treatment.pathology, locale),
        exercises: await this.phaseExercises(phase, locale),
      })),
    );
    return {
      generatedAt: now.toISOString(),
      from,
      to,
      plans,
      sessions,
      phases: offlinePhases,
      pendingQuestionnaires,
      uploadLimits: { imageBytes, videoBytes },
    };
  }

  /**
   * Es pot fer una sessió del pla actiu que toca avui o abans i encara està pendent. Des de la cua sense
   * connexió (ADR-046), també una que el job de la nit ha marcat com a perduda si es va fer el mateix dia.
   */
  private assertCanDo(
    session: Awaited<ReturnType<PatientSessionsService['session']>>,
    offline?: OfflineOptions,
  ): void {
    const at = offline?.at ?? this.clock.now();
    if (session.planPhase.plan.status !== 'ACTIVE')
      throw unavailable({
        ca: 'El pla no està actiu',
        es: 'El plan no está activo',
        en: 'The plan is not active',
      });
    const doneOnTheDay =
      offline !== undefined &&
      session.status === 'MISSED' &&
      localDateOf(at) === localDateOf(session.scheduledAt);
    if (session.status !== 'PENDING' && !doneOnTheDay) {
      throw unavailable({
        ca: 'Aquesta sessió ja no es pot fer',
        es: 'Esta sesión ya no se puede hacer',
        en: 'This session can no longer be done',
      });
    }
    if (localDateOf(session.scheduledAt) > localDateOf(at)) {
      throw unavailable({
        ca: 'Aquesta sessió encara no toca',
        es: 'Todavía no toca hacer esta sesión',
        en: 'This session is not due yet',
      });
    }
  }

  async start(patientId: string, sessionId: string): Promise<PlanSessionView> {
    const session = await this.session(patientId, sessionId);
    this.assertCanDo(session);
    if (!session.startedAt) {
      await this.prisma.scheduledSession.update({
        where: { id: sessionId },
        data: { startedAt: this.clock.now() },
      });
    }
    return sessionView(await this.session(patientId, sessionId));
  }

  /**
   * Sessió feta: es desen els exercicis marcats. Pot fer passar de fase (regla automàtica) o, si era
   * l'última sessió del pla, demanar el qüestionari final.
   */
  async complete(
    patientId: string,
    sessionId: string,
    dto: CompleteSessionDto,
    ctx: RequestContext,
    offline?: OfflineOptions,
  ): Promise<PlanSessionView> {
    const session = await this.session(patientId, sessionId);
    if (session.status === 'DONE') return sessionView(session);
    this.assertCanDo(session, offline);
    const now = this.clock.now();
    const completedAt = offline?.at ?? now;
    const startedAt =
      session.startedAt ??
      (offline?.startedAt && offline.startedAt <= completedAt ? offline.startedAt : completedAt);
    const phase = session.planPhase;
    const valid = new Set(
      (
        await this.prisma.treatmentExercise.findMany({
          where: { treatmentId: phase.treatmentId },
          select: { exerciseId: true },
        })
      ).map((e) => e.exerciseId),
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.scheduledSession.update({
        where: { id: sessionId },
        data: { status: 'DONE', completedAt, startedAt },
      });
      for (const item of dto.exercises.filter((e) => valid.has(e.id))) {
        await tx.sessionExerciseLog.upsert({
          where: { sessionId_exerciseId: { sessionId, exerciseId: item.id } },
          update: { done: item.done },
          create: { sessionId, exerciseId: item.id, done: item.done },
        });
      }
    });
    await this.audit.recordSafely({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'session.complete',
      entity: 'ScheduledSession',
      entityId: sessionId,
      subjectUserId: patientId,
      ip: ctx.ip,
      metadata: offline
        ? {
            offline: true,
            occurredAt: completedAt.toISOString(),
            wasMissed: session.status === 'MISSED',
          }
        : undefined,
    });

    // Pas de fase automàtic en fer N sessions de la fase (RF-BO-2).
    if (phase.advanceAfterSessions && !phase.completedAt) {
      const done = await this.prisma.scheduledSession.count({
        where: { planPhaseId: phase.id, status: 'DONE' },
      });
      if (done >= phase.advanceAfterSessions) await this.plans.advancePlan(phase.planId, now);
    }
    // Era l'última: final del pla.
    const remaining = await this.prisma.scheduledSession.count({
      where: { planPhase: { planId: phase.planId }, status: 'PENDING' },
    });
    if (remaining === 0) await this.plans.requestFinalQuestionnaire(phase.planId, now);

    return sessionView(await this.session(patientId, sessionId));
  }

  /**
   * Feedback de la sessió (RF-08). Idempotent per id. Una valoració ≤ 4 o un dubte creen una alerta per
   * al fisioterapeuta assignat (ADR-032).
   */
  async feedback(
    patientId: string,
    sessionId: string,
    dto: FeedbackDto,
    ctx: RequestContext,
    offline?: OfflineOptions,
  ): Promise<FeedbackResult> {
    const session = await this.session(patientId, sessionId);
    if (session.feedback) return this.repeatedFeedback(session.feedback.id, dto);
    if (session.status !== 'DONE')
      throw unavailable({
        ca: 'Primer cal acabar la sessió',
        es: 'Primero tienes que terminar la sesión',
        en: 'You need to finish the session first',
      });
    const attachmentIds = await this.validAttachments(
      patientId,
      sessionId,
      dto.attachmentIds ?? [],
    );

    const type = alertTypeForFeedback(dto.rating, dto.hasDoubt);
    try {
      await this.saveFeedback(patientId, sessionId, dto, ctx, {
        type,
        view: sessionView(session),
        attachmentIds,
        createdAt: offline?.at,
      });
    } catch (error) {
      // Dos enviaments alhora (o un id repetit): el segon troba la valoració del primer.
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.prisma.sessionFeedback.findUnique({ where: { sessionId } });
      if (!existing) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
          ca: 'Aquest identificador de valoració ja està fet servir',
          es: 'Este identificador de valoración ya está en uso',
          en: 'This rating ID is already in use',
        });
      }
      return this.repeatedFeedback(existing.id, dto);
    }
    return { id: dto.id, rating: dto.rating, hasDoubt: dto.hasDoubt, alerted: type !== null };
  }

  /** La mateixa valoració (mateix id) dona el resultat anterior; una altra, un 409 (ADR-032). */
  private async repeatedFeedback(existingId: string, dto: FeedbackDto): Promise<FeedbackResult> {
    if (existingId !== dto.id)
      throw unavailable({
        ca: 'Aquesta sessió ja té una valoració',
        es: 'Esta sesión ya tiene una valoración',
        en: 'This session already has a rating',
      });
    const alert = await this.prisma.alert.findFirst({ where: { sourceId: dto.id } });
    return { id: dto.id, rating: dto.rating, hasDoubt: dto.hasDoubt, alerted: alert !== null };
  }

  private async saveFeedback(
    patientId: string,
    sessionId: string,
    dto: FeedbackDto,
    ctx: RequestContext,
    extra: {
      type: ReturnType<typeof alertTypeForFeedback>;
      view: PlanSessionView;
      attachmentIds: string[];
      createdAt?: Date;
    },
  ): Promise<void> {
    const { type, view, attachmentIds } = extra;
    await this.prisma.$transaction(async (tx) => {
      await tx.sessionFeedback.create({
        data: {
          id: dto.id,
          sessionId,
          rating: dto.rating,
          hasDoubt: dto.hasDoubt,
          comment: dto.comment?.trim() || null,
          createdAt: extra.createdAt,
        },
      });
      if (attachmentIds.length) {
        await tx.mediaAsset.updateMany({
          where: { id: { in: attachmentIds } },
          data: { feedbackId: dto.id },
        });
      }
      if (type) {
        await this.alerts.create(
          patientId,
          type,
          dto.id,
          {
            sessionId,
            rating: dto.rating,
            hasDoubt: dto.hasDoubt,
            comment: dto.comment?.trim() || null,
            treatment: view.treatment.name,
            localDate: view.localDate,
            attachments: attachmentIds.length,
          },
          tx,
        );
      }
      await this.audit.record(
        {
          actorId: patientId,
          actorRole: 'PATIENT',
          action: 'session.feedback',
          entity: 'SessionFeedback',
          entityId: dto.id,
          subjectUserId: patientId,
          ip: ctx.ip,
          metadata: {
            rating: dto.rating,
            hasDoubt: dto.hasDoubt,
            alert: type,
            attachments: attachmentIds.length,
          },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Adjunts de la valoració (tele-fisioteràpia asíncrona, ADR-044)
  // ---------------------------------------------------------------------------

  /**
   * Es poden adjuntar fitxers a una sessió feta: abans de valorar-la o, des de la cua sense connexió,
   * a la valoració ja enviada mentre no tingui el màxim d'adjunts (ADR-087).
   */
  private async assertCanAttach(patientId: string, sessionId: string): Promise<void> {
    const session = await this.session(patientId, sessionId);
    if (session.status !== 'DONE')
      throw unavailable({
        ca: 'Primer cal acabar la sessió',
        es: 'Primero tienes que terminar la sesión',
        en: 'You need to finish the session first',
      });
    if (!session.feedback) return;
    const attached = await this.prisma.mediaAsset.count({
      where: { feedbackId: session.feedback.id },
    });
    if (attached >= FEEDBACK_MAX_ATTACHMENTS) {
      throw unavailable({
        ca: `Aquesta valoració ja té ${FEEDBACK_MAX_ATTACHMENTS} adjunts`,
        es: `Esta valoración ya tiene ${FEEDBACK_MAX_ATTACHMENTS} adjuntos`,
        en: `This rating already has ${FEEDBACK_MAX_ATTACHMENTS} attachments`,
      });
    }
  }

  /**
   * Afegeix a la valoració de la sessió fotos o vídeos ja pujats i confirmats (ADR-087): la valoració
   * arriba primer (i l'alerta, si cal) i els fitxers, quan s'acaben de pujar. Els que ja hi són no
   * donen error (es pot repetir). Actualitza el nombre d'adjunts de l'alerta de la valoració.
   */
  async attachToFeedback(
    patientId: string,
    sessionId: string,
    feedbackId: string,
    ids: readonly string[],
    ctx: RequestContext,
  ): Promise<FeedbackAttachmentsResult> {
    const session = await this.session(patientId, sessionId);
    if (session.feedback?.id !== feedbackId) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Aquesta sessió no té aquesta valoració',
        es: 'Esta sesión no tiene esta valoración',
        en: 'This session does not have this rating',
      });
    }
    const unique = [...new Set(ids)];
    const linked = new Set(
      (
        await this.prisma.mediaAsset.findMany({
          where: { id: { in: unique }, feedbackId },
          select: { id: true },
        })
      ).map((asset) => asset.id),
    );
    const toLink = await this.validAttachments(
      patientId,
      sessionId,
      unique.filter((id) => !linked.has(id)),
    );
    const before = await this.prisma.mediaAsset.count({ where: { feedbackId } });
    const total = before + toLink.length;
    if (total > FEEDBACK_MAX_ATTACHMENTS) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: `Una valoració pot tenir com a màxim ${FEEDBACK_MAX_ATTACHMENTS} adjunts`,
          es: `Una valoración puede tener como máximo ${FEEDBACK_MAX_ATTACHMENTS} adjuntos`,
          en: `A rating can have ${FEEDBACK_MAX_ATTACHMENTS} attachments at most`,
        },
        { field: 'attachmentIds' },
      );
    }
    if (toLink.length === 0) return { feedbackId, attachments: before };
    await this.prisma.$transaction(async (tx) => {
      await tx.mediaAsset.updateMany({
        where: { id: { in: toLink }, feedbackId: null },
        data: { feedbackId },
      });
      // L'alerta de la valoració (si n'hi ha) mostra quants adjunts té.
      for (const alert of await tx.alert.findMany({ where: { sourceId: feedbackId } })) {
        const details = (alert.details ?? {}) as Prisma.JsonObject;
        await tx.alert.update({
          where: { id: alert.id },
          data: { details: { ...details, attachments: total } },
        });
      }
      await this.audit.record(
        {
          actorId: patientId,
          actorRole: 'PATIENT',
          action: 'feedback.attachments.add',
          entity: 'SessionFeedback',
          entityId: feedbackId,
          subjectUserId: patientId,
          ip: ctx.ip,
          metadata: { added: toLink.length, attachments: total },
        },
        tx,
      );
    });
    return { feedbackId, attachments: total };
  }

  async requestAttachment(
    patientId: string,
    sessionId: string,
    input: { kind: MediaKind; mimeType: string; sizeBytes: number },
  ): Promise<MediaUploadResponse> {
    await this.assertCanAttach(patientId, sessionId);
    return this.media.requestUpload({ id: patientId, role: 'PATIENT' }, input, {
      scope: 'FEEDBACK',
      folder: `feedback/${sessionId}`,
    });
  }

  async completeAttachment(
    patientId: string,
    sessionId: string,
    assetId: string,
    ctx: RequestContext,
  ): Promise<MediaAssetView> {
    await this.session(patientId, sessionId);
    return this.media.complete({ id: patientId, role: 'PATIENT' }, assetId, ctx);
  }

  /** Els adjunts són del pacient, d'aquesta sessió, confirmats i encara sense valoració. */
  private async validAttachments(
    patientId: string,
    sessionId: string,
    ids: readonly string[],
  ): Promise<string[]> {
    if (ids.length === 0) return [];
    const assets = await this.prisma.mediaAsset.findMany({ where: { id: { in: [...ids] } } });
    const ok =
      assets.length === ids.length &&
      assets.every(
        (asset) =>
          asset.scope === 'FEEDBACK' &&
          asset.status === 'READY' &&
          asset.uploadedById === patientId &&
          asset.feedbackId === null &&
          asset.key.startsWith(`feedback/${sessionId}/`),
      );
    if (!ok) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: 'Els adjunts han de ser fotos o vídeos ja pujats a aquesta sessió',
          es: 'Los adjuntos tienen que ser fotos o vídeos ya subidos a esta sesión',
          en: 'Attachments must be photos or videos already uploaded to this session',
        },
        { field: 'attachmentIds' },
      );
    }
    return assets.map((asset) => asset.id);
  }
}
