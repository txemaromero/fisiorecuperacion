import { type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';
import type { Texts } from './define';
import { admin } from './texts/admin';
import { alerts } from './texts/alerts';
import { assessments } from './texts/assessments';
import { auth } from './texts/auth';
import { catalog } from './texts/catalog';
import { chat } from './texts/chat';
import { common } from './texts/common';
import { home } from './texts/home';
import { inbox } from './texts/inbox';
import { metrics } from './texts/metrics';
import { patients } from './texts/patients';
import { plans } from './texts/plans';
import { questionnaires } from './texts/questionnaires';
import { study } from './texts/study';
import { tele } from './texts/tele';

/** Àrees de textos del backoffice: la clau és el prefix (`patients.title`, `chat.reply`…). */
const AREAS = {
  common,
  auth,
  home,
  patients,
  plans,
  chat,
  tele,
  alerts,
  inbox,
  metrics,
  assessments,
  catalog,
  questionnaires,
  admin,
  study,
} as const;

/** Diccionaris complets per idioma. */
export const DICTIONARIES = Object.fromEntries(
  SUPPORTED_LOCALES.map((locale) => [
    locale,
    Object.fromEntries(Object.entries(AREAS).map(([name, texts]) => [name, texts[locale]])),
  ]),
) as Record<Locale, Texts>;

/** Totes les claus d'un diccionari (`a.b.c`), per als tests. */
export function keysOf(texts: Texts, prefix = ''): string[] {
  return Object.entries(texts).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`),
  );
}
