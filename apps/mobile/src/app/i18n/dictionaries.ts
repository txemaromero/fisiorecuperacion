import { type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';
import type { Texts } from './define';
import { auth } from './texts/auth';
import { catalog } from './texts/catalog';
import { chat } from './texts/chat';
import { common } from './texts/common';
import { home } from './texts/home';
import { legal } from './texts/legal';
import { notifications } from './texts/notifications';
import { offline } from './texts/offline';
import { plan } from './texts/plan';
import { settings } from './texts/settings';
import { tele } from './texts/tele';
import { ui } from './texts/ui';

/** Àrees de textos de la app: la clau és el prefix (`home.today`, `chat.title`…). */
const AREAS = {
  common,
  auth,
  catalog,
  chat,
  home,
  legal,
  notifications,
  offline,
  plan,
  settings,
  tele,
  ui,
} as const;

/** Diccionaris complets per idioma (tots a la app: funcionen sense connexió). */
export const DICTIONARIES = Object.fromEntries(
  SUPPORTED_LOCALES.map((locale) => [
    locale,
    Object.fromEntries(Object.entries(AREAS).map(([name, texts]) => [name, texts[locale]])),
  ]),
) as Record<Locale, Texts>;

/** Totes les claves d'un diccionari (`a.b.c`), per als tests. */
export function keysOf(texts: Texts, prefix = ''): string[] {
  return Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`),
  );
}
