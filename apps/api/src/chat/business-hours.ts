import type { ChatSettings } from '@e-rehab/shared';
import { addLocalDays, atLocal, isoWeekdayOf, localDateOf } from '../plans/local-time';

type Hours = Pick<ChatSettings, 'openDays' | 'openTime' | 'closeTime'>;

/** Obertura i tancament d'un dia local, si aquell dia s'atén. "24:00" = mitjanit de l'endemà. */
function window(date: string, hours: Hours): { open: Date; close: Date } | null {
  if (!hours.openDays.includes(isoWeekdayOf(date))) return null;
  const open = atLocal(date, hours.openTime);
  const close =
    hours.closeTime === '24:00'
      ? atLocal(addLocalDays(date, 1), '00:00')
      : atLocal(date, hours.closeTime);
  return close > open ? { open, close } : null;
}

/** Horari d'atenció del xat (ADR-039), en hora de Madrid i també en els canvis d'horari. */
export function isOpen(now: Date, hours: Hours): boolean {
  const today = window(localDateOf(now), hours);
  return !!today && now >= today.open && now < today.close;
}

/**
 * Inici del període tancat actual (el darrer tancament), o null si ara és obert. Si no s'atén cap dia,
 * el període tancat no té inici (`new Date(0)`): només hi haurà una resposta automàtica.
 */
export function closedSince(now: Date, hours: Hours): Date | null {
  if (isOpen(now, hours)) return null;
  const today = localDateOf(now);
  for (let back = 0; back <= 7; back++) {
    const day = window(addLocalDays(today, -back), hours);
    if (day && day.close <= now) return day.close;
  }
  return new Date(0);
}

/** Pròxima obertura (o null si no s'atén cap dia). */
export function nextOpening(now: Date, hours: Hours): Date | null {
  const today = localDateOf(now);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = window(addLocalDays(today, ahead), hours);
    if (day && day.open > now) return day.open;
  }
  return null;
}

/** "HH:mm" → minuts (per validar que l'obertura és abans del tancament). */
export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
}
