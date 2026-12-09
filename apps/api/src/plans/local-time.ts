import { tz, TZDate } from '@date-fns/tz';
import { addDays, format, getISODay, parseISO } from 'date-fns';
import { APP_TIMEZONE } from '@e-rehab/shared';

/**
 * Dates locals (Europe/Madrid) de les sessions (ADR-030). Les dates sense hora es representen com a
 * `AAAA-MM-DD`; els instants, com a `Date` (UTC).
 */
const zone = tz(APP_TIMEZONE);

export function localDateOf(instant: Date): string {
  return format(instant, 'yyyy-MM-dd', { in: zone });
}

export function localTimeOf(instant: Date): string {
  return format(instant, 'HH:mm', { in: zone });
}

/** Instant d'una data i hora locals. Una hora inexistent (canvi d'horari) s'avança. */
export function atLocal(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(new TZDate(y, m - 1, d, hh, mm, APP_TIMEZONE).getTime());
}

/** Inici del dia local d'un instant (00:00 a Madrid), en UTC. */
export function startOfLocalDay(instant: Date): Date {
  return atLocal(localDateOf(instant), '00:00');
}

export function addLocalDays(date: string, days: number): string {
  return format(addDays(parseISO(date), days), 'yyyy-MM-dd');
}

/** Dia de la setmana ISO (1 = dilluns … 7 = diumenge) d'una data local. */
export function isoWeekdayOf(date: string): number {
  return getISODay(parseISO(date));
}

/** `AAAA-MM-DD` ↔ columnes `@db.Date` (Prisma les retorna a les 00:00 UTC). */
export function toDateColumn(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function fromDateColumn(value: Date): string {
  return value.toISOString().slice(0, 10);
}
