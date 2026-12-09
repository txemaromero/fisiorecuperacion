import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ApiErrorCode, isProfessionalRole, type Role } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { generateToken, hashToken } from '../crypto/secure-token';
import type { Prisma, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Si dues pestanyes refresquen alhora, la segona presenta un token que s'acaba de rotar. Dins d'aquest
 * marge no es considera un robatori: es respon 401 i el client torna a provar amb la cookie nova.
 */
export const REFRESH_REUSE_GRACE_MS = 15_000;

export interface IssuedRefresh {
  token: string;
  expiresAt: Date;
}

/** Refresh tokens opacs i rotatoris amb detecció de reutilització (ADR-016). */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Durada de la sessió: 30 dies per a pacients i tutors, 12 hores per a professionals. */
  ttlMs(role: Role): number {
    return isProfessionalRole(role)
      ? this.config.get('REFRESH_TTL_HOURS_PROFESSIONAL', { infer: true }) * 3_600_000
      : this.config.get('REFRESH_TTL_DAYS', { infer: true }) * 86_400_000;
  }

  async issue(
    user: Pick<User, 'id' | 'role'>,
    ctx: RequestContext,
    familyId: string = randomUUID(),
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<IssuedRefresh & { id: string }> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + this.ttlMs(user.role));
    const row = await tx.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: hashToken(token),
        expiresAt,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
    });
    return { id: row.id, token, expiresAt };
  }

  /** Canvia un refresh token per un de nou de la mateixa família. */
  async rotate(
    token: string,
    ctx: RequestContext,
  ): Promise<{ user: User; refresh: IssuedRefresh }> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!current) throw sessionExpired();

    const now = new Date();
    if (current.revokedAt) {
      // Només els tokens rotats tenen substitut (els revocats per logout, no).
      const rotated = current.replacedById !== null;
      const withinGrace = now.getTime() - current.revokedAt.getTime() < REFRESH_REUSE_GRACE_MS;
      if (rotated && !withinGrace) {
        // Un token ja rotat que torna a aparèixer: possible robatori. Es tanca tota la sessió.
        await this.revokeFamily(current.familyId);
        await this.audit.recordSafely({
          actorId: current.userId,
          action: 'auth.refresh_reuse',
          entity: 'RefreshToken',
          entityId: current.familyId,
          ip: ctx.ip,
        });
      }
      // Rotat fa un moment (una altra pestanya): el client pot tornar a provar amb la cookie nova.
      throw sessionExpired(rotated && withinGrace ? { retry: true } : undefined);
    }
    if (current.expiresAt <= now || current.user.status !== 'ACTIVE') {
      throw sessionExpired();
    }

    return this.prisma.$transaction(async (tx) => {
      // La condició `revokedAt: null` fa que, si dues peticions rotaven alhora, només una guanyi.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: current.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (count === 0) throw sessionExpired();
      const next = await this.issue(current.user, ctx, current.familyId, tx);
      await tx.refreshToken.update({ where: { id: current.id }, data: { replacedById: next.id } });
      return { user: current.user, refresh: { token: next.token, expiresAt: next.expiresAt } };
    });
  }

  /** Tanca la sessió a què pertany el token (logout). No falla si el token no existeix. */
  async revokeByToken(token: string): Promise<string | null> {
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!row) return null;
    await this.revokeFamily(row.familyId);
    return row.userId;
  }

  async revokeFamily(familyId: string, tx: Prisma.TransactionClient = this.prisma): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Tanca totes les sessions d'un usuari (canvi de contrasenya, bloqueig, supressió). */
  async revokeAll(userId: string, tx: Prisma.TransactionClient = this.prisma): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

function sessionExpired(details?: Record<string, unknown>): ApiException {
  return new ApiException(
    HttpStatus.UNAUTHORIZED,
    ApiErrorCode.SESSION_EXPIRED,
    {
      ca: 'La sessió ha caducat. Torna a iniciar sessió.',
      es: 'La sesión ha caducado. Vuelve a iniciar sesión.',
      en: 'Your session has expired. Please sign in again.',
    },
    details,
  );
}
