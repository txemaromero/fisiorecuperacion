import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  calculateAge,
  type ConsentDecision,
  DEFAULT_LOCALE,
  type GoogleSignupResponse,
  isProfessionalRole,
  type Locale,
  type LoginResponse,
  type MfaChallengeResponse,
  requiresGuardian,
  type SessionResponse,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException, invalidToken } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { ConsentsService } from '../consents/consents.service';
import { PasswordService } from '../crypto/password.service';
import { generateToken, hashToken } from '../crypto/secure-token';
import {
  type OneTimeToken,
  type OneTimeTokenPurpose,
  Prisma,
  type User,
} from '../generated/prisma/client';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer, type MailMessage } from '../mail/mailer';
import { PrismaService } from '../prisma/prisma.service';
import { toAuthUser } from './auth.types';
import type { GoogleCompleteDto, RegisterDto } from './dto/auth.dto';
import { type GoogleIdentity, GoogleVerifier } from './google-verifier';
import { lockUntil } from './login-lock';
import { type IssuedRefresh, SessionService } from './session.service';
import { TokenService } from './token.service';

const HOUR_MS = 3_600_000;
export const EMAIL_VERIFICATION_TTL_MS = 24 * HOUR_MS;
export const PASSWORD_RESET_TTL_MS = HOUR_MS;
export const GUARDIAN_INVITATION_TTL_MS = 7 * 24 * HOUR_MS;
export const GOOGLE_SIGNUP_TTL_MS = HOUR_MS / 4;

/** Dades per crear un pacient, tant des del registre manual com des del de Google. */
interface NewPatient {
  email: string;
  fullName: string;
  birthDate: string;
  locale?: Locale;
  consents: readonly ConsentDecision[];
  guardianEmail?: string;
  passwordHash: string | null;
  googleSub: string | null;
  /** Cert amb Google: l'email ja està verificat. */
  emailVerified: boolean;
}

interface CreatedPatient {
  user: User;
  /** Token de l'enllaç de verificació, si cal verificar l'email. */
  verificationToken: string | null;
}

const invalidGoogleToken = (): ApiException =>
  new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.INVALID_GOOGLE_TOKEN, {
    ca: "No s'ha pogut verificar el compte de Google",
    es: 'No se ha podido verificar la cuenta de Google',
    en: 'We couldn’t verify the Google account',
  });

/** Sessió nova: la resposta per al client i el refresh token (que el controlador posa a la cookie). */
export interface StartedSession {
  session: SessionResponse;
  refresh: IssuedRefresh;
}

/** Converteix `AAAA-MM-DD` en una data UTC vàlida i raonable (no futura, edat ≤ 120 anys). */
export function parseBirthDate(value: string, now: Date = new Date()): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  const valid =
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value) &&
    date <= now &&
    calculateAge(date, now) <= 120;
  if (!valid) {
    throw new ApiException(
      HttpStatus.BAD_REQUEST,
      ApiErrorCode.VALIDATION_FAILED,
      {
        ca: 'La data de naixement no és vàlida',
        es: 'La fecha de nacimiento no es válida',
        en: 'The date of birth is not valid',
      },
      { field: 'birthDate' },
    );
  }
  return date;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionService,
    private readonly consents: ConsentsService,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    private readonly google: GoogleVerifier,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ---------------------------------------------------------------------------
  // Registre i verificació de l'email
  // ---------------------------------------------------------------------------

  /**
   * Registre manual d'un pacient (RF-02). No revela si l'email ja existeix: en aquest cas s'envia un
   * correu a l'adreça i la resposta és la mateixa. Els menors de 16 anys queden pendents del tutor.
   */
  async register(dto: RegisterDto, ctx: RequestContext): Promise<void> {
    if (await this.prisma.user.findUnique({ where: { email: dto.email } })) {
      await this.notifyExistingAccount(dto.email);
      return;
    }
    const passwordHash = await this.passwords.hash(dto.password);
    let created: CreatedPatient;
    try {
      created = await this.createPatient(
        { ...dto, passwordHash, googleSub: null, emailVerified: false },
        ctx,
      );
    } catch (error) {
      // Dos registres simultanis amb el mateix email: es tracta com un compte existent.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        await this.notifyExistingAccount(dto.email, dto.locale);
        return;
      }
      throw error;
    }
    if (created.verificationToken) {
      await this.sendMail(
        MailTemplates.verifyEmail(
          created.user.email,
          created.user.fullName,
          this.appLink('/verificar-email', created.verificationToken),
          created.user.locale,
        ),
      );
    }
  }

  /**
   * Crea un pacient amb el seu perfil i els consentiments. Si és menor de 16 anys, sense consentiments
   * propis (els accepta el tutor) i amb una invitació per al tutor, que s'envia aquí mateix.
   */
  private async createPatient(input: NewPatient, ctx: RequestContext): Promise<CreatedPatient> {
    const birthDate = parseBirthDate(input.birthDate);
    const locale = input.locale ?? DEFAULT_LOCALE;
    const minor = requiresGuardian(birthDate);

    if (minor && (!input.guardianEmail || input.guardianEmail === input.email)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.GUARDIAN_EMAIL_REQUIRED, {
        ca: "Els menors de 16 anys necessiten l'email de la mare, el pare o el tutor legal",
        es: 'Los menores de 16 años necesitan el email de la madre, el padre o el tutor legal',
        en: 'Under-16s need the email of their mother, father or legal guardian',
      });
    }
    const consents = minor
      ? []
      : await this.consents.resolve(input.consents, locale, { requireAll: true });
    const verificationToken = input.emailVerified ? null : generateToken();
    const invitationToken = minor ? generateToken() : null;
    const status = minor
      ? 'PENDING_GUARDIAN'
      : input.emailVerified
        ? 'ACTIVE'
        : 'PENDING_VERIFICATION';

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          googleSub: input.googleSub,
          emailVerifiedAt: input.emailVerified ? new Date() : null,
          fullName: input.fullName,
          locale,
          role: 'PATIENT',
          status,
          patientProfile: { create: { birthDate } },
        },
      });
      await this.consents.record(created.id, created.id, consents, ctx, tx);
      if (verificationToken) {
        await this.createOneTimeToken(
          created.id,
          'EMAIL_VERIFICATION',
          verificationToken,
          EMAIL_VERIFICATION_TTL_MS,
          tx,
        );
      }
      if (invitationToken && input.guardianEmail) {
        await tx.guardianInvitation.create({
          data: {
            minorUserId: created.id,
            guardianEmail: input.guardianEmail,
            tokenHash: hashToken(invitationToken),
            expiresAt: new Date(Date.now() + GUARDIAN_INVITATION_TTL_MS),
          },
        });
      }
      await this.audit.record(
        {
          actorId: created.id,
          actorRole: 'PATIENT',
          action: 'auth.register',
          entity: 'User',
          entityId: created.id,
          subjectUserId: created.id,
          ip: ctx.ip,
          metadata: { minor, google: input.googleSub !== null },
        },
        tx,
      );
      return created;
    });

    if (invitationToken && input.guardianEmail) {
      await this.sendMail(
        MailTemplates.guardianInvitation(
          input.guardianEmail,
          user.fullName,
          this.appLink('/tutor', invitationToken),
          user.locale,
        ),
      );
    }
    return { user, verificationToken };
  }

  // ---------------------------------------------------------------------------
  // Google Sign-In (ADR-022)
  // ---------------------------------------------------------------------------

  /**
   * Inici de sessió amb un ID token de Google. Si el compte existeix (per `sub` o per email verificat),
   * entra; si no, retorna un token de registre perquè l'app demani la data de naixement i els consentiments.
   */
  async googleSignIn(
    idToken: string,
    ctx: RequestContext,
  ): Promise<MfaChallengeResponse | GoogleSignupResponse | StartedSession> {
    const identity = await this.verifyGoogle(idToken);

    let user =
      (await this.prisma.user.findUnique({ where: { googleSub: identity.sub } })) ??
      (await this.prisma.user.findUnique({ where: { email: identity.email } }));

    if (!user) {
      const signupToken = generateToken();
      await this.createOneTimeToken(
        null,
        'GOOGLE_SIGNUP',
        signupToken,
        GOOGLE_SIGNUP_TTL_MS,
        this.prisma,
        { ...identity },
      );
      return { kind: 'signup', signupToken, email: identity.email, fullName: identity.name };
    }

    if (user.status === 'DELETED') throw invalidGoogleToken();
    if (user.googleSub === null) {
      // Vinculació d'un compte existent: Google ha verificat que l'email és seu.
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleSub: identity.sub,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          ...(user.status === 'PENDING_VERIFICATION' && { status: 'ACTIVE' }),
        },
      });
      await this.audit.recordSafely({
        actorId: user.id,
        actorRole: user.role,
        action: 'auth.google_linked',
        entity: 'User',
        entityId: user.id,
        subjectUserId: user.id,
        ip: ctx.ip,
      });
    }

    this.assertCanSignIn(user);
    if (isProfessionalRole(user.role)) {
      return {
        kind: 'mfa',
        mfaToken: this.tokens.signMfa(user.id),
        enrollmentRequired: user.totpEnabledAt === null,
      };
    }
    return this.startSession(user, ctx);
  }

  /** Completa el registre iniciat amb Google: data de naixement, consentiments i, si cal, el tutor. */
  async googleComplete(
    dto: GoogleCompleteDto,
    ctx: RequestContext,
  ): Promise<{ guardianPending: true } | StartedSession> {
    // El token es consumeix després de crear el compte: si la validació falla, es pot tornar a provar.
    const pending = await this.prisma.oneTimeToken.findFirst({
      where: {
        tokenHash: hashToken(dto.signupToken),
        purpose: 'GOOGLE_SIGNUP',
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (!pending) throw invalidToken();
    const identity = pending.payload as unknown as GoogleIdentity;
    if (await this.prisma.user.findUnique({ where: { email: identity.email } })) {
      throw invalidToken();
    }
    const { user } = await this.createPatient(
      {
        email: identity.email,
        fullName: dto.fullName ?? identity.name,
        birthDate: dto.birthDate,
        locale: dto.locale,
        consents: dto.consents,
        guardianEmail: dto.guardianEmail,
        passwordHash: null,
        googleSub: identity.sub,
        emailVerified: true,
      },
      ctx,
    );
    await this.consumeOneTimeToken(dto.signupToken, 'GOOGLE_SIGNUP');
    return user.status === 'PENDING_GUARDIAN'
      ? { guardianPending: true }
      : this.startSession(user, ctx);
  }

  private async verifyGoogle(idToken: string): Promise<GoogleIdentity> {
    if (!this.google.enabled) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.GOOGLE_DISABLED, {
        ca: "L'inici de sessió amb Google no està configurat",
        es: 'El inicio de sesión con Google no está configurado',
        en: 'Signing in with Google is not configured',
      });
    }
    const identity = await this.google.verify(idToken);
    if (!identity?.emailVerified) throw invalidGoogleToken();
    return { ...identity, email: identity.email.toLowerCase() };
  }

  async verifyEmail(token: string, ctx: RequestContext): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const consumed = await this.consumeOneTimeToken(token, 'EMAIL_VERIFICATION', tx);
      const user = await tx.user.findUniqueOrThrow({ where: { id: consumed.userId ?? '' } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          ...(user.status === 'PENDING_VERIFICATION' && { status: 'ACTIVE' }),
        },
      });
      await this.audit.record(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.email_verified',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
        },
        tx,
      );
    });
  }

  /** Torna a enviar l'enllaç de verificació. Mateixa resposta tant si l'email existeix com si no. */
  async resendVerification(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerifiedAt || user.status === 'DELETED' || user.status === 'BLOCKED') {
      return;
    }
    const token = generateToken();
    await this.prisma.$transaction(async (tx) => {
      await this.invalidateOneTimeTokens(user.id, 'EMAIL_VERIFICATION', tx);
      await this.createOneTimeToken(
        user.id,
        'EMAIL_VERIFICATION',
        token,
        EMAIL_VERIFICATION_TTL_MS,
        tx,
      );
    });
    await this.sendMail(
      MailTemplates.verifyEmail(
        user.email,
        user.fullName,
        this.appLink('/verificar-email', token),
        user.locale,
      ),
    );
  }

  // ---------------------------------------------------------------------------
  // Inici de sessió, refresh i tancament
  // ---------------------------------------------------------------------------

  async login(
    email: string,
    password: string,
    ctx: RequestContext,
  ): Promise<LoginResponse | StartedSession> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const now = new Date();

    if (user?.lockedUntil && user.lockedUntil > now) {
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

    const valid = await this.passwords.verify(user?.passwordHash, password);
    if (!user || !valid || user.status === 'DELETED') {
      if (user && user.status !== 'DELETED') {
        const failed = user.failedLoginCount + 1;
        await this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: failed, lockedUntil: lockUntil(failed, now) },
        });
        await this.audit.recordSafely({
          actorId: user.id,
          action: 'auth.login_failed',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
          metadata: { failedCount: failed },
        });
      }
      throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.INVALID_CREDENTIALS, {
        ca: "L'email o la contrasenya no són correctes",
        es: 'El email o la contraseña no son correctos',
        en: 'The email or password is incorrect',
      });
    }

    if (user.failedLoginCount > 0 || user.lockedUntil) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
    }
    this.assertCanSignIn(user);

    // Els professionals han de passar pel segon factor (o donar-lo d'alta) abans de tenir sessió (ADR-018).
    if (isProfessionalRole(user.role)) {
      return {
        kind: 'mfa',
        mfaToken: this.tokens.signMfa(user.id),
        enrollmentRequired: user.totpEnabledAt === null,
      };
    }
    return this.startSession(user, ctx);
  }

  /** Comprovacions d'estat del compte comunes a tots els mètodes d'inici de sessió. */
  assertCanSignIn(user: User): void {
    if (user.status === 'BLOCKED') {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.ACCOUNT_BLOCKED, {
        ca: "El compte està bloquejat. Contacta amb l'equip de Fisiorecuperación.",
        es: 'La cuenta está bloqueada. Contacta con el equipo de Fisiorecuperación.',
        en: 'This account is blocked. Please contact the Fisiorecuperación team.',
      });
    }
    if (!user.emailVerifiedAt) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.EMAIL_NOT_VERIFIED, {
        ca: "Cal confirmar l'email abans d'iniciar sessió",
        es: 'Tienes que confirmar el email antes de iniciar sesión',
        en: 'You need to confirm your email before signing in',
      });
    }
    if (user.status === 'PENDING_GUARDIAN') {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.GUARDIAN_REQUIRED, {
        ca: 'El compte està pendent que el teu tutor legal l’autoritzi',
        es: 'La cuenta está pendiente de que tu tutor legal la autorice',
        en: 'Your account is waiting for your legal guardian to authorise it',
      });
    }
  }

  async startSession(user: User, ctx: RequestContext): Promise<StartedSession> {
    const refresh = await this.sessions.issue(user, ctx);
    const access = this.tokens.signAccess(user);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.recordSafely({
      actorId: user.id,
      actorRole: user.role,
      action: 'auth.login',
      entity: 'User',
      entityId: user.id,
      subjectUserId: user.id,
      ip: ctx.ip,
    });
    return { session: this.sessionResponse(user, access), refresh };
  }

  async refresh(token: string, ctx: RequestContext): Promise<StartedSession> {
    const { user, refresh } = await this.sessions.rotate(token, ctx);
    return { session: this.sessionResponse(user, this.tokens.signAccess(user)), refresh };
  }

  async logout(token: string, ctx: RequestContext): Promise<void> {
    const userId = await this.sessions.revokeByToken(token);
    if (userId) {
      await this.audit.recordSafely({
        actorId: userId,
        action: 'auth.logout',
        entity: 'User',
        entityId: userId,
        ip: ctx.ip,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Recuperació de la contrasenya
  // ---------------------------------------------------------------------------

  /** Mateixa resposta tant si l'email existeix com si no (sense enumeració d'usuaris). */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === 'DELETED' || user.status === 'BLOCKED') return;

    const token = generateToken();
    await this.prisma.$transaction(async (tx) => {
      await this.invalidateOneTimeTokens(user.id, 'PASSWORD_RESET', tx);
      await this.createOneTimeToken(user.id, 'PASSWORD_RESET', token, PASSWORD_RESET_TTL_MS, tx);
    });
    const link = isProfessionalRole(user.role)
      ? this.backofficeLink('/restablir-contrasenya', token)
      : this.appLink('/restablir-contrasenya', token);
    await this.sendMail(MailTemplates.resetPassword(user.email, user.fullName, link, user.locale));
  }

  /** Canvia la contrasenya i tanca totes les sessions. L'enllaç també demostra la propietat de l'email. */
  async resetPassword(token: string, password: string, ctx: RequestContext): Promise<void> {
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction(async (tx) => {
      const consumed = await this.consumeOneTimeToken(token, 'PASSWORD_RESET', tx);
      const user = await tx.user.findUniqueOrThrow({ where: { id: consumed.userId ?? '' } });
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          ...(user.status === 'PENDING_VERIFICATION' && { status: 'ACTIVE' }),
        },
      });
      await this.invalidateOneTimeTokens(user.id, 'PASSWORD_RESET', tx);
      await this.sessions.revokeAll(user.id, tx);
      await this.audit.record(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.password_reset',
          entity: 'User',
          entityId: user.id,
          subjectUserId: user.id,
          ip: ctx.ip,
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Utilitats
  // ---------------------------------------------------------------------------

  sessionResponse(user: User, access: { token: string; expiresAt: Date }): SessionResponse {
    return {
      kind: 'session',
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      user: toAuthUser(user),
    };
  }

  async createOneTimeToken(
    userId: string | null,
    purpose: OneTimeTokenPurpose,
    token: string,
    ttlMs: number,
    tx: Prisma.TransactionClient = this.prisma,
    payload?: Prisma.InputJsonValue,
  ): Promise<void> {
    await tx.oneTimeToken.create({
      data: {
        userId,
        purpose,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ttlMs),
        payload,
      },
    });
  }

  /** Marca el token com a fet servir de manera atòmica: dues peticions amb el mateix token, només una guanya. */
  async consumeOneTimeToken(
    token: string,
    purpose: OneTimeTokenPurpose,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<OneTimeToken> {
    const tokenHash = hashToken(token);
    const now = new Date();
    const { count } = await tx.oneTimeToken.updateMany({
      where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (count === 0) throw invalidToken();
    return tx.oneTimeToken.findUniqueOrThrow({ where: { tokenHash } });
  }

  private async invalidateOneTimeTokens(
    userId: string,
    purpose: OneTimeTokenPurpose,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.oneTimeToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  private async notifyExistingAccount(email: string, locale?: Locale): Promise<void> {
    const existing = await this.prisma.user.findUnique({ where: { email } });
    await this.sendMail(
      MailTemplates.accountExists(
        email,
        `${this.config.get('APP_PUBLIC_URL', { infer: true })}/login`,
        `${this.config.get('APP_PUBLIC_URL', { infer: true })}/contrasenya-oblidada`,
        existing?.locale ?? locale ?? 'ca',
      ),
    );
  }

  appLink(path: string, token: string): string {
    return `${this.config.get('APP_PUBLIC_URL', { infer: true })}${path}?token=${token}`;
  }

  private backofficeLink(path: string, token: string): string {
    return `${this.config.get('BACKOFFICE_PUBLIC_URL', { infer: true })}${path}?token=${token}`;
  }

  /** Si el correu falla, l'operació no es desfà: l'usuari pot demanar que es torni a enviar. */
  async sendMail(message: MailMessage): Promise<void> {
    try {
      await this.mailer.send(message);
    } catch (error) {
      this.logger.error(`No s'ha pogut enviar el correu "${message.subject}"`, error as Error);
    }
  }
}
