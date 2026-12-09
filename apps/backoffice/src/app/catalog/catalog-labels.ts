import {
  ApiErrorCode,
  type BodyView,
  type CocreationGroup,
  type ContentStatus,
  type I18nText,
  type Locale,
  normalizeForSearch,
} from '@e-rehab/shared';
import { apiErrorCode, errorMessage } from '../core/api-error';
import { activeLocale, tr } from '../i18n/i18n.service';

/*
 * Etiquetes del catàleg en l'idioma actiu (ADR-059). Són funcions: dins d'un `computed` o d'una
 * plantilla es tornen a calcular en canviar d'idioma.
 */

export function contentStatusLabel(status: ContentStatus): string {
  return tr(`catalog.status.${status}`);
}

export function bodyViewLabel(view: BodyView): string {
  return tr(`catalog.view.${view}`);
}

export function cocreationGroupLabel(group: CocreationGroup): string {
  return tr(`catalog.group.${group}`);
}

/** Text de contingut (`{ ca, es?, en? }`) en l'idioma actiu, amb el català com a alternativa. */
export function localized(
  text: I18nText | null | undefined,
  locale: Locale = activeLocale(),
): string {
  if (!text) return '';
  const value = text[locale];
  return value?.trim() ? value : text.ca;
}

/** Codis del flux editorial amb un missatge propi del catàleg (en tots tres idiomes). */
const CATALOG_ERRORS: readonly ApiErrorCode[] = [
  ApiErrorCode.SELF_VALIDATION,
  ApiErrorCode.CONTENT_NOT_EDITABLE,
  ApiErrorCode.CONTENT_INCOMPLETE,
  ApiErrorCode.INVALID_TRANSITION,
];

/**
 * Missatge d'un error del catàleg. Els del flux editorial tenen un text propi (a `@e-rehab/shared`
 * només n'hi ha alguns en castellà i anglès); la resta, el d'`errorMessage`.
 */
export function catalogErrorMessage(error: unknown): string {
  const code = apiErrorCode(error);
  return code && CATALOG_ERRORS.includes(code) ? tr(`catalog.errors.${code}`) : errorMessage(error);
}

/** Etiquetes de cerca escrites separades per comes: sense espais sobrers, buits ni repetides. */
export function parseList(text: string): string[] {
  const items = text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  return [...new Set(items)];
}

/** La cerca (normalitzada, ADR-025) apareix en algun dels textos. Una cerca buida ho troba tot. */
export function matchesSearch(
  query: string,
  texts: readonly (string | null | undefined)[],
): boolean {
  const needle = normalizeForSearch(query);
  if (!needle) return true;
  return texts.some((text) => !!text && normalizeForSearch(text).includes(needle));
}

/** Tots els idiomes d'un text traduïble (per buscar-hi). */
export function allLanguages(text: I18nText): string[] {
  return [text.ca, text.es, text.en].filter((value): value is string => !!value);
}
