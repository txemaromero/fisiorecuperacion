import type { ApiErrorBody } from './auth.js';
import { apiErrorMessage, NETWORK_ERROR, UNEXPECTED_ERROR } from './i18n.js';

/** Missatge en català per a un error de l'API (`apiErrorMessage`). */
export function apiErrorMessageCa(body: ApiErrorBody): string {
  return apiErrorMessage(body, 'ca');
}

export const NETWORK_ERROR_CA = NETWORK_ERROR.ca;
export const UNEXPECTED_ERROR_CA = UNEXPECTED_ERROR.ca;
