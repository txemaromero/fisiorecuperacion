import {
  type AppUsageMetrics,
  type BoMetrics,
  INTL_LOCALE,
  type Locale,
  RATING_MAX,
} from '@e-rehab/shared';
import { activeLocale, tr } from '../i18n/i18n.service';

/*
 * Ajudants purs del tauler de mètriques (RF-BO-8, ADR-064). Els textos es llegeixen en l'idioma actiu
 * cada vegada (dins d'un `computed` es tornen a calcular en canviar d'idioma).
 */

/** Període AAAA-MM-DD, inclusiu (hora local, com l'API). */
export interface Period {
  from: string;
  to: string;
}

/** Accessos ràpids del selector de període. */
export const PRESET_DAYS = [7, 30, 90] as const;
/** Per defecte, els últims 30 dies (com l'API si no rep `from`/`to`). */
export const DEFAULT_DAYS = 30;
/** L'API admet com a màxim un any. */
export const MAX_PERIOD_DAYS = 366;

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const toUtc = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Suma (o resta) dies a una data AAAA-MM-DD. */
export function addDays(date: string, days: number): string {
  return new Date(toUtc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Dies del període, comptant-hi el primer i el darrer. */
export function periodDays({ from, to }: Period): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS) + 1;
}

/** Els últims `days` dies fins a `today` (inclòs). */
export function lastDays(days: number, today: string): Period {
  return { from: addDays(today, -(days - 1)), to: today };
}

export function defaultPeriod(today: string): Period {
  return lastDays(DEFAULT_DAYS, today);
}

export type PeriodError = 'required' | 'order' | 'tooLong';

/** Per què no es pot demanar el període (o null si és vàlid). */
export function periodError(period: Period): PeriodError | null {
  if (!DATE.test(period.from) || !DATE.test(period.to)) return 'required';
  if (Number.isNaN(toUtc(period.from)) || Number.isNaN(toUtc(period.to))) return 'required';
  if (period.from > period.to) return 'order';
  return periodDays(period) > MAX_PERIOD_DAYS ? 'tooLong' : null;
}

/** L'accés ràpid que correspon al període (si acaba avui i en dura 7, 30 o 90). */
export function presetOf(period: Period, today: string): number | null {
  if (period.to !== today) return null;
  const days = periodDays(period);
  return PRESET_DAYS.find((preset) => preset === days) ?? null;
}

/** Enter amb els separadors de l'idioma. */
export function formatCount(value: number, locale: Locale = activeLocale()): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale]).format(value);
}

/** Nombre amb decimals fixos («7,8»). */
export function formatDecimal(
  value: number,
  locale: Locale = activeLocale(),
  decimals = 1,
): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Proporció de 0 a 1 → «82,5 %» (un decimal); null si no n'hi ha dades. */
export function formatRatio(ratio: number | null, locale: Locale = activeLocale()): string | null {
  if (ratio === null) return null;
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(ratio);
}

/** Percentatge de 0 a 100 → «91,4 %». */
export function formatPercent(
  percent: number | null,
  locale: Locale = activeLocale(),
): string | null {
  return percent === null ? null : formatRatio(percent / 100, locale);
}

/** Minuts → «45 min», «2 h», «1 h 5 min»; null si no n'hi ha dades. */
export function formatMinutes(minutes: number | null): string | null {
  if (minutes === null) return null;
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return tr('metrics.duration.minutes', { m });
  if (m === 0) return tr('metrics.duration.hours', { h });
  return tr('metrics.duration.hoursMinutes', { h, m });
}

/** `clau.one` amb 1 i `clau.other` amb la resta (sense injecció). */
function trPlural(key: string, count: number, locale: Locale): string {
  return tr(`${key}.${count === 1 ? 'one' : 'other'}`, { count: formatCount(count, locale) });
}

export type MetricKey =
  | 'active'
  | 'adherence'
  | 'sessions'
  | 'rating'
  | 'response'
  | 'sla'
  | 'escalations'
  | 'appUsers'
  | 'appDays';

/** Targeta d'un indicador: el valor és null quan no n'hi ha dades («—»). */
export interface MetricTile {
  key: MetricKey;
  label: string;
  value: string | null;
  detail: string;
  /** `data-testid` de l'element amb el valor (per als e2e). */
  testId: string | null;
}

/** Indicadors del tauler en l'ordre en què es mostren. */
export function metricTiles(m: BoMetrics, locale: Locale = activeLocale()): MetricTile[] {
  const count = (value: number) => formatCount(value, locale);
  const t = (key: string, params?: Record<string, unknown>) => tr(`metrics.tiles.${key}`, params);
  return [
    {
      key: 'active',
      label: t('active.label'),
      value: t('active.value', {
        active: count(m.patients.active),
        total: count(m.patients.total),
      }),
      detail: t('active.detail'),
      testId: 'metric-active',
    },
    {
      key: 'adherence',
      label: t('adherence.label'),
      value: formatRatio(m.sessions.adherence, locale),
      detail: t('adherence.detail'),
      testId: 'metric-adherence',
    },
    {
      key: 'sessions',
      label: t('sessions.label'),
      value: count(m.sessions.completed),
      detail: t('sessions.detail', {
        missed: count(m.sessions.missed),
        scheduled: count(m.sessions.scheduled),
      }),
      testId: null,
    },
    {
      key: 'rating',
      label: t('rating.label'),
      value:
        m.ratings.average === null
          ? null
          : t('rating.value', {
              value: formatDecimal(m.ratings.average, locale),
              max: RATING_MAX,
            }),
      detail: trPlural('metrics.tiles.rating.count', m.ratings.count, locale),
      testId: 'metric-rating',
    },
    {
      key: 'response',
      label: t('response.label'),
      value: formatMinutes(m.chat.meanFirstResponseMinutes),
      detail: [
        trPlural('metrics.tiles.response.answered', m.chat.answered, locale),
        trPlural('metrics.tiles.response.waiting', m.chat.waiting, locale),
      ].join(' · '),
      testId: 'metric-response',
    },
    {
      key: 'sla',
      label: t('sla.label'),
      value: formatPercent(m.chat.withinSlaPercent, locale),
      detail: t('sla.detail', { hours: count(m.chat.slaHours) }),
      testId: 'metric-sla',
    },
    {
      key: 'escalations',
      label: t('escalations.label'),
      value: count(m.escalations),
      detail: t('escalations.detail'),
      testId: null,
    },
  ];
}

// ---------------------------------------------------------------------------
// Ús de l'app (analítica pròpia amb consentiment, ADR-073)
// ---------------------------------------------------------------------------

/**
 * Pantalles conegudes de l'app del pacient: plantilla de la ruta (`apps/mobile/src/app/app.routes.ts`
 * i les rutes filles de les pestanyes) → clau del nom a `metrics.usage.screens`.
 */
export const APP_SCREENS: Readonly<Record<string, string>> = {
  '/tabs/inici': 'home',
  '/tabs/exercicis': 'catalog',
  '/tabs/exercicis/zona/:slug': 'catalogZone',
  '/tabs/exercicis/tractament/:id': 'catalogTreatment',
  '/tabs/xat': 'chat',
  '/tabs/tele-fisio': 'tele',
  '/tabs/calendari': 'calendar',
  '/tabs/configuracio': 'settings',
  '/benvinguda': 'onboarding',
  '/login': 'login',
  '/registre': 'register',
  '/verificar-email': 'verifyEmail',
  '/contrasenya-oblidada': 'forgotPassword',
  '/restablir-contrasenya': 'resetPassword',
  '/tutor': 'guardian',
  '/legal/:type': 'legal',
  '/consentiments': 'consents',
  '/perfil': 'profile',
  '/sessio/:id': 'session',
  '/sessio/:id/valoracio': 'feedback',
  '/questionari/:planId': 'questionnaire',
  '/configuracio/xarxes': 'social',
  '/configuracio/ajuda': 'help',
  '/configuracio/privadesa': 'privacy',
  '/configuracio/notificacions': 'notifications',
  '/configuracio/historial': 'history',
  '/configuracio/drets': 'rights',
  '/configuracio/menors': 'wards',
  '/configuracio/menors/:id': 'ward',
  '/confirmar-email': 'confirmEmail',
  '/exercici/:id': 'exercise',
};

/**
 * Nom llegible d'una pantalla de l'app; null si no és cap de les conegudes (es mostra la plantilla).
 * Les rutes amb camí buit (`/tabs/exercicis/`) poden deixar barres sobreres: no compten.
 */
export function screenName(screen: string): string | null {
  const template = screen.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
  const key = Object.hasOwn(APP_SCREENS, template) ? APP_SCREENS[template] : undefined;
  return key ? tr(`metrics.usage.screens.${key}`) : null;
}

/** Hi ha dades d'ús en el període. */
export function hasUsage(usage: AppUsageMetrics): boolean {
  return usage.activeUsers > 0 || usage.screens.length > 0;
}

/** Targetes de l'ús de l'app: persones actives i mitjana de dies d'ús. */
export function usageTiles(usage: AppUsageMetrics, locale: Locale = activeLocale()): MetricTile[] {
  const t = (key: string) => tr(`metrics.usage.tiles.${key}`);
  return [
    {
      key: 'appUsers',
      label: t('users.label'),
      value: formatCount(usage.activeUsers, locale),
      detail: t('users.detail'),
      testId: 'metric-app-users',
    },
    {
      key: 'appDays',
      label: t('days.label'),
      value:
        usage.averageActiveDays === null ? null : formatDecimal(usage.averageActiveDays, locale),
      detail: t('days.detail'),
      testId: 'metric-app-days',
    },
  ];
}

export interface UsageRow {
  /** Plantilla de la ruta (es mostra si no en coneixem el nom). */
  screen: string;
  name: string | null;
  views: string;
  users: string;
}

/** Files de la taula de pantalles, en l'ordre de l'API (les més vistes primer). */
export function usageRows(usage: AppUsageMetrics, locale: Locale = activeLocale()): UsageRow[] {
  return usage.screens.map((row) => ({
    screen: row.screen,
    name: screenName(row.screen),
    views: formatCount(row.views, locale),
    users: formatCount(row.users, locale),
  }));
}

/** Indicadors del resum de la safata de l'administració. */
export const SUMMARY_KEYS: readonly MetricKey[] = ['adherence', 'sla', 'response', 'active'];

/** Marques de l'eix vertical: de 0 fins a un valor rodó ≥ `max` (comptes enters). */
export function niceTicks(max: number, target = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / target;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((f) => f * magnitude).find((s) => s >= raw) ?? raw);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return ticks;
}

export interface DailyTotals {
  completed: number;
  missed: number;
  /** El dia amb més sessions perdudes (el primer, si n'hi ha diversos); null si no n'hi ha cap. */
  peakMissed: { date: string; count: number } | null;
}

export function dailyTotals(daily: BoMetrics['daily']): DailyTotals {
  let completed = 0;
  let missed = 0;
  let peakMissed: DailyTotals['peakMissed'] = null;
  for (const day of daily) {
    completed += day.completed;
    missed += day.missed;
    if (day.missed > 0 && (!peakMissed || day.missed > peakMissed.count)) {
      peakMissed = { date: day.date, count: day.missed };
    }
  }
  return { completed, missed, peakMissed };
}
