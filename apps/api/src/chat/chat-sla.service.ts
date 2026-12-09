import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { APP_TIMEZONE } from '@e-rehab/shared';
import type { Env } from '../config/env';
import { Clock } from '../jobs/clock';
import { JobRunner } from '../jobs/job-runner.service';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { AlertsService } from '../plans/alerts.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChatAccessService } from './chat-access.service';
import { ChatSettingsService } from './chat-settings.service';

const QUARTER_MS = 15 * 60_000;

/**
 * SLA del xat (ADR-039): cada 15 minuts, les converses que esperen resposta d'un
 * professional més enllà del SLA generen una alerta `SLA_BREACH` (una per missatge sense resposta) i un
 * correu al responsable: el fisioterapeuta assignat o, si no n'hi ha, l'administració.
 */
@Injectable()
export class ChatSlaService {
  private readonly logger = new Logger(ChatSlaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: ChatSettingsService,
    private readonly access: ChatAccessService,
    private readonly alerts: AlertsService,
    private readonly mailer: Mailer,
    private readonly runner: JobRunner,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Cron('*/15 * * * *', { name: 'chat-sla', timeZone: APP_TIMEZONE })
  async scheduled(): Promise<void> {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const now = this.clock.now();
    const slot = new Date(Math.floor(now.getTime() / QUARTER_MS) * QUARTER_MS).toISOString();
    await this.runner.runOnce('chat-sla', slot, () => this.check(now));
  }

  async check(now: Date): Promise<{ alerts: number }> {
    const { slaHours } = await this.settings.get();
    const limit = new Date(now.getTime() - slaHours * 3_600_000);
    const waiting = await this.prisma.conversation.findMany({
      where: { waitingSince: { lte: limit }, waitingMessageId: { not: null } },
      include: { patient: { select: { fullName: true } } },
    });

    let alerts = 0;
    for (const conversation of waiting) {
      const sourceId = conversation.waitingMessageId!;
      const exists = await this.prisma.alert.count({ where: { type: 'SLA_BREACH', sourceId } });
      if (exists) continue;
      const hours = Math.floor((now.getTime() - conversation.waitingSince!.getTime()) / 3_600_000);
      await this.alerts.create(conversation.patientId, 'SLA_BREACH', sourceId, {
        conversationId: conversation.id,
        waitingSince: conversation.waitingSince!.toISOString(),
        hours,
      });
      alerts++;
      await this.notify(
        conversation.id,
        conversation.patientId,
        conversation.patient.fullName,
        hours,
      );
    }
    return { alerts };
  }

  private async notify(
    conversationId: string,
    patientId: string,
    patientName: string,
    hours: number,
  ): Promise<void> {
    const physio = await this.access.physioOf(patientId);
    const recipients = physio
      ? [physio]
      : await this.prisma.user.findMany({
          where: { role: 'ADMIN', status: 'ACTIVE' },
          select: { email: true, fullName: true },
        });
    const link = `${this.config.get('BACKOFFICE_PUBLIC_URL', { infer: true })}/xat/${conversationId}`;
    for (const to of recipients) {
      try {
        await this.mailer.send(
          MailTemplates.slaBreach(to.email, to.fullName, patientName, hours, link),
        );
      } catch (error) {
        this.logger.error('No s’ha pogut enviar el correu del SLA', error as Error);
      }
    }
  }
}
