import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';

type RevocationListener = (userId: string) => void;

/**
 * Comptes que han deixat de poder entrar (supressió, ADR-055; bloqueig, canvi de rol o del TOTP, ADR-062):
 * els access tokens emesos abans d'aquell moment deixen de valer a l'instant, sense esperar que caduquin.
 * Els emesos després (p. ex., en tornar a entrar després d'un desbloqueig) sí que valen.
 *
 * Es guarden a la BD (`AccessRevocation`, ADR-066) i en memòria: cada instància de l'API hi llegeix les
 * revocacions recents cada `REVOCATION_SYNC_SECONDS`, de manera que la comprovació de cada petició no
 * fa cap consulta. Passat el temps de vida d'un access token, la revocació ja no cal i s'esborra.
 */
@Injectable()
export class RevokedAccessService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RevokedAccessService.name);
  /** Usuari → moment de la revocació (ms). */
  private readonly revoked = new Map<string, number>();
  private readonly listeners = new Set<RevocationListener>();
  private readonly ttlMs: number;
  private readonly syncMs: number;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }) * 1000;
    this.syncMs = config.get('REVOCATION_SYNC_SECONDS', { infer: true }) * 1000;
  }

  async onModuleInit(): Promise<void> {
    await this.sync();
    if (this.syncMs <= 0) return;
    this.timer = setInterval(() => {
      this.sync().catch((error: unknown) => {
        this.logger.warn(`No s'han pogut llegir les revocacions: ${(error as Error).message}`);
      });
    }, this.syncMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async revoke(userId: string): Promise<void> {
    const revokedAt = new Date();
    await this.prisma.accessRevocation.upsert({
      where: { userId },
      create: { userId, revokedAt },
      update: { revokedAt },
    });
    this.remember(userId, revokedAt.getTime());
  }

  /** Avís quan es revoca un usuari (aquí o, en sincronitzar, en una altra instància). */
  onRevoke(listener: RevocationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** El token (emès a `issuedAt`, en segons) és anterior a una revocació encara vigent. */
  isRevoked(userId: string, issuedAt?: number): boolean {
    const at = this.revoked.get(userId);
    if (at === undefined) return false;
    if (at + this.ttlMs < Date.now()) {
      this.revoked.delete(userId);
      return false;
    }
    return issuedAt === undefined || issuedAt * 1000 <= at;
  }

  /** Incorpora les revocacions recents de la BD (també les d'altres instàncies) i esborra les velles. */
  async sync(): Promise<void> {
    const since = new Date(Date.now() - this.ttlMs);
    const rows = await this.prisma.accessRevocation.findMany({
      where: { revokedAt: { gt: since } },
      select: { userId: true, revokedAt: true },
    });
    for (const row of rows) this.remember(row.userId, row.revokedAt.getTime());
    await this.prisma.accessRevocation.deleteMany({ where: { revokedAt: { lte: since } } });
  }

  private remember(userId: string, at: number): void {
    const known = this.revoked.get(userId);
    if (known !== undefined && known >= at) return;
    this.revoked.set(userId, at);
    for (const listener of this.listeners) {
      try {
        listener(userId);
      } catch (error) {
        this.logger.warn(`Avís de revocació fallit: ${(error as Error).message}`);
      }
    }
  }
}
