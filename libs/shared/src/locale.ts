/** Idiomes suportats: català (per defecte), castellà i anglès. */
export const SUPPORTED_LOCALES = ['ca', 'es', 'en'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'ca';

export function isSupportedLocale(value: string): value is Locale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}
