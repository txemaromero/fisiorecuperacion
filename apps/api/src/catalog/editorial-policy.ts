import { HttpStatus } from '@nestjs/common';
import {
  ApiErrorCode,
  type ContentStatus,
  EDITORIAL_TRANSITIONS,
  type Role,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException, type ErrorText } from '../common/api-exception';

/** Creen, editen i publiquen contingut. */
export const EDITOR_ROLES: readonly Role[] = ['CONTENT_EDITOR', 'ADMIN'];
/** Poden revisar i validar (professionals sanitaris de l'equip, RF-BO-6). */
export const REVIEWER_ROLES: readonly Role[] = ['PHYSIO', 'CONTENT_EDITOR', 'ADMIN'];

export interface TransitionRequest {
  from: ContentStatus;
  to: ContentStatus;
  actor: AuthPrincipal;
  authorId: string;
  validatedById: string | null;
}

const forbidden = (message: ErrorText): ApiException =>
  new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, message);

/**
 * Regles del flux editorial (ADR-026), sense dependències: es poden provar soles.
 * - Només les transicions de `EDITORIAL_TRANSITIONS`.
 * - Valida un professional diferent de l'autor (cocreació).
 * - Només es publica el que ha validat algú que no n'és l'autor.
 */
export function assertTransition({
  from,
  to,
  actor,
  authorId,
  validatedById,
}: TransitionRequest): void {
  if (!EDITORIAL_TRANSITIONS[from].includes(to)) {
    throw new ApiException(
      HttpStatus.CONFLICT,
      ApiErrorCode.INVALID_TRANSITION,
      {
        ca: `No es pot passar de ${from} a ${to}`,
        es: `No se puede pasar de ${from} a ${to}`,
        en: `Cannot change from ${from} to ${to}`,
      },
      { from, to, allowed: EDITORIAL_TRANSITIONS[from] },
    );
  }

  const isEditor = EDITOR_ROLES.includes(actor.role);
  const isReviewer = REVIEWER_ROLES.includes(actor.role);

  if (from === 'IN_REVIEW') {
    if (!isReviewer)
      throw forbidden({
        ca: 'Només un professional pot revisar el contingut',
        es: 'Solo un profesional puede revisar el contenido',
        en: 'Only a professional can review the content',
      });
    if (to === 'VALIDATED' && actor.id === authorId) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.SELF_VALIDATION, {
        ca: "L'autor no pot validar el seu propi contingut",
        es: 'El autor no puede validar su propio contenido',
        en: 'Authors cannot validate their own content',
      });
    }
    return;
  }

  if (!isEditor)
    throw forbidden({
      ca: 'Només els editors de contingut poden fer aquest canvi',
      es: 'Solo los editores de contenido pueden hacer este cambio',
      en: 'Only content editors can make this change',
    });

  if (to === 'PUBLISHED' && (!validatedById || validatedById === authorId)) {
    throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.INVALID_TRANSITION, {
      ca: 'Cal la validació d’un professional diferent de l’autor per publicar',
      es: 'Para publicar hace falta la validación de un profesional distinto del autor',
      en: 'Publishing requires validation by a professional other than the author',
    });
  }
}
