import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type BoInbox, type Locale, slaLevel } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ChatModule } from '../chat/chat.module';
import { ChatSettingsService } from '../chat/chat-settings.service';
import { ReqLocale, resolveText } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { Clock } from '../jobs/clock';
import { PrismaService } from '../prisma/prisma.service';

const patientRef = { select: { id: true, fullName: true } } as const;

/**
 * Safata de treball del fisioterapeuta (RF-BO-1, ADR-060): el que espera una acció seva. Converses sense
 * resposta amb el semàfor del SLA (de la més antiga a la més nova), alertes obertes, tele-consultes per
 * confirmar i qüestionaris finals pendents de decisió. Només els pacients assignats (l'administració,
 * tots).
 */
@Injectable()
export class InboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly chatSettings: ChatSettingsService,
    private readonly clock: Clock,
  ) {}

  async inbox(principal: AuthPrincipal, locale: Locale): Promise<BoInbox> {
    const visible = this.access.visiblePatients(principal);
    const now = this.clock.now();
    const { slaHours } = await this.chatSettings.get();
    const [conversations, alerts, teleconsultations, plans] = await Promise.all([
      this.prisma.conversation.findMany({
        where: { waitingSince: { not: null }, patient: visible },
        include: { patient: patientRef },
        orderBy: { waitingSince: 'asc' },
      }),
      this.prisma.alert.findMany({
        where: { status: 'OPEN', patient: visible },
        include: { patient: patientRef },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.teleconsultation.findMany({
        where: { status: 'REQUESTED', patient: visible },
        include: { patient: patientRef },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.treatmentPlan.findMany({
        where: { status: 'ACTIVE', finalQuestionnaireRequestedAt: { not: null }, patient: visible },
        include: {
          patient: patientRef,
          phases: { include: { treatment: true }, orderBy: { order: 'desc' }, take: 1 },
          questionnaireResponses: { orderBy: { submittedAt: 'desc' }, take: 1 },
        },
      }),
    ]);
    return {
      slaHours,
      conversations: conversations.map((c) => ({
        conversationId: c.id,
        patient: c.patient,
        waitingSince: c.waitingSince!.toISOString(),
        hoursWaiting: Math.floor((now.getTime() - c.waitingSince!.getTime()) / 3_600_000),
        level: slaLevel(c.waitingSince!, now, slaHours),
      })),
      alerts: alerts.map((a) => ({
        id: a.id,
        type: a.type,
        createdAt: a.createdAt.toISOString(),
        patient: a.patient,
      })),
      teleconsultations: teleconsultations.map((t) => ({
        id: t.id,
        status: t.status,
        createdAt: t.createdAt.toISOString(),
        patient: t.patient,
      })),
      // Respost després de demanar-lo i encara sense una decisió posterior.
      decisions: plans
        .filter((plan) => {
          const response = plan.questionnaireResponses[0];
          return (
            response !== undefined &&
            response.submittedAt >= plan.finalQuestionnaireRequestedAt! &&
            (!plan.decidedAt || plan.decidedAt < response.submittedAt)
          );
        })
        .map((plan) => ({
          planId: plan.id,
          patient: plan.patient,
          treatmentName: resolveText(plan.phases[0]?.treatment.name ?? {}, locale),
          submittedAt: plan.questionnaireResponses[0]!.submittedAt.toISOString(),
        }))
        .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)),
    };
  }
}

@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo/inbox')
export class InboxController {
  constructor(
    private readonly inbox: InboxService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async get(
    @CurrentUser() principal: AuthPrincipal,
    @ReqLocale() locale: Locale,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoInbox> {
    const inbox = await this.inbox.inbox(principal, locale);
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'inbox.read',
      entity: 'Inbox',
      ip: ctx.ip,
    });
    return inbox;
  }
}

@Module({
  imports: [BackofficeModule, ChatModule],
  controllers: [InboxController],
  providers: [InboxService],
})
export class InboxModule {}
