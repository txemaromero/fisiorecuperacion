import { Injectable, Logger } from '@nestjs/common';
import type { DevicePlatform } from '@e-rehab/shared';

/** Avís push. Mai porta dades de salut: es veu a la pantalla bloquejada i passa per Google o Apple. */
export interface PushMessage {
  title: string;
  body: string;
  /** Ruta de l'app que s'obre en tocar-lo. */
  route: string;
}

export interface PushDelivery {
  userId: string;
  targets: { platform: DevicePlatform; token: string }[];
  message: PushMessage;
}

/** Resultat d'un enviament: els tokens que el proveïdor dona per invàlids (s'esborren). */
export interface PushResult {
  invalidTokens: string[];
}

const DELIVERED: PushResult = { invalidTokens: [] };

/**
 * Adaptador de push (ADR-049). La implementació depèn de `PUSH_DRIVER`: `fcm` per a l'enviament real
 * a Android i iOS (ADR-072).
 */
export abstract class PushSender {
  abstract send(delivery: PushDelivery): Promise<PushResult>;
}

/** Per defecte (desenvolupament): no s'envia res. */
export class NoopPushSender extends PushSender {
  async send(): Promise<PushResult> {
    // Sense proveïdor de push configurat.
    return DELIVERED;
  }
}

/** Desenvolupament: els avisos surten al log de l'API. */
export class ConsolePushSender extends PushSender {
  private readonly logger = new Logger('Push');

  async send({ userId, targets, message }: PushDelivery): Promise<PushResult> {
    this.logger.log(
      `Per a ${userId} (${targets.length} dispositius): ${message.title} — ${message.body} → ${message.route}`,
    );
    return DELIVERED;
  }
}

/** Tests: els avisos es guarden en memòria. */
@Injectable()
export class MemoryPushSender extends PushSender {
  readonly sent: (PushDelivery & { sentAt: Date })[] = [];

  /** Tokens que el test vol que es tractin com a invàlids. */
  readonly invalid = new Set<string>();

  async send(delivery: PushDelivery): Promise<PushResult> {
    this.sent.push({ ...delivery, sentAt: new Date() });
    return {
      invalidTokens: delivery.targets.map((t) => t.token).filter((t) => this.invalid.has(t)),
    };
  }

  /** Avisos enviats a un usuari, del més recent al més antic. */
  to(userId: string): (PushDelivery & { sentAt: Date })[] {
    return this.sent.filter((d) => d.userId === userId).reverse();
  }

  clear(): void {
    this.sent.length = 0;
    this.invalid.clear();
  }
}
