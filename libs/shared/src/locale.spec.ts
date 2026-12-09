import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, isSupportedLocale } from './locale.js';
import { isProfessionalRole, Role } from './roles.js';

describe('locale', () => {
  it('defaults to Catalan', () => {
    expect(DEFAULT_LOCALE).toBe('ca');
  });

  it('recognises supported locales only', () => {
    expect(isSupportedLocale('es')).toBe(true);
    expect(isSupportedLocale('fr')).toBe(false);
  });
});

describe('roles', () => {
  it('flags backoffice roles as professional', () => {
    expect(isProfessionalRole(Role.PHYSIO)).toBe(true);
    expect(isProfessionalRole(Role.ADMIN)).toBe(true);
    expect(isProfessionalRole(Role.PATIENT)).toBe(false);
    expect(isProfessionalRole(Role.GUARDIAN)).toBe(false);
  });
});
