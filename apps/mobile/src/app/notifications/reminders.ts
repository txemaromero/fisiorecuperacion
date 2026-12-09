import type { PlanSessionView, TeleconsultationView } from '@e-rehab/shared';
import { tr } from '../i18n/i18n.service';

/** Recordatori que s'ha de programar al dispositiu (ADR-048). */
export interface PlannedReminder {
  /** Enter positiu estable (els plugins de notificacions demanen ids numèrics). */
  id: number;
  at: Date;
  title: string;
  body: string;
  /** Ruta de la app que s'obre en tocar-lo. */
  route: string;
}

/** Dies endavant que es programen (es reprogramen cada cop que s'obre la app o canvia el pla). */
export const REMINDER_HORIZON_DAYS = 14;
/** iOS en permet 64 de pendents per app: se'n deixa marge. */
export const MAX_REMINDERS = 50;

/** Id numèric estable (FNV-1a de 31 bits, mai 0) a partir d'una clau de text. */
export function reminderId(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 1 || 1;
}

/** Text en plural («1 hora», «2 hores») en l'idioma de la app. */
function plural(key: string, count: number): string {
  return tr(`${key}.${count === 1 ? 'one' : 'other'}`, { count });
}

function advanceText(minutes: number): string {
  if (minutes % 60 === 0) return plural('notifications.reminders.inHours', minutes / 60);
  return plural('notifications.reminders.inMinutes', minutes);
}

/**
 * Recordatoris de les sessions pendents i de les tele-consultes programades dels pròxims dies, amb
 * l'antelació triada. Els textos no porten dades de salut (es veuen a la pantalla bloquejada): ni el
 * tractament ni el motiu, només l'hora. Són en l'idioma de la app (es reprogramen en canviar-lo).
 */
export function plannedReminders(input: {
  sessions: readonly PlanSessionView[];
  teleconsultations: readonly TeleconsultationView[];
  advanceMinutes: number;
  now: Date;
}): PlannedReminder[] {
  const { advanceMinutes, now } = input;
  const until = now.getTime() + REMINDER_HORIZON_DAYS * 86_400_000;
  const dayBefore = advanceMinutes >= 1440;
  const reminders: PlannedReminder[] = [];
  const add = (key: string, startsAt: string, reminder: Omit<PlannedReminder, 'id' | 'at'>) => {
    const start = new Date(startsAt).getTime();
    const at = start - advanceMinutes * 60_000;
    if (start > until || at <= now.getTime()) return;
    reminders.push({ id: reminderId(key), at: new Date(at), ...reminder });
  };

  const texts = (kind: 'session' | 'tele', time: string) => {
    const key = `notifications.reminders.${kind}`;
    return dayBefore
      ? { title: tr(`${key}.tomorrowTitle`), body: tr(`${key}.tomorrowBody`, { time }) }
      : {
          title: tr(`${key}.soonTitle`, { time }),
          body: tr(`${key}.soonBody`, { when: advanceText(advanceMinutes) }),
        };
  };

  for (const session of input.sessions) {
    if (session.status !== 'PENDING') continue;
    add(`session:${session.id}`, session.scheduledAt, {
      ...texts('session', session.localTime),
      route: `/sessio/${session.id}`,
    });
  }
  for (const tele of input.teleconsultations) {
    if (tele.status !== 'SCHEDULED' || !tele.scheduledAt || !tele.localTime) continue;
    add(`tele:${tele.id}:${tele.scheduledAt}`, tele.scheduledAt, {
      ...texts('tele', tele.localTime),
      route: '/tabs/tele-fisio',
    });
  }
  return reminders.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, MAX_REMINDERS);
}
