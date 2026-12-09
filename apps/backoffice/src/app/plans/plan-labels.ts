import {
  type AlertType,
  INTL_LOCALE,
  type Locale,
  type PlanDecision,
  type PlanStatus,
  type PlanView,
  type ResolutionAction,
  type SessionStatus,
} from '@e-rehab/shared';
import { activeLocale, tr } from '../i18n/i18n.service';

/*
 * Etiquetes dels plans en l'idioma actiu (ADR-059). Són funcions (o propietats que es llegeixen en el
 * moment d'usar-les): dins d'un `computed` o d'una plantilla es tornen a calcular en canviar d'idioma.
 */

export function planStatusLabel(status: PlanStatus): string {
  return tr(`plans.status.${status}`);
}

export function sessionStatusLabel(status: SessionStatus): string {
  return tr(`plans.sessionStatus.${status}`);
}

export function alertTypeLabel(type: AlertType): string {
  return tr(`plans.alertType.${type}`);
}

export function resolutionActionLabel(action: ResolutionAction): string {
  return tr(`plans.resolution.${action}`);
}

export function decisionLabel(decision: PlanDecision): string {
  return tr(`plans.decision.${decision}`);
}

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export interface WeekdayOption {
  /** 1 = dilluns … 7 = diumenge (ISO). */
  readonly value: number;
  readonly short: string;
  readonly long: string;
}

/** Dies de la setmana: el text es llegeix en l'idioma actiu cada vegada que es fa servir. */
export const WEEKDAY_OPTIONS: readonly WeekdayOption[] = WEEKDAY_KEYS.map((key, index) => ({
  value: index + 1,
  get short() {
    return tr(`plans.weekdays.short.${key}`);
  },
  get long() {
    return tr(`plans.weekdays.long.${key}`);
  },
}));

/** "dl, dc, dv a les 18:00". */
export function scheduleLabel(weekdays: readonly number[], time: string): string {
  const selected = WEEKDAY_KEYS.filter((_, i) => weekdays.includes(i + 1));
  if (selected.length === WEEKDAY_KEYS.length) return tr('plans.schedule.everyDay', { time });
  const days = selected.map((key) => tr(`plans.weekdays.inList.${key}`)).join(', ');
  return tr('plans.schedule.days', { days, time });
}

export function adherenceLabel(plan: Pick<PlanView, 'progress'>): string {
  const value = plan.progress.adherence;
  return value === null ? '—' : tr('plans.adherence', { value: Math.round(value * 100) });
}

/** Data local AAAA-MM-DD (o instant ISO, se'n pren el dia) → "16/11/2026" amb el format de l'idioma. */
export function shortDate(date: string, locale: Locale = activeLocale()): string {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)));
}

/** Avui a Europe/Madrid (AAAA-MM-DD). */
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Text d'una resposta del qüestionari. */
export function answerLabel(value: unknown): string {
  if (value === true) return tr('common.yes');
  if (value === false) return tr('common.no');
  if (value === undefined || value === null || value === '') return '—';
  return String(value);
}
