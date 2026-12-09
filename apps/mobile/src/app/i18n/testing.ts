import type { EnvironmentProviders } from '@angular/core';
import { provideI18n } from './providers';

/**
 * Per als tests de components: la i18n amb el català (el `navigator` de jsdom diu `en-US`, però la app
 * fa servir el català si no s'ha triat cap idioma i el dispositiu no és castellà ni anglès; aquí es fixa).
 */
export function provideI18nTesting(): EnvironmentProviders[] {
  try {
    localStorage.setItem('er.locale', 'ca');
  } catch {
    // Res a fer.
  }
  return [provideI18n()];
}
