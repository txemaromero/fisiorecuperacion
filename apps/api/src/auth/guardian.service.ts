import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode, type GuardianInvitationPreview, isProfessionalRole } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException, invalidToken } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { ConsentsService } from '../consents/consents.service';
import { PasswordService } from '../crypto/password.service';
import { hashToken } from '../crypto/secure-token';
import type { Prisma, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthPrincipal } from './auth.types';
import type { AcceptGuardianInvitationDto } from './dto/guardian.dto';

/**
 * Flux de tutor per als menors de 16 anys (RF-LEG-2, ADR-020): el tutor accepta la invitació des de
 * l'enllaç del correu, amb el compte que ja té o amb un compte `GUARDIAN` nou, i dona els
 * consentiments en nom del menor. Fins aleshores el menor no pot iniciar sessió.
 */
@Injectable()
export class GuardianService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
  ) {}

  private async findValid(token: string, tx: Prisma.TransactionClient = this.prisma) {
    const invitation = await tx.guardianInvitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { minor: true },
    });
    if (
      !invitation ||
      invitation.acceptedAt ||
      invitation.expiresAt <= new Date() ||
      invitation.minor.status === 'DELETED'
    ) {
      throw invalidToken();
    }
    return invitation;
  }

  async preview(token: string): Promise<GuardianInvitationPreview> {
    const invitation = await this.findValid(token);
    const existing = await this.prisma.user.findUnique({
      where: { email: invitation.guardianEmail },
    });
    return {
      minorName: invitation.minor.fullName,
      guardianEmail: invitation.guardianEmail,
      guardianHasAccount: existing !== null,
      expiresAt: invitation.expiresAt.toISOString(),
    };
  }

  /** Retorna si el menor ja és actiu i, si s'ha creat, el compte nou del tutor (per obrir-li sessió). */
  async accept(
    token: string,
    dto: AcceptGuardianInvitationDto,
    principal: AuthPrincipal | undefined,
    ctx: RequestContext,
  ): Promise<{ minorActive: boolean; newGuardian?: User }> {
    const passwordHash = dto.password ? await this.passwords.hash(dto.password) : null;

    return this.prisma.$transaction(async (tx) => {
      const invitation = await this.findValid(token, tx);
      const now = new Date();

      let guardian = await tx.user.findUnique({ where: { email: invitation.guardianEmail } });
      let created = false;
      if (guardian) {
        // L'email ja té compte: cal haver iniciat sessió amb aquest compte.
        if (!principal || principal.id !== guardian.id) {
          throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.GUARDIAN_LOGIN_REQUIRED, {
            ca: `Inicia sessió amb el compte de ${invitation.guardianEmail}`,
            es: `Inicia sesión con la cuenta de ${invitation.guardianEmail}`,
            en: `Sign in with the account for ${invitation.guardianEmail}`,
          });
        }
        if (isProfessionalRole(guardian.role) || guardian.status !== 'ACTIVE') {
          throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
            ca: 'Aquest compte no pot fer de tutor',
            es: 'Esta cuenta no puede ser tutora',
            en: 'This account cannot act as a guardian',
          });
        }
      } else {
        if (!dto.fullName || !passwordHash) {
          throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
            ca: 'Cal el nom i una contrasenya per crear el compte de tutor',
            es: 'Hacen falta el nombre y una contraseña para crear la cuenta de tutor',
            en: 'A name and a password are needed to create the guardian account',
          });
        }
        // Obrir l'enllaç del correu demostra que l'email és del tutor.
        guardian = await tx.user.create({
          data: {
            email: invitation.guardianEmail,
            fullName: dto.fullName,
            passwordHash,
            role: 'GUARDIAN',
            status: 'ACTIVE',
            emailVerifiedAt: now,
            locale: invitation.minor.locale,
          },
        });
        created = true;
      }

      const resolved = await this.consents.resolve(
        dto.consents,
        invitation.minor.locale,
        { requireAll: true },
        tx,
      );
      await this.consents.record(invitation.minorUserId, guardian.id, resolved, ctx, tx);
      if (created) {
        // El compte del tutor també es regeix pels termes i la política de privacitat.
        const own = resolved.filter((c) => c.type === 'TERMS' || c.type === 'PRIVACY');
        await this.consents.record(guardian.id, guardian.id, own, ctx, tx);
      }

      const { count } = await tx.guardianInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null },
        data: { acceptedAt: now, acceptedById: guardian.id },
      });
      if (count === 0) throw invalidToken();
      await tx.guardianInvitation.updateMany({
        where: { minorUserId: invitation.minorUserId, acceptedAt: null },
        data: { expiresAt: now },
      });

      await tx.patientProfile.update({
        where: { userId: invitation.minorUserId },
        data: { guardianUserId: guardian.id },
      });
      const minorActive = invitation.minor.emailVerifiedAt !== null;
      await tx.user.update({
        where: { id: invitation.minorUserId },
        data: { status: minorActive ? 'ACTIVE' : 'PENDING_VERIFICATION' },
      });

      await this.audit.record(
        {
          actorId: guardian.id,
          actorRole: guardian.role,
          action: 'guardian.accept',
          entity: 'PatientProfile',
          entityId: invitation.minorUserId,
          subjectUserId: invitation.minorUserId,
          ip: ctx.ip,
          metadata: { newGuardianAccount: created },
        },
        tx,
      );
      return { minorActive, ...(created && { newGuardian: guardian }) };
    });
  }
}
