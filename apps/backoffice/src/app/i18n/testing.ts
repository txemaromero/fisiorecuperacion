import type { EnvironmentProviders } from '@angular/core';
import { provideI18n } from './providers';

/**
 * Per als tests de components: la i18n amb el català (el `navigator` de jsdom diu `en-US`, però el
 * backoffice fa servir el català si no s'ha triat cap idioma i el navegador no és castellà ni anglès).
 */
export function provideI18nTesting(): EnvironmentProviders[] {
  try {
    localStorage.setItem('er.bo.locale', 'ca');
  } catch {
    // Res a fer.
  }
  return [provideI18n()];
}
