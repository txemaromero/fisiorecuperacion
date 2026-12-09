import { Injectable, Logger } from '@nestjs/common';
import type { DevicePlatform } from '@e-rehab/shared';
import { Clock } from '../jobs/clock';
import { PrismaService } from '../prisma/prisma.service';
import type { PushBuilder } from './push-messages';
import { PushSender } from './push-sender';

/** Avisos push als dispositius d'un usuari (ADR-049). */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSender,
    private readonly clock: Clock,
  ) {}

  /**
   * Envia l'avís si l'usuari té les notificacions activades i algun dispositiu registrat. Mai falla:
   * l'avís és un complement del correu i de la app.
   */
  async notify(userId: string, build: PushBuilder): Promise<void> {
    try {
      const prefs = await this.prisma.notificationPreference.findUnique({ where: { userId } });
      if (!prefs?.notificationsEnabled) return;
      const devices = await this.prisma.deviceToken.findMany({ where: { userId } });
      if (devices.length === 0) return;
      // Els comptes suprimits no tenen dispositius; l'idioma és el de l'usuari (ADR-052).
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { locale: true, status: true },
      });
      if (!user || user.status === 'DELETED') return;
      const { invalidTokens } = await this.sender.send({
        userId,
        targets: devices.map((d) => ({ platform: d.platform, token: d.token })),
        message: build(user.locale),
      });
      // App desinstal·lada o token caducat: el proveïdor ja no l'accepta (ADR-072).
      if (invalidTokens.length > 0) {
        await this.prisma.deviceToken.deleteMany({ where: { token: { in: invalidTokens } } });
      }
    } catch (error) {
      this.logger.warn(`No s'ha pogut enviar l'avís a ${userId}: ${String(error)}`);
    }
  }

  /**
   * Registra (o actualitza) el token del dispositiu. Si el token era d'un altre dispositiu o usuari (p.
   * ex., un altre compte al mateix mòbil), passa a aquest.
   */
  async register(
    userId: string,
    deviceId: string,
    input: { platform: DevicePlatform; token: string },
  ): Promise<void> {
    const now = this.clock.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.deviceToken.deleteMany({
        where: { token: input.token, NOT: { deviceId } },
      });
      await tx.deviceToken.upsert({
        where: { deviceId },
        update: { userId, platform: input.platform, token: input.token, lastSeenAt: now },
        create: {
          userId,
          deviceId,
          platform: input.platform,
          token: input.token,
          lastSeenAt: now,
        },
      });
    });
  }

  /** En tancar la sessió o desactivar les notificacions en aquest dispositiu. */
  async unregister(userId: string, deviceId: string): Promise<void> {
    await this.prisma.deviceToken.deleteMany({ where: { userId, deviceId } });
  }
}
