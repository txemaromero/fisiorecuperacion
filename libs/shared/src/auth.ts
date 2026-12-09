import type { AppLinks } from './account.js';
import type { PublicSponsor } from './backoffice.js';
import type { Locale } from './locale.js';
import type { ConsentType } from './legal.js';
import type { Role } from './roles.js';

/** Estat del compte (mateixos valors que l'enum `UserStatus` de Prisma). */
export const UserStatus = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  PENDING_GUARDIAN: 'PENDING_GUARDIAN',
  ACTIVE: 'ACTIVE',
  BLOCKED: 'BLOCKED',
  DELETED: 'DELETED',
} as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

/** Política de contrasenyes (NIST SP 800-63B: llargada mínima, sense regles de composició). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Capçalera obligatòria a `/auth/refresh` i `/auth/logout` quan el refresh viatja en cookie (anti-CSRF). */
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_HEADER_VALUE = 'e-rehab';

/** Codis d'error estables de l'API: els clients els fan servir per decidir què mostrar. */
export const ApiErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  ACCOUNT_BLOCKED: 'ACCOUNT_BLOCKED',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  GUARDIAN_REQUIRED: 'GUARDIAN_REQUIRED',
  GUARDIAN_EMAIL_REQUIRED: 'GUARDIAN_EMAIL_REQUIRED',
  GUARDIAN_LOGIN_REQUIRED: 'GUARDIAN_LOGIN_REQUIRED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  CSRF_HEADER_MISSING: 'CSRF_HEADER_MISSING',
  MFA_REQUIRED: 'MFA_REQUIRED',
  MFA_ALREADY_ENABLED: 'MFA_ALREADY_ENABLED',
  INVALID_MFA_CODE: 'INVALID_MFA_CODE',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  CONSENT_OUTDATED: 'CONSENT_OUTDATED',
  GOOGLE_DISABLED: 'GOOGLE_DISABLED',
  INVALID_GOOGLE_TOKEN: 'INVALID_GOOGLE_TOKEN',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  SELF_VALIDATION: 'SELF_VALIDATION',
  CONTENT_NOT_EDITABLE: 'CONTENT_NOT_EDITABLE',
  CONTENT_INCOMPLETE: 'CONTENT_INCOMPLETE',
  CONFLICT: 'CONFLICT',
  MEDIA_REJECTED: 'MEDIA_REJECTED',
  PLAN_CONFLICT: 'PLAN_CONFLICT',
  SESSION_NOT_AVAILABLE: 'SESSION_NOT_AVAILABLE',
  /** El tutor pot llegir el xat del menor, però no escriure-hi (ADR-037). */
  CHAT_READ_ONLY: 'CHAT_READ_ONLY',
  /** El cos de la petició supera `JSON_BODY_LIMIT` (ADR-067). */
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

/** Cos de les respostes d'error de l'API. */
export interface ApiErrorBody {
  statusCode: number;
  code: ApiErrorCode;
  message: string;
  /** Detalls opcionals (p. ex., camps invàlids o segons fins a desbloquejar). */
  details?: Record<string, unknown>;
}

/** Usuari autenticat, tal com el veuen els clients. */
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: UserStatus;
  locale: Locale;
  emailVerified: boolean;
  totpEnabled: boolean;
}

export interface SessionResponse {
  kind: 'session';
  accessToken: string;
  /** ISO 8601. */
  accessTokenExpiresAt: string;
  user: AuthUser;
  /**
   * Només per a clients natius (capçalera `X-Client: native`, Fase 9). Els clients web el reben
   * en una cookie httpOnly i aquí no apareix (ADR-016).
   */
  refreshToken?: string;
}

/** Els professionals han de completar el segon factor (o donar-lo d'alta) abans de rebre la sessió. */
export interface MfaChallengeResponse {
  kind: 'mfa';
  mfaToken: string;
  enrollmentRequired: boolean;
}

/** Inici de sessió amb Google d'algú sense compte: cal completar el registre (data de naixement i consentiments). */
export interface GoogleSignupResponse {
  kind: 'signup';
  signupToken: string;
  email: string;
  fullName: string;
}

/** Registre d'un menor completat: el compte queda pendent del tutor (RF-LEG-2). */
export interface GuardianPendingResponse {
  kind: 'guardian_pending';
}

export type LoginResponse = SessionResponse | MfaChallengeResponse;
export type GoogleLoginResponse = LoginResponse | GoogleSignupResponse;
export type GoogleCompleteResponse = SessionResponse | GuardianPendingResponse;

/** Alta del TOTP: secret per introduir-lo a mà, URI `otpauth://` i codi QR. */
export interface TotpSetupResponse {
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}

/** En activar el TOTP s'obre la sessió i es mostren, una sola vegada, els codis de recuperació. */
export interface TotpEnableResponse extends SessionResponse {
  recoveryCodes: string[];
}

/** Resposta genèrica de les operacions que no revelen si un email existeix (registre, recuperació). */
export interface AcceptedResponse {
  accepted: true;
}

/** Vista prèvia d'una invitació de tutor (`GET /guardian/invitations/:token`). */
export interface GuardianInvitationPreview {
  minorName: string;
  guardianEmail: string;
  /** Si ja hi ha un compte amb l'email del tutor, cal iniciar sessió abans d'acceptar. */
  guardianHasAccount: boolean;
  expiresAt: string;
}

export interface GuardianAcceptResponse {
  /** Cert si el menor ja pot iniciar sessió (també ha confirmat el seu email). */
  minorActive: boolean;
  /** Sessió del tutor si el compte s'acaba de crear. */
  session?: SessionResponse;
}

/** Menor vinculat a un tutor (`GET /me/wards`). */
export interface WardSummary {
  id: string;
  fullName: string;
  birthDate: string;
  status: UserStatus;
  /** Textos que el tutor ha de tornar a acceptar en nom del menor (RF-LEG-2, ADR-058). */
  pendingConsents?: ConsentType[];
}

/** `GET /me`: l'usuari, el seu perfil de pacient (si en té) i els consentiments pendents. */
export interface MeResponse {
  user: AuthUser;
  patient: {
    birthDate: string;
    heightCm: number | null;
    weightKg: number | null;
    usualSport: string | null;
    /** URL signada de la foto de perfil (RF-12). */
    photoUrl: string | null;
    /** Tutor vinculat (menors de 16 anys). */
    guardian: { fullName: string } | null;
  } | null;
  /** Email nou pendent de confirmar (RF-12). */
  pendingEmail: string | null;
  /** Té contrasenya (si no, el compte és de Google i la supressió es confirma escrivint una paraula). */
  hasPassword: boolean;
  /** Consentiments obligatoris que cal (tornar a) acceptar abans de continuar. */
  pendingConsents: ConsentType[];
  /** Nombre de menors a càrrec (tutors). */
  wardsCount: number;
}

/** Configuració pública per als clients (`GET /config`). */
export interface PublicConfig {
  /** Client ID web de Google; null si l'inici de sessió amb Google està desactivat. */
  googleClientId: string | null;
  /** Xarxes de confiança, botigues, suport i web (RF-13). */
  links: AppLinks;
  /** Logotips dels patrocinadors visibles a la pantalla d'inici (RF-01, ADR-062). */
  sponsors: PublicSponsor[];
}
