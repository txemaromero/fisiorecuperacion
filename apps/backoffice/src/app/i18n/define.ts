import type { Locale } from '@e-rehab/shared';

/** Arbre de textos: cada fulla és un text (amb `{{paràmetres}}` si cal). */
export interface Texts {
  readonly [key: string]: string | Texts;
}

/** La mateixa forma que el català, amb textos qualssevol: si falta o sobra una clau, no compila. */
export type SameShape<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : SameShape<T[K]>;
};

/**
 * Textos d'una àrea del backoffice en els tres idiomes, un al costat de l'altre (ADR-051, ADR-059). El català és la
 * font: el castellà i l'anglès han de tenir exactament les mateixes claus.
 */
export function defineTexts<const T extends Texts>(texts: {
  ca: T;
  es: SameShape<T>;
  en: SameShape<T>;
}): Record<Locale, Texts> {
  return texts as Record<Locale, Texts>;
}
