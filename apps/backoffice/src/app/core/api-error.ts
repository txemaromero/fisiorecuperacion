import { HttpErrorResponse } from '@angular/common/http';
import {
  type ApiErrorBody,
  type ApiErrorCode,
  apiErrorMessage,
  NETWORK_ERROR,
  UNEXPECTED_ERROR,
} from '@e-rehab/shared';
import { activeLocale } from '../i18n/i18n.service';

/** Cos d'error de l'API (`ApiErrorBody`) o null si l'error no ve de l'API. */
export function apiErrorOf(error: unknown): ApiErrorBody | null {
  if (error instanceof HttpErrorResponse && error.error && typeof error.error === 'object') {
    const body = error.error as Partial<ApiErrorBody>;
    if (typeof body.code === 'string') return body as ApiErrorBody;
  }
  return null;
}

export function apiErrorCode(error: unknown): ApiErrorCode | null {
  return apiErrorOf(error)?.code ?? null;
}

/** Missatge per mostrar a l'usuari, en l'idioma del backoffice (ADR-059, ADR-089). */
export function errorMessage(error: unknown): string {
  const locale = activeLocale();
  const body = apiErrorOf(error);
  if (body) return apiErrorMessage(body, locale);
  if (error instanceof HttpErrorResponse && error.status === 0) return NETWORK_ERROR[locale];
  return UNEXPECTED_ERROR[locale];
}
