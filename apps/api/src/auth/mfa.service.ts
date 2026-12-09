import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode, isProfessionalRole, type TotpSetupResponse } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { DataCipher } from '../crypto/data-cipher.service';
import { hashToken } from '../crypto/secure-token';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { lockUntil } from './login-lock';
import { TokenService } from './token.service';
import { TotpService } from './totp.service';

const invalidCode = (): ApiException =>
  new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.INVALID_MFA_CODE, {
    ca: 'El codi no és vàlid',
    es: 'El código no es válido',
    en: 'The code is not valid',
  });

/**
 * Segon factor obligatori per als professionals (ADR-018). Tots els passos parteixen del `mfaToken`
 * que retorna el login quan la contrasenya és correcta.
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly totp: TotpService,
    private readonly cipher: DataCipher,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  private async userFromMfaToken(mfaToken: string): Promise<User> {
    const user = await this.prisma.user.findUnique({
      where: { id: this.tokens.verifyMfa(mfaToken) },
    });
    if (!user || !isProfessionalRole(user.role)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.SESSION_EXPIRED, {
        ca: 'La sessió ha caducat',
        es: 'La sesión ha caducado',
        en: 'The session has expired',
      });
    }
    this.auth.assertCanSignIn(user);
    return user;
  }

  /** Genera (o regenera) el secret pendent d'activar i el retorna amb el codi QR. */
  async setup(mfaToken: string): Promise<TotpSetupResponse> {
    const user = await this.userFromMfaToken(mfaToken);
    if (user.totpEnabledAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.MFA_ALREADY_ENABLED, {
        ca: 'El segon factor ja està activat',
        es: 'El segundo factor ya está activado',
        en: 'Two-factor authentication is already enabled',
      });
    }
    const secret = this.totp.generateSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpSecretEnc: this.cipher.encrypt(secret), totpLastStep: null },
    });
    const { uri, qrDataUrl } = await this.totp.provisioning(secret, user.email);
    return { secret, otpauthUri: uri, qrDataUrl };
  }

  /** Activa el TOTP amb un primer codi vàlid i genera els codis de recuperació (es mostren una vegada). */
  async enable(
    mfaToken: string,
    code: string,
    ctx: RequestContext,
  ): Promise<{ user: User; recoveryCodes: string[] }> {
    const user = await this.userFromMfaToken(mfaToken);
    if (user.totpEnabledAt) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.MFA_ALREADY_ENABLED, {
        ca: 'El segon factor ja està activat',
        es: 'El segundo factor ya está activado',
        en: 'Two-factor authentication is already enabled',
      });
    }
    if (!user.totpSecretEnc) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: "Primer cal iniciar l'alta del segon factor",
        es: 'Primero tienes que empezar a configurar el segundo factor',
        en: 'You need to start setting up two-factor authentication first',
      });
    }
    const step = this.totp.verify(this.cipher.decrypt(user.totpSecretEnc), code, null);
    if (step === null) {
      await this.registerFailure(user, ctx);
      throw invalidCode();
    }

    const recoveryCodes = this.totp.generateRecoveryCodes();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.totpRecoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.totpRecoveryCode.createMany({
        data: recoveryCodes.map((rc) => ({
          userId: user.id,
          codeHash: hashToken(TotpService.normalizeRecoveryCode(rc)),
        })),
      });
      await this.audit.record(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.totp_enabled',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
        },
        tx,
      );
      return tx.user.update({
        where: { id: user.id },
        data: {
          totpEnabledAt: new Date(),
          totpLastStep: step,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
    });
    return { user: updated, recoveryCodes };
  }

  /** Verifica el codi TOTP (o un codi de recuperació d'un sol ús) i retorna l'usuari per obrir-li sessió. */
  async verify(
    mfaToken: string,
    input: { code?: string; recoveryCode?: string },
    ctx: RequestContext,
  ): Promise<User> {
    const user = await this.userFromMfaToken(mfaToken);
    if (!user.totpEnabledAt || !user.totpSecretEnc) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.MFA_REQUIRED, {
        ca: "Cal donar d'alta el segon factor",
        es: 'Tienes que configurar el segundo factor',
        en: 'You need to set up two-factor authentication',
      });
    }
    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new ApiException(
        HttpStatus.LOCKED,
        ApiErrorCode.ACCOUNT_LOCKED,
        {
          ca: "Massa intents fallits. Torna-ho a provar d'aquí a una estona.",
          es: 'Demasiados intentos fallidos. Vuelve a intentarlo dentro de un rato.',
          en: 'Too many failed attempts. Please try again in a while.',
        },
        { retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000) },
      );
    }

    if (input.code) {
      const step = this.totp.verify(
        this.cipher.decrypt(user.totpSecretEnc),
        input.code,
        user.totpLastStep,
      );
      if (step !== null) {
        return this.prisma.user.update({
          where: { id: user.id },
          data: { totpLastStep: step, failedLoginCount: 0, lockedUntil: null },
        });
      }
    } else if (input.recoveryCode) {
      const { count } = await this.prisma.totpRecoveryCode.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          codeHash: hashToken(TotpService.normalizeRecoveryCode(input.recoveryCode)),
        },
        data: { usedAt: now },
      });
      if (count === 1) {
        await this.audit.recordSafely({
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.recovery_code_used',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
        });
        return this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: 0, lockedUntil: null },
        });
      }
    }

    await this.registerFailure(user, ctx);
    throw invalidCode();
  }

  /** Els codis incorrectes compten per al bloqueig progressiu, com les contrasenyes. */
  private async registerFailure(user: User, ctx: RequestContext): Promise<void> {
    const failed = user.failedLoginCount + 1;
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: failed, lockedUntil: lockUntil(failed) },
    });
    await this.audit.recordSafely({
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.totp_failed',
      entity: 'User',
      entityId: user.id,
      subjectUserId: user.id,
      ip: ctx.ip,
      metadata: { failedCount: failed },
    });
  }
}
