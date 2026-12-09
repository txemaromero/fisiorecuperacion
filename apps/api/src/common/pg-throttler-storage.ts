import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { PrismaService } from '../prisma/prisma.service';

/** El mateix que `ThrottlerStorageRecord` de `@nestjs/throttler`. */
export interface RateLimitRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/** Cada quantes peticions d'una instància s'esborren els comptadors caducats. */
const PURGE_EVERY = 500;

interface BucketRow {
  hits: number;
  expiresAt: Date;
  blockedUntil: Date | null;
  now: Date;
}

const secondsUntil = (at: Date, now: Date) => Math.ceil((at.getTime() - now.getTime()) / 1000);

/**
 * Límit de peticions compartit entre totes les instàncies de l'API (ADR-085), a la taula UNLOGGED
 * `RateLimitBucket`. Finestra fixa de `ttl` des del primer intent; en passar el límit, bloqueig de
 * `blockDuration` (el mateix efecte que el límit en memòria de `@nestjs/throttler`). Un sol
 * `INSERT … ON CONFLICT`, atòmic, i l'hora de la BD, la mateixa per a totes les instàncies.
 * Sense temporitzadors: els comptadors caducats s'esborren de tant en tant en comptar.
 */
export class PgThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(PgThrottlerStorage.name);
  private calls = 0;

  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    _throttlerName: string,
  ): Promise<RateLimitRecord> {
    if (++this.calls % PURGE_EVERY === 0) void this.purge();
    const block = Math.max(0, blockDuration);
    // Totes les expressions del SET veuen la fila d'abans: «fresh» = la finestra o el bloqueig han
    // caducat i es torna a començar.
    const [row] = await this.prisma.$queryRaw<BucketRow[]>`
      INSERT INTO "RateLimitBucket" AS b ("key", "hits", "expiresAt", "blockedUntil")
      VALUES (
        ${key},
        1,
        now() + ${ttl}::bigint * interval '1 millisecond',
        CASE WHEN ${block}::bigint > 0 AND 1 > ${limit}::int
          THEN now() + ${block}::bigint * interval '1 millisecond' END
      )
      ON CONFLICT ("key") DO UPDATE SET
        "hits" = CASE
          WHEN b."blockedUntil" > now() THEN b."hits"
          WHEN b."blockedUntil" IS NOT NULL OR b."expiresAt" <= now() THEN 1
          ELSE b."hits" + 1
        END,
        "expiresAt" = CASE
          WHEN b."blockedUntil" > now() THEN b."expiresAt"
          WHEN b."blockedUntil" IS NOT NULL OR b."expiresAt" <= now()
            THEN now() + ${ttl}::bigint * interval '1 millisecond'
          ELSE b."expiresAt"
        END,
        "blockedUntil" = CASE
          WHEN b."blockedUntil" > now() THEN b."blockedUntil"
          WHEN ${block}::bigint > 0 AND (
            CASE WHEN b."blockedUntil" IS NOT NULL OR b."expiresAt" <= now() THEN 1 ELSE b."hits" + 1 END
          ) > ${limit}::int
            THEN now() + ${block}::bigint * interval '1 millisecond'
        END
      RETURNING "hits", "expiresAt", "blockedUntil", now() AS "now"`;
    const { hits, expiresAt, blockedUntil, now } = row!;
    const timeToExpire = secondsUntil(expiresAt, now);
    if (block === 0) {
      // Sense bloqueig: només es rebutja mentre la finestra tingui massa peticions.
      return {
        totalHits: hits,
        timeToExpire,
        isBlocked: hits > limit,
        timeToBlockExpire: timeToExpire,
      };
    }
    const isBlocked = blockedUntil !== null && blockedUntil > now;
    return {
      totalHits: hits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire: isBlocked ? secondsUntil(blockedUntil, now) : 0,
    };
  }

  /** Esborra els comptadors que ja no limiten res (dues instàncies alhora no fan cap mal). */
  async purge(): Promise<number> {
    try {
      return await this.prisma.$executeRaw`
        DELETE FROM "RateLimitBucket"
        WHERE "expiresAt" <= now() AND ("blockedUntil" IS NULL OR "blockedUntil" <= now())`;
    } catch (error) {
      this.logger.warn(`No s'han pogut esborrar els comptadors: ${(error as Error).message}`);
      return 0;
    }
  }
}
