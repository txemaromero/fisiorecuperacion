import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  type BoUserView,
  type CreateProfessionalInput,
  type ProfessionalRole,
  type Role,
  type UserStatus,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { RevokedAccessService } from '../auth/revoked-access.service';
import { SessionService } from '../auth/session.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { generateToken } from '../crypto/secure-token';
import type { Prisma, ProfessionalProfile, User } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { PrismaService } from '../prisma/prisma.service';

/** L'enllaç per triar la contrasenya del correu de benvinguda val 72 hores. */
export const ACCOUNT_SETUP_TTL_MS = 72 * 3_600_000;

const notFound = () =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Usuari no trobat',
    es: 'Usuario no encontrado',
    en: 'User not found',
  });

const isProfessional = (role: Role): role is ProfessionalRole =>
  role === 'PHYSIO' || role === 'CONTENT_EDITOR' || role === 'ADMIN';

type UserRow = User & { professionalProfile: ProfessionalProfile | null };

export function userView(user: UserRow): BoUserView {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    locale: user.locale,
    totpEnabled: user.totpEnabledAt !== null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    professional: user.professionalProfile && {
      collegiateNumber: user.professionalProfile.collegiateNumber,
      specialty: user.professionalProfile.specialty,
    },
  };
}

/**
 * Gestió d'usuaris per l'administració (RF-BO-7, ADR-062): alta de professionals (amb un correu per
 * triar la contrasenya), canvi de rol, bloqueig i desbloqueig, i restabliment del segon factor. Cada
 * canvi que afecta l'accés tanca les sessions i invalida els access tokens a l'instant.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly revoked: RevokedAccessService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async list(filter: { role?: Role; status?: UserStatus; q?: string }): Promise<BoUserView[]> {
    const q = filter.q?.trim();
    const users = await this.prisma.user.findMany({
      where: {
        role: filter.role,
        status: filter.status ?? { not: 'DELETED' },
        ...(q && {
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q.toLowerCase() } },
          ],
        }),
      },
      include: { professionalProfile: true },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
      take: 500,
    });
    return users.map(userView);
  }

  async createProfessional(
    actor: AuthPrincipal,
    input: CreateProfessionalInput,
    ctx: RequestContext,
  ): Promise<BoUserView> {
    const email = input.email.trim().toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ApiErrorCode.CONFLICT,
        {
          ca: 'Ja hi ha un compte amb aquest email',
          es: 'Ya hay una cuenta con este email',
          en: 'There is already an account with this email',
        },
        { field: 'email' },
      );
    }
    const token = generateToken();
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          fullName: input.fullName.trim(),
          role: input.role,
          locale: input.locale ?? 'ca',
          // L'adreça la dona l'administració; la contrasenya, la tria la persona amb l'enllaç.
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          professionalProfile: {
            create: {
              collegiateNumber: input.collegiateNumber?.trim() || null,
              specialty: input.specialty?.trim() || null,
            },
          },
        },
        include: { professionalProfile: true },
      });
      await this.auth.createOneTimeToken(
        created.id,
        'PASSWORD_RESET',
        token,
        ACCOUNT_SETUP_TTL_MS,
        tx,
      );
      await this.record(actor, 'user.create', created.id, ctx, { role: input.role }, tx);
      return created;
    });
    const link = `${this.config.get('BACKOFFICE_PUBLIC_URL', { infer: true })}/restablir-contrasenya?token=${token}`;
    await this.auth.sendMail(
      MailTemplates.professionalWelcome(user.email, user.fullName, link, user.locale),
    );
    return userView(user);
  }

  async changeRole(
    actor: AuthPrincipal,
    id: string,
    role: ProfessionalRole,
    ctx: RequestContext,
  ): Promise<BoUserView> {
    const user = await this.target(actor, id);
    if (!isProfessional(user.role)) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Només es pot canviar el rol dels professionals',
        es: 'Solo se puede cambiar el rol de los profesionales',
        en: 'Only professionals’ roles can be changed',
      });
    }
    if (user.role === role) return userView(user);
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: {
          role,
          ...(!user.professionalProfile && { professionalProfile: { create: {} } }),
        },
        include: { professionalProfile: true },
      });
      // El rol va dins de l'access token: cal tornar a entrar.
      await this.sessions.revokeAll(user.id, tx);
      await this.record(actor, 'user.role', user.id, ctx, { from: user.role, to: role }, tx);
      return row;
    });
    await this.revoked.revoke(user.id);
    return userView(updated);
  }

  async block(actor: AuthPrincipal, id: string, ctx: RequestContext): Promise<BoUserView> {
    const user = await this.target(actor, id);
    if (user.status === 'BLOCKED') return userView(user);
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: { status: 'BLOCKED' },
        include: { professionalProfile: true },
      });
      await this.sessions.revokeAll(user.id, tx);
      await tx.deviceToken.deleteMany({ where: { userId: user.id } });
      await this.record(actor, 'user.block', user.id, ctx, { previous: user.status }, tx);
      return row;
    });
    await this.revoked.revoke(user.id);
    return userView(updated);
  }

  async unblock(actor: AuthPrincipal, id: string, ctx: RequestContext): Promise<BoUserView> {
    const user = await this.target(actor, id);
    if (user.status !== 'BLOCKED') return userView(user);
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: {
          status: user.emailVerifiedAt ? 'ACTIVE' : 'PENDING_VERIFICATION',
          failedLoginCount: 0,
          lockedUntil: null,
        },
        include: { professionalProfile: true },
      });
      await this.record(actor, 'user.unblock', user.id, ctx, undefined, tx);
      return row;
    });
    return userView(updated);
  }

  /** En el pròxim inici de sessió haurà de tornar a donar d'alta el TOTP (p. ex., si ha perdut el mòbil). */
  async resetTotp(actor: AuthPrincipal, id: string, ctx: RequestContext): Promise<BoUserView> {
    const user = await this.target(actor, id);
    if (!isProfessional(user.role)) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Només els professionals tenen segon factor',
        es: 'Solo los profesionales tienen segundo factor',
        en: 'Only professionals have two-factor authentication',
      });
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: user.id },
        data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null },
        include: { professionalProfile: true },
      });
      await tx.totpRecoveryCode.deleteMany({ where: { userId: user.id } });
      await this.sessions.revokeAll(user.id, tx);
      await this.record(actor, 'user.totp_reset', user.id, ctx, undefined, tx);
      return row;
    });
    await this.revoked.revoke(user.id);
    return userView(updated);
  }

  /** L'usuari existeix, no és suprimit i no és qui fa l'acció (per no deixar-se fora a si mateix). */
  private async target(actor: AuthPrincipal, id: string): Promise<UserRow> {
    const user = await this.prisma.user
      .findFirst({
        where: { id, status: { not: 'DELETED' } },
        include: { professionalProfile: true },
      })
      .catch(() => null);
    if (!user) throw notFound();
    if (user.id === actor.id) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'No pots canviar el teu propi accés',
        es: 'No puedes cambiar tu propio acceso',
        en: 'You cannot change your own access',
      });
    }
    return user;
  }

  private record(
    actor: AuthPrincipal,
    action: string,
    userId: string,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.id,
        actorRole: actor.role,
        action,
        entity: 'User',
        entityId: userId,
        subjectUserId: userId,
        ip: ctx.ip,
        metadata,
      },
      tx,
    );
  }
}
