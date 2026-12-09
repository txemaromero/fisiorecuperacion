import { Controller, Get, HttpStatus, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiErrorCode, type BoMetrics } from '@e-rehab/shared';
import { IsOptional, Matches } from 'class-validator';
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics.module';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ChatModule } from '../chat/chat.module';
import { ChatSettingsService } from '../chat/chat-settings.service';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import { Clock } from '../jobs/clock';
import { addLocalDays, atLocal, localDateOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { chatResponseStats } from './chat-response';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;
/** Una espera pot haver començat abans del període: es mira fins a 60 dies enrere. */
const CHAT_LOOKBACK_MS = 60 * 86_400_000;

export class MetricsQueryDto {
  @IsOptional()
  @Matches(DATE)
  from?: string;

  @IsOptional()
  @Matches(DATE)
  to?: string;
}

const round = (value: number, decimals = 2) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/**
 * Mètriques del backoffice (RF-BO-8, ADR-064). El fisioterapeuta veu les dels seus pacients;
 * l'administració, les de tots. Els dies són en hora local (Europe/Madrid).
 */
@Injectable()
export class MetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly chatSettings: ChatSettingsService,
    private readonly clock: Clock,
    private readonly analytics: AnalyticsService,
  ) {}

  period(query: MetricsQueryDto): { from: string; to: string } {
    const today = localDateOf(this.clock.now());
    const to = query.to ?? today;
    const from = query.from ?? addLocalDays(to, -(DEFAULT_DAYS - 1));
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (Number.isNaN(days) || days < 0 || days >= MAX_DAYS) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: 'El període no és vàlid (com a màxim, un any)',
          es: 'El periodo no es válido (como máximo, un año)',
          en: 'The period is not valid (one year at most)',
        },
        { fields: ['from', 'to'] },
      );
    }
    return { from, to };
  }

  async metrics(principal: AuthPrincipal, query: MetricsQueryDto): Promise<BoMetrics> {
    const { from, to } = this.period(query);
    const start = atLocal(from, '00:00');
    const end = atLocal(addLocalDays(to, 1), '00:00');
    const inPeriod = { gte: start, lt: end };
    const visible = this.access.visiblePatients(principal);
    const patient = { patient: visible };
    const { slaHours } = await this.chatSettings.get();

    const [total, sessions, feedback, messages, teleconsultations, alerts, escalations, usage] =
      await Promise.all([
        this.prisma.user.count({ where: visible }),
        this.prisma.scheduledSession.findMany({
          where: { ...patient, scheduledAt: inPeriod, status: { not: 'SKIPPED' } },
          select: { patientId: true, scheduledAt: true, status: true, completedAt: true },
        }),
        this.prisma.sessionFeedback.findMany({
          where: { createdAt: inPeriod, session: patient },
          select: { rating: true },
        }),
        this.prisma.message.findMany({
          where: {
            conversation: patient,
            sentAt: { gte: new Date(start.getTime() - CHAT_LOOKBACK_MS), lt: end },
          },
          select: {
            conversationId: true,
            fromStaff: true,
            senderId: true,
            kind: true,
            sentAt: true,
            conversation: { select: { patientId: true } },
          },
          orderBy: [{ conversationId: 'asc' }, { sentAt: 'asc' }],
        }),
        this.prisma.teleconsultation.groupBy({
          by: ['status'],
          where: { ...patient, createdAt: inPeriod },
          _count: { _all: true },
        }),
        this.prisma.alert.groupBy({
          by: ['type'],
          where: { ...patient, createdAt: inPeriod },
          _count: { _all: true },
        }),
        this.prisma.alert.count({
          where: { ...patient, resolvedAt: inPeriod, resolutionAction: 'IN_PERSON_REFERRAL' },
        }),
        this.analytics.usage(visible, from, to),
      ]);

    const completed = sessions.filter((s) => s.status === 'DONE').length;
    const missed = sessions.filter((s) => s.status === 'MISSED').length;
    // Actius: algun moviment dins del període (una sessió feta o un missatge seu).
    const active = new Set<string>([
      ...sessions.filter((s) => s.status === 'DONE').map((s) => s.patientId),
      ...messages
        .filter((m) => !m.fromStaff && m.kind !== 'SYSTEM' && m.sentAt >= start)
        .map((m) => m.conversation.patientId),
    ]);
    const chat = chatResponseStats(messages, start, end);
    const answered = chat.responseMinutes.length;
    const withinSla = chat.responseMinutes.filter((m) => m <= slaHours * 60).length;

    const daily = new Map<string, { completed: number; missed: number }>();
    for (let day = from; day <= to; day = addLocalDays(day, 1)) {
      daily.set(day, { completed: 0, missed: 0 });
    }
    for (const session of sessions) {
      const entry = daily.get(localDateOf(session.scheduledAt));
      if (!entry) continue;
      if (session.status === 'DONE') entry.completed++;
      if (session.status === 'MISSED') entry.missed++;
    }

    const ratingSum = feedback.reduce((sum, f) => sum + f.rating, 0);
    return {
      from,
      to,
      scope: principal.role === 'ADMIN' ? 'ALL' : 'OWN',
      patients: { total, active: active.size },
      sessions: {
        scheduled: sessions.length,
        completed,
        missed,
        adherence: completed + missed === 0 ? null : round(completed / (completed + missed), 4),
      },
      ratings: {
        count: feedback.length,
        average: feedback.length === 0 ? null : round(ratingSum / feedback.length, 1),
      },
      chat: {
        answered,
        waiting: chat.waiting,
        meanFirstResponseMinutes:
          answered === 0
            ? null
            : Math.round(chat.responseMinutes.reduce((a, b) => a + b, 0) / answered),
        withinSlaPercent: answered === 0 ? null : round((withinSla / answered) * 100, 1),
        slaHours,
      },
      teleconsultations: {
        REQUESTED: 0,
        SCHEDULED: 0,
        COMPLETED: 0,
        CANCELLED: 0,
        NO_SHOW: 0,
        ...Object.fromEntries(teleconsultations.map((t) => [t.status, t._count._all])),
      },
      alerts: {
        LOW_RATING: 0,
        DOUBT: 0,
        SLA_BREACH: 0,
        MISSED_SESSIONS: 0,
        ...Object.fromEntries(alerts.map((a) => [a.type, a._count._all])),
      },
      escalations,
      daily: [...daily].map(([date, counts]) => ({ date, ...counts })),
      usage,
    };
  }
}

@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo/metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async get(
    @Query() query: MetricsQueryDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoMetrics> {
    const metrics = await this.metrics.metrics(principal, query);
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'metrics.read',
      entity: 'Metrics',
      ip: ctx.ip,
      metadata: { from: metrics.from, to: metrics.to, scope: metrics.scope },
    });
    return metrics;
  }
}

@Module({
  imports: [BackofficeModule, ChatModule, AnalyticsModule],
  controllers: [MetricsController],
  providers: [MetricsService],
})
export class MetricsModule {}
