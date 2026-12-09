import type { AuthUser, Role } from '@e-rehab/shared';
import type { User } from '../generated/prisma/client';

/** Usuari autenticat d'una petició (`request.user`), extret de l'access token. */
export interface AuthPrincipal {
  id: string;
  role: Role;
  /** Quan es va emetre l'access token (segons); serveix per invalidar els anteriors a un bloqueig. */
  issuedAt?: number;
}

export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    locale: user.locale,
    emailVerified: user.emailVerifiedAt !== null,
    totpEnabled: user.totpEnabledAt !== null,
  };
}

/** Nom de la cookie httpOnly del refresh token (ADR-016). */
export const REFRESH_COOKIE = 'er_rt';

/** Capçalera amb què l'app nativa (Capacitor, Fase 9) demana el refresh token al cos de la resposta. */
export const NATIVE_CLIENT_HEADER = 'x-client';
