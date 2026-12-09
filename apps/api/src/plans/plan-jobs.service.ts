import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { APP_TIMEZONE } from '@e-rehab/shared';
import type { Env } from '../config/env';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { PushMessages } from '../push/push-messages';
import { PushService } from '../push/push.service';
import { AlertsService } from './alerts.service';
import { Clock } from '../jobs/clock';
import { JobRunner } from '../jobs/job-runner.service';
import { fromDateColumn, localDateOf, startOfLocalDay, toDateColumn } from './local-time';
import { PlansService } from './plans.service';

/** Sessions perdudes seguides que generen una alerta. */
export const MISSED_IN_A_ROW = 3;

export interface NightlyResult {
  missed: number;
  alerts: number;
  finalQuestionnaires: number;
}

/**
 * Tasques nocturnes dels plans (ADR-031). Cada tasca rep l'instant actual, de manera que els tests
 * les poden executar amb un rellotge simulat. La taula JobRun evita que s'executin dues vegades el
 * mateix dia si hi ha diverses instàncies de l'API.
 */
@Injectable()
export class PlanJobsService {
  private readonly logger = new Logger(PlanJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlansService,
    private readonly alerts: AlertsService,
    private readonly mailer: Mailer,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly runner: JobRunner,
    private readonly push: PushService,
  ) {}

  // Cada hora de 00:15 a 05:15: la clau és el dia, així que només la primera fa la feina; les altres
  // la reprenen si ha quedat a mitges en una instància que s'ha aturat (ADR-085).
  @Cron('15 0-5 * * *', { name: 'plans-nightly', timeZone: APP_TIMEZONE })
  async scheduled(): Promise<void> {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const now = this.clock.now();
    await this.runOnce('plans-nightly', localDateOf(now), () => this.nightly(now));
  }

  /** Executa `job` només si ningú no l'ha executat abans amb la mateixa clau (JobRunner). */
  runOnce<T>(name: string, runKey: string, job: () => Promise<T>): Promise<T | null> {
    return this.runner.runOnce(name, runKey, job);
  }

  async nightly(now: Date): Promise<NightlyResult> {
    const { missed, alerts } = await this.markMissed(now);
    const finalQuestionnaires = await this.requestFinalQuestionnaires(now);
    return { missed, alerts, finalQuestionnaires };
  }

  /**
   * Les sessions pendents d'abans d'avui passen a MISSED. Si un pacient arriba a tres perdudes seguides,
   * s'avisa el fisioterapeuta (una sola alerta per ratxa) i s'envia un correu amable al pacient.
   */
  async markMissed(now: Date): Promise<{ missed: number; alerts: number }> {
    const today = startOfLocalDay(now);
    const overdue = await this.prisma.scheduledSession.findMany({
      where: { status: 'PENDING', scheduledAt: { lt: today } },
      select: { id: true, patientId: true },
    });
    if (overdue.length === 0) return { missed: 0, alerts: 0 };
    await this.prisma.scheduledSession.updateMany({
      where: { id: { in: overdue.map((s) => s.id) } },
      data: { status: 'MISSED' },
    });

    const newlyByPatient = new Map<string, number>();
    for (const s of overdue)
      newlyByPatient.set(s.patientId, (newlyByPatient.get(s.patientId) ?? 0) + 1);

    let alerts = 0;
    for (const [patientId, newly] of newlyByPatient) {
      const recent = await this.prisma.scheduledSession.findMany({
        where: { patientId, status: { in: ['DONE', 'MISSED'] }, scheduledAt: { lt: today } },
        orderBy: { scheduledAt: 'desc' },
        take: MISSED_IN_A_ROW + newly,
        select: { id: true, status: true },
      });
      const firstDone = recent.findIndex((s) => s.status === 'DONE');
      const streak = firstDone === -1 ? recent.length : firstDone;
      // Només quan la ratxa arriba a 3 amb les d'aquesta nit (no cada nit que continua).
      if (streak < MISSED_IN_A_ROW || streak - newly >= MISSED_IN_A_ROW) continue;
      await this.alerts.create(patientId, 'MISSED_SESSIONS', recent[0]!.id, {
        count: streak,
        lastSessionId: recent[0]!.id,
      });
      alerts++;
      await this.notifyMissed(patientId);
    }
    return { missed: overdue.length, alerts };
  }

  private async notifyMissed(patientId: string): Promise<void> {
    const patient = await this.prisma.user.findUniqueOrThrow({ where: { id: patientId } });
    try {
      await this.mailer.send(
        MailTemplates.missedSessions(
          patient.email,
          patient.fullName,
          `${this.config.get('APP_PUBLIC_URL', { infer: true })}/tabs/inici`,
          patient.locale,
        ),
      );
    } catch (error) {
      this.logger.error('No s’ha pogut enviar el correu de sessions perdudes', error as Error);
    }
    await this.push.notify(patientId, PushMessages.missedSessions());
  }

  /** Plans actius que ja han passat la data final: es demana el qüestionari final (RF-15). */
  async requestFinalQuestionnaires(now: Date): Promise<number> {
    const plans = await this.prisma.treatmentPlan.findMany({
      where: {
        status: 'ACTIVE',
        finalQuestionnaireRequestedAt: null,
        endDate: { lt: toDateColumn(localDateOf(now)) },
      },
      select: { id: true, endDate: true },
    });
    let requested = 0;
    for (const plan of plans) {
      this.logger.debug(`Final del pla ${plan.id} (${fromDateColumn(plan.endDate)})`);
      if (await this.plans.requestFinalQuestionnaire(plan.id, now)) requested++;
    }
    return requested;
  }
}
