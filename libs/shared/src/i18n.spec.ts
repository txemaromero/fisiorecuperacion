import { describe, expect, it } from 'vitest';
import { ApiErrorCode } from './auth.js';
import {
  advanceLabel,
  apiErrorMessage,
  errorText,
  knownErrorCodes,
  autoReply,
  chatHoursText,
  localeFromHeader,
  longDate,
  slaText,
} from './i18n.js';
import { autoReplyText, describeChatHours } from './chat.js';
import { apiErrorMessageCa } from './errors.js';

describe('shared i18n', () => {
  it('picks the first supported language of an Accept-Language header', () => {
    expect(localeFromHeader('es-ES,es;q=0.9,en;q=0.8')).toBe('es');
    expect(localeFromHeader('fr-FR,en;q=0.5,ca;q=0.7')).toBe('ca');
    expect(localeFromHeader('de')).toBeNull();
    expect(localeFromHeader(undefined)).toBeNull();
  });

  it('writes long dates in every language', () => {
    expect(longDate('2026-11-16', 'ca')).toBe('dilluns, 16 de novembre');
    expect(longDate('2026-10-01', 'ca')).toBe('dijous, 1 d’octubre');
    expect(longDate('2026-11-16', 'es')).toBe('lunes, 16 de noviembre');
    expect(longDate('2026-11-16', 'en')).toBe('Monday, 16 November');
  });

  it('shows the server message, already in the request language (ADR-089)', () => {
    const conflict = {
      statusCode: 409,
      code: 'SESSION_NOT_AVAILABLE',
      message: 'Aquesta sesión todavía no toca',
    } as const;
    expect(apiErrorMessage(conflict, 'es')).toBe('Aquesta sesión todavía no toca');
    expect(apiErrorMessage({ ...conflict, message: 'Not yet' }, 'en')).toBe('Not yet');
    // Sense missatge, el text genèric del codi.
    expect(apiErrorMessage({ ...conflict, message: ' ' }, 'ca')).toBe(
      'Aquesta sessió no està disponible ara mateix.',
    );
    expect(apiErrorMessage({ ...conflict, message: '' }, 'en')).toBe(
      'This session is not available right now.',
    );
  });

  it('keeps the app text for the codes that have one', () => {
    const notVerified = {
      statusCode: 403,
      code: 'EMAIL_NOT_VERIFIED',
      message: "Cal confirmar l'email abans d'iniciar sessió",
    } as const;
    expect(apiErrorMessage(notVerified, 'ca')).toContain('Revisa la safata');
    expect(apiErrorMessage(notVerified, 'es')).toContain('Revisa la bandeja');
    expect(apiErrorMessage(notVerified, 'en')).toContain('Check your inbox');
    const locked = {
      statusCode: 423,
      code: 'ACCOUNT_LOCKED',
      message: '',
      details: { retryAfterSeconds: 90 },
    } as const;
    expect(apiErrorMessage(locked, 'en')).toBe('Too many failed attempts. Try again in 2 minutes.');
    expect(apiErrorMessageCa(locked)).toContain("d'aquí a 2 minuts");
  });

  it('has a text for every API error code in every language', () => {
    // ACCOUNT_LOCKED es compon amb els minuts que falten (lockedMessage).
    const codes = Object.values(ApiErrorCode).filter((code) => code !== 'ACCOUNT_LOCKED');
    for (const locale of ['ca', 'es', 'en'] as const) {
      const known = new Set(knownErrorCodes(locale));
      expect(codes.filter((code) => !known.has(code))).toEqual([]);
    }
    expect(errorText('NOT_FOUND', 'es')).toBe('No se ha encontrado lo que buscas.');
    expect(errorText('ACCOUNT_LOCKED', 'en')).toBe('Something went wrong. Please try again.');
  });

  it('labels reminder advances and the chat hours', () => {
    expect(advanceLabel(15, 'es')).toBe('15 minutos antes');
    expect(advanceLabel(60, 'en')).toBe('1 hour before');
    expect(advanceLabel(1440, 'ca')).toBe('1 dia abans');
    const settings = {
      openDays: [1, 2, 3, 4, 5],
      openTime: '08:00',
      closeTime: '20:00',
      slaHours: 48,
    } as Parameters<typeof autoReply>[0];
    expect(chatHoursText(settings, 'es')).toBe('de lunes a viernes, de 8:00 a 20:00');
    expect(chatHoursText(settings, 'en')).toBe('Monday to Friday, 8:00 to 20:00');
    expect(describeChatHours(settings)).toBe('de dilluns a divendres, de 8:00 a 20:00');
    expect(slaText(36, 'en')).toBe('36 hours');
    expect(autoReplyText(settings)).toBe(autoReply(settings, 'ca'));
    expect(autoReply(settings, 'es')).toContain('como máximo, en 2 días');
  });
});
