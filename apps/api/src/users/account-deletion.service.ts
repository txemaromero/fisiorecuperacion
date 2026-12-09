import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ApiErrorCode, DELETE_CONFIRMATION_WORD, isProfessionalRole } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { RevokedAccessService } from '../auth/revoked-access.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { PasswordService } from '../crypto/password.service';
import type { User } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { DeleteAccountDto } from './dto/account.dto';

/** Nom que queda als registres d'un compte suprimit (ADR-055). */
export const DELETED_USER_NAME = 'Usuari suprimit';

export const anonymousEmail = (userId: string) => `deleted-${userId}@deleted.invalid`;

/**
 * Supressió del compte (ADR-055): immediata. S'anonimitzen les dades identificatives,
 * s'esborren físicament els fitxers que la persona havia enviat i les dades del dispositiu (tokens,
 * dispositius, feeds), i es conserva seudonimitzat l'historial clínic (plans, sessions, valoracions,
 * qüestionaris, missatges i tele-consultes) i els consentiments com a prova.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly passwords: PasswordService,
    private readonly revoked: RevokedAccessService,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
  ) {}

  /** `DELETE /me`: pacients i tutors (els professionals, des del backoffice). */
  async deleteSelf(
    principal: AuthPrincipal,
    dto: DeleteAccountDto,
    ctx: RequestContext,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: principal.id } });
    if (isProfessionalRole(user.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: "Els comptes professionals els gestiona l'administració",
        es: 'Las cuentas profesionales las gestiona la administración',
        en: 'Professional accounts are managed by the administrators',
      });
    }
    if (user.role === 'GUARDIAN') {
      const wards = await this.prisma.patientProfile.count({
        where: { guardianUserId: user.id, user: { status: { not: 'DELETED' } } },
      });
      if (wards > 0) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
          ca: 'Primer cal suprimir els comptes dels menors que tens a càrrec',
          es: 'Primero tienes que suprimir las cuentas de los menores que tienes a tu cargo',
          en: 'You first need to delete the accounts of the minors in your care',
        });
      }
    }
    await this.confirm(user, dto);
    await this.delete(user.id, principal, ctx);
  }

  /** El tutor suprimeix el compte d'un menor a càrrec (RF-LEG-2). */
  async deleteWard(
    guardian: AuthPrincipal,
    wardId: string,
    dto: DeleteAccountDto,
    ctx: RequestContext,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: guardian.id } });
    await this.confirm(user, dto);
    await this.delete(wardId, guardian, ctx);
  }

  /** Amb contrasenya, la contrasenya; sense (compte de Google), la paraula de confirmació. */
  private async confirm(user: User, dto: DeleteAccountDto): Promise<void> {
    if (user.passwordHash) {
      const ok = dto.password
        ? await this.passwords.verify(user.passwordHash, dto.password)
        : false;
      if (!ok) {
        throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.INVALID_CREDENTIALS, {
          ca: 'La contrasenya no és correcta',
          es: 'La contraseña no es correcta',
          en: 'The password is incorrect',
        });
      }
      return;
    }
    if (dto.confirmation?.trim().toUpperCase() !== DELETE_CONFIRMATION_WORD) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: `Escriu ${DELETE_CONFIRMATION_WORD} per confirmar-ho`,
        es: `Escribe ${DELETE_CONFIRMATION_WORD} para confirmarlo`,
        en: `Type ${DELETE_CONFIRMATION_WORD} to confirm`,
      });
    }
  }

  async delete(userId: string, actor: AuthPrincipal, ctx: RequestContext): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { patientProfile: true },
    });
    if (user.status === 'DELETED') return;
    const now = new Date();
    const assets = await this.prisma.mediaAsset.findMany({
      where: { uploadedById: userId, scope: { in: ['CHAT', 'FEEDBACK', 'PROFILE'] } },
      select: { key: true },
    });
    const keys = [
      ...new Set([...assets.map((a) => a.key), user.patientProfile?.photoKey].filter(Boolean)),
    ] as string[];

    await this.prisma.$transaction(async (tx) => {
      // Fitxers (purga física després de la transacció) i dades del dispositiu.
      await tx.mediaAsset.deleteMany({ where: { key: { in: keys } } });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.oneTimeToken.deleteMany({ where: { userId } });
      await tx.totpRecoveryCode.deleteMany({ where: { userId } });
      await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.calendarFeedToken.deleteMany({ where: { userId } });
      await tx.syncOperation.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.guardianInvitation.deleteMany({ where: { minorUserId: userId } });
      // Surt de l'estudi i les notes lliures de les valoracions clíniques s'esborren (ADR-061, ADR-065).
      await tx.studyEnrollment.deleteMany({ where: { patientId: userId } });
      // Analítica pròpia (ADR-073).
      await tx.screenVisit.deleteMany({ where: { userId } });
      await tx.clinicalAssessment.updateMany({
        where: { patientId: userId },
        data: { notesEnc: null },
      });

      // Identitat: fora el nom, l'email i tot el que permet entrar.
      await tx.user.update({
        where: { id: userId },
        data: {
          email: anonymousEmail(userId),
          pendingEmail: null,
          fullName: DELETED_USER_NAME,
          passwordHash: null,
          googleSub: null,
          totpSecretEnc: null,
          totpEnabledAt: null,
          totpLastStep: null,
          failedLoginCount: 0,
          lockedUntil: null,
          status: 'DELETED',
          deletedAt: now,
        },
      });
      if (user.patientProfile) {
        const year = user.patientProfile.birthDate.getUTCFullYear();
        await tx.patientProfile.update({
          where: { userId },
          data: {
            // Només l'any (franges d'edat per a l'estudi): la data exacta és identificativa.
            birthDate: new Date(Date.UTC(year, 0, 1)),
            heightCm: null,
            weightKg: null,
            usualSport: null,
            photoKey: null,
          },
        });
      }

      // Seguiment: ningú no l'ha de continuar atenent ni rebent avisos.
      await tx.physioAssignment.updateMany({
        where: { patientId: userId, endedAt: null },
        data: { endedAt: now },
      });
      await tx.scheduledSession.updateMany({
        where: { patientId: userId, status: 'PENDING' },
        data: { status: 'SKIPPED' },
      });
      await tx.treatmentPlan.updateMany({
        where: { patientId: userId, status: { in: ['ACTIVE', 'PAUSED'] } },
        data: { status: 'FINISHED' },
      });
      await tx.teleconsultation.updateMany({
        where: { patientId: userId, status: { in: ['REQUESTED', 'SCHEDULED'] } },
        data: { status: 'CANCELLED', cancelledBy: 'PATIENT' },
      });
      await tx.conversation.updateMany({
        where: { patientId: userId },
        data: { waitingSince: null, waitingMessageId: null },
      });

      await this.audit.record(
        {
          actorId: actor.id,
          actorRole: actor.role,
          action: 'account.delete',
          entity: 'User',
          entityId: userId,
          subjectUserId: userId,
          ip: ctx.ip,
          metadata: { files: keys.length, byGuardian: actor.id !== userId },
        },
        tx,
      );
    });

    await this.revoked.revoke(userId);
    for (const key of keys) {
      await this.storage.backend.delete(key).catch((error: unknown) => {
        this.logger.error(`No s'ha pogut esborrar el fitxer ${key}`, error as Error);
      });
    }
    try {
      await this.mailer.send(MailTemplates.accountDeleted(user.email, user.fullName, user.locale));
    } catch (error) {
      this.logger.error("No s'ha pogut enviar el correu de supressió", error as Error);
    }
  }
}
