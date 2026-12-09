import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { APP_TIMEZONE } from '@e-rehab/shared';
import type { Env } from '../config/env';
import { Clock } from '../jobs/clock';
import { JobRunner } from '../jobs/job-runner.service';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { PushMessages } from '../push/push-messages';
import { PushService } from '../push/push.service';
import { teamName, whenText } from './teleconsultations.service';

const QUARTER_MS = 15 * 60_000;
/** Quant abans s'envia el recordatori (ADR-043). */
export const REMINDER_BEFORE_HOURS = 24;

/**
 * Recordatori de les tele-consultes (RF-11, ADR-043): cada 15 minuts, un correu al pacient per a les
 * que comencen dins de les 24 hores següents, una sola vegada (si es reprograma, es torna a enviar), i
 * un avís push (ADR-049). La app, a més, programa una notificació local amb l'antelació triada (ADR-048).
 */
@Injectable()
export class TeleconsultationRemindersService {
  private readonly logger = new Logger(TeleconsultationRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly runner: JobRunner,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly push: PushService,
  ) {}

  @Cron('*/15 * * * *', { name: 'teleconsultation-reminders', timeZone: APP_TIMEZONE })
  async scheduled(): Promise<void> {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const now = this.clock.now();
    const slot = new Date(Math.floor(now.getTime() / QUARTER_MS) * QUARTER_MS).toISOString();
    await this.runner.runOnce('teleconsultation-reminders', slot, () => this.sendReminders(now));
  }

  async sendReminders(now: Date): Promise<{ reminders: number }> {
    const due = await this.prisma.teleconsultation.findMany({
      where: {
        status: 'SCHEDULED',
        reminderSentAt: null,
        scheduledAt: { gt: now, lte: new Date(now.getTime() + REMINDER_BEFORE_HOURS * 3_600_000) },
      },
      include: {
        patient: { select: { email: true, fullName: true, locale: true } },
        physio: { select: { fullName: true } },
      },
    });
    const link = `${this.config.get('APP_PUBLIC_URL', { infer: true })}/tabs/tele-fisio`;
    let reminders = 0;
    for (const row of due) {
      try {
        await this.mailer.send(
          MailTemplates.teleconsultationReminder(
            row.patient.email,
            row.patient.fullName,
            whenText(row.scheduledAt!, row.patient.locale),
            teamName(row.physio, row.patient.locale),
            link,
            row.patient.locale,
          ),
        );
      } catch (error) {
        this.logger.error('No s’ha pogut enviar el recordatori', error as Error);
        continue;
      }
      await this.prisma.teleconsultation.update({
        where: { id: row.id },
        data: { reminderSentAt: now },
      });
      await this.push.notify(row.patientId, PushMessages.teleReminder());
      reminders++;
    }
    return { reminders };
  }
}
