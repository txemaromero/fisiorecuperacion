/** Rols de l'aplicació. */
export const Role = {
  PATIENT: 'PATIENT',
  GUARDIAN: 'GUARDIAN',
  PHYSIO: 'PHYSIO',
  CONTENT_EDITOR: 'CONTENT_EDITOR',
  ADMIN: 'ADMIN',
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const ROLES: readonly Role[] = Object.values(Role);

/** Rols que accedeixen al backoffice i que requereixen TOTP. */
export const PROFESSIONAL_ROLES: readonly Role[] = [Role.PHYSIO, Role.CONTENT_EDITOR, Role.ADMIN];

export function isProfessionalRole(role: Role): boolean {
  return PROFESSIONAL_ROLES.includes(role);
}
