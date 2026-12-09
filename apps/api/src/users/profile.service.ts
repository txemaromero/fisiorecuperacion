import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  type ConsentType,
  type MediaKind,
  type MediaUploadResponse,
  type MeResponse,
  requiresGuardian,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { AuthService, parseBirthDate } from '../auth/auth.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { toAuthUser } from '../auth/auth.types';
import { ApiException, type ErrorText } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { ConsentsService } from '../consents/consents.service';
import { generateToken } from '../crypto/secure-token';
import { Prisma } from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../storage/media.service';
import { StorageService } from '../storage/storage.service';
import type { UpdateProfileDto } from './dto/account.dto';

const EMAIL_CHANGE_TTL_MS = 24 * 3_600_000;

/** Els tutors no són pacients: només han d'acceptar els termes i la privadesa (RF-LEG-2). */
const GUARDIAN_REQUIRED: readonly ConsentType[] = ['TERMS', 'PRIVACY'];

const badRequest = (message: ErrorText): ApiException =>
  new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, message);

/** Perfil de la persona usuària (RF-12, ADR-053). */
@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consents: ConsentsService,
    private readonly auth: AuthService,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async me(userId: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        patientProfile: { include: { guardian: { select: { fullName: true } } } },
        _count: { select: { wards: { where: { user: { status: { not: 'DELETED' } } } } } },
      },
    });
    const { pending } = await this.consents.status(user.id, user.locale);
    const profile = user.patientProfile;
    const pendingConsents =
      user.role === 'PATIENT'
        ? pending
        : user.role === 'GUARDIAN'
          ? pending.filter((type) => GUARDIAN_REQUIRED.includes(type))
          : // Els professionals no donen els consentiments dels pacients.
            [];
    return {
      user: toAuthUser(user),
      patient: profile && {
        birthDate: profile.birthDate.toISOString().slice(0, 10),
        heightCm: profile.heightCm,
        weightKg: profile.weightKg,
        usualSport: profile.usualSport,
        photoUrl: profile.photoKey ? await this.storage.readUrl(profile.photoKey) : null,
        guardian: profile.guardian,
      },
      pendingEmail: user.pendingEmail,
      hasPassword: user.passwordHash !== null,
      pendingConsents,
      wardsCount: user._count.wards,
    };
  }

  /** Nom, idioma i dades del perfil de pacient. Només canvia el que arriba. */
  async update(
    principal: AuthPrincipal,
    dto: UpdateProfileDto,
    ctx: RequestContext,
  ): Promise<MeResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: principal.id },
      include: { patientProfile: true },
    });
    const profile = user.patientProfile;
    const touchesProfile =
      dto.birthDate !== undefined ||
      dto.heightCm !== undefined ||
      dto.weightKg !== undefined ||
      dto.usualSport !== undefined;
    if (touchesProfile && !profile) {
      throw badRequest({
        ca: 'Aquest compte no té dades de pacient',
        es: 'Esta cuenta no tiene datos de paciente',
        en: 'This account has no patient data',
      });
    }
    let birthDate: Date | undefined;
    if (dto.birthDate !== undefined && profile) {
      birthDate = parseBirthDate(dto.birthDate);
      // Una data de menor de 16 anys sense tutor no es pot posar des de la app (RF-LEG-2).
      if (requiresGuardian(birthDate) && !profile.guardianUserId) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.GUARDIAN_REQUIRED, {
          ca: 'Amb aquesta data de naixement cal un tutor: escriu-nos per canviar-la',
          es: 'Con esta fecha de nacimiento hace falta un tutor: escríbenos para cambiarla',
          en: 'This date of birth requires a guardian: write to us to change it',
        });
      }
    }
    const changed = Object.entries(dto)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    await this.prisma.$transaction(async (tx) => {
      if (dto.fullName !== undefined || dto.locale !== undefined) {
        await tx.user.update({
          where: { id: user.id },
          data: { fullName: dto.fullName, locale: dto.locale },
        });
      }
      if (profile && touchesProfile) {
        await tx.patientProfile.update({
          where: { userId: user.id },
          data: {
            birthDate,
            heightCm: dto.heightCm,
            weightKg: dto.weightKg,
            usualSport: dto.usualSport === '' ? null : dto.usualSport,
          },
        });
      }
      await this.audit.record(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'profile.update',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
          metadata: { fields: changed },
        },
        tx,
      );
    });
    return this.me(user.id);
  }

  // ---------------------------------------------------------------------------
  // Canvi d'email (es confirma des de l'adreça nova)
  // ---------------------------------------------------------------------------

  async requestEmailChange(userId: string, email: string): Promise<MeResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (email === user.email)
      throw badRequest({
        ca: 'Aquest ja és el teu email',
        es: 'Este ya es tu email',
        en: 'This is already your email',
      });
    const taken = await this.prisma.user.findUnique({ where: { email } });
    if (taken) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'Aquest email ja està en ús',
        es: 'Este email ya está en uso',
        en: 'This email is already in use',
      });
    }
    const token = generateToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.oneTimeToken.updateMany({
        where: { userId, purpose: 'EMAIL_CHANGE', usedAt: null },
        data: { usedAt: new Date() },
      });
      await this.auth.createOneTimeToken(userId, 'EMAIL_CHANGE', token, EMAIL_CHANGE_TTL_MS, tx, {
        email,
      });
      await tx.user.update({ where: { id: userId }, data: { pendingEmail: email } });
    });
    await this.mailer.send(
      MailTemplates.emailChange(
        email,
        user.fullName,
        this.auth.appLink('/confirmar-email', token),
        user.locale,
      ),
    );
    return this.me(userId);
  }

  async cancelEmailChange(userId: string): Promise<MeResponse> {
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.updateMany({
        where: { userId, purpose: 'EMAIL_CHANGE', usedAt: null },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { pendingEmail: null } }),
    ]);
    return this.me(userId);
  }

  /** Enllaç del correu: l'email nou passa a ser el del compte (i queda verificat). */
  async confirmEmailChange(token: string, ctx: RequestContext): Promise<{ email: string }> {
    return this.prisma.$transaction(async (tx) => {
      const used = await this.auth.consumeOneTimeToken(token, 'EMAIL_CHANGE', tx);
      const email = (used.payload as { email?: string } | null)?.email;
      const user = used.userId ? await tx.user.findUnique({ where: { id: used.userId } }) : null;
      if (!user || !email || user.pendingEmail !== email || user.status === 'DELETED') {
        throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.INVALID_TOKEN, {
          ca: "L'enllaç no és vàlid o ha caducat",
          es: 'El enlace no es válido o ha caducado',
          en: 'The link is not valid or has expired',
        });
      }
      try {
        await tx.user.update({
          where: { id: user.id },
          data: { email, pendingEmail: null, emailVerifiedAt: new Date() },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
            ca: 'Aquest email ja està en ús',
            es: 'Este email ya está en uso',
            en: 'This email is already in use',
          });
        }
        throw error;
      }
      await this.audit.record(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'profile.email_change',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
        },
        tx,
      );
      return { email };
    });
  }

  // ---------------------------------------------------------------------------
  // Foto de perfil (ADR-053): només pacients, només imatges
  // ---------------------------------------------------------------------------

  async requestPhoto(
    principal: AuthPrincipal,
    input: { kind: MediaKind; mimeType: string; sizeBytes: number },
  ): Promise<MediaUploadResponse> {
    await this.patientProfile(principal.id);
    if (input.kind !== 'IMAGE')
      throw badRequest({
        ca: 'La foto de perfil ha de ser una imatge',
        es: 'La foto de perfil tiene que ser una imagen',
        en: 'The profile photo must be an image',
      });
    return this.media.requestUpload(principal, input, {
      scope: 'PROFILE',
      folder: `profile/${principal.id}`,
    });
  }

  async completePhoto(
    principal: AuthPrincipal,
    assetId: string,
    ctx: RequestContext,
  ): Promise<MeResponse> {
    const profile = await this.patientProfile(principal.id);
    await this.media.complete(principal, assetId, ctx);
    const asset = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    if (
      asset.scope !== 'PROFILE' ||
      asset.kind !== 'IMAGE' ||
      asset.uploadedById !== principal.id
    ) {
      throw badRequest({
        ca: 'Cal una foto pujada per a aquest perfil',
        es: 'Hace falta una foto subida para este perfil',
        en: 'A photo uploaded for this profile is required',
      });
    }
    const previous = profile.photoKey;
    await this.prisma.patientProfile.update({
      where: { userId: principal.id },
      data: { photoKey: asset.key },
    });
    if (previous && previous !== asset.key) await this.purgeObject(previous);
    return this.me(principal.id);
  }

  async deletePhoto(principal: AuthPrincipal): Promise<MeResponse> {
    const profile = await this.patientProfile(principal.id);
    if (profile.photoKey) {
      await this.prisma.patientProfile.update({
        where: { userId: principal.id },
        data: { photoKey: null },
      });
      await this.purgeObject(profile.photoKey);
    }
    return this.me(principal.id);
  }

  private async patientProfile(userId: string) {
    const profile = await this.prisma.patientProfile.findUnique({ where: { userId } });
    if (!profile)
      throw badRequest({
        ca: 'Aquest compte no té perfil de pacient',
        es: 'Esta cuenta no tiene perfil de paciente',
        en: 'This account has no patient profile',
      });
    return profile;
  }

  /** Esborra el fitxer i el seu registre (la foto anterior no es conserva). */
  private async purgeObject(key: string): Promise<void> {
    await this.storage.backend.delete(key).catch(() => undefined);
    await this.prisma.mediaAsset.deleteMany({ where: { key } });
  }

  /** URL pública de la app (per als enllaços dels correus). */
  appUrl(): string {
    return this.config.get('APP_PUBLIC_URL', { infer: true });
  }
}
