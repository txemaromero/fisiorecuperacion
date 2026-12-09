import {
  APP_TIMEZONE,
  isoWeekdayCa,
  type Locale,
  longDate as localizedLongDate,
  MONTHS,
  MONTHS_CA,
  type SessionStatus,
  WEEKDAYS_CA,
} from '@e-rehab/shared';
import { activeLocale } from '../../i18n/i18n.service';

/**
 * Dates locals com a text AAAA-MM-DD (les mateixes que fa servir l'API, ADR-030). Els càlculs es fan
 * en UTC perquè no depenguin de la zona horària del dispositiu.
 */
export { MONTHS_CA, WEEKDAYS_CA };

/** Capçalera del calendari (RF-10): dilluns primer. */
export const WEEKDAYS_SHORT_CA = ['DL', 'DT', 'DC', 'DJ', 'DV', 'DS', 'DG'] as const;

/** Capçalera del calendari en cada idioma (dilluns primer). */
export const WEEKDAYS_SHORT: Record<Locale, readonly string[]> = {
  ca: WEEKDAYS_SHORT_CA,
  es: ['L', 'M', 'X', 'J', 'V', 'S', 'D'],
  en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
};

export const SESSION_STATUS_CA: Record<SessionStatus, string> = {
  PENDING: 'Pendent',
  DONE: 'Feta',
  MISSED: 'Perduda',
  SKIPPED: 'Descartada',
};

/** Estat d'una sessió en cada idioma. */
export const SESSION_STATUS_LABELS: Record<Locale, Record<SessionStatus, string>> = {
  ca: SESSION_STATUS_CA,
  es: { PENDING: 'Pendiente', DONE: 'Hecha', MISSED: 'Perdida', SKIPPED: 'Descartada' },
  en: { PENDING: 'Pending', DONE: 'Done', MISSED: 'Missed', SKIPPED: 'Skipped' },
};

/** «Feta», «Hecha», «Done»… en l'idioma indicat (per defecte, el de la app). */
export function sessionStatusLabelFor(
  status: SessionStatus,
  locale: Locale = activeLocale(),
): string {
  return SESSION_STATUS_LABELS[locale][status];
}

const pad = (n: number) => String(n).padStart(2, '0');

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d ?? 1];
}

/** Avui a Europe/Madrid. */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** AAAA-MM del dia. */
export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, delta: number): string {
  const [y, m] = parts(month);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-${pad(daysInMonth(month))}` };
}

/** 1 = dilluns … 7 = diumenge. */
export const isoWeekday = isoWeekdayCa;

/** "novembre de 2026" · "noviembre de 2026" · "November 2026" (per defecte, en l'idioma de la app). */
export function monthTitle(month: string, locale: Locale = activeLocale()): string {
  const [y, m] = parts(month);
  const name = MONTHS[locale][m - 1];
  return locale === 'en' ? `${name} ${y}` : `${name} de ${y}`;
}

/** "dilluns, 16 de novembre" (per defecte, en l'idioma de la app). */
export function longDate(date: string, locale: Locale = activeLocale()): string {
  return localizedLongDate(date, locale);
}

/** Setmanes del mes (dilluns primer); null als forats d'abans i després. */
export function monthGrid(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const cells: (string | null)[] = Array.from({ length: isoWeekday(first) - 1 }, () => null);
  for (let d = 1; d <= daysInMonth(month); d++) cells.push(`${month}-${pad(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
