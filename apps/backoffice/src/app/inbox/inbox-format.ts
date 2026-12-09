import type { BoInbox, InboxConversation, Locale } from '@e-rehab/shared';
import { activeLocale, tr } from '../i18n/i18n.service';
import { formatCount, formatDecimal } from '../metrics/metrics-format';

/*
 * Ajudants purs de la safata de treball (RF-BO-1, ADR-060), en l'idioma actiu: dins d'un `computed` o
 * d'una plantilla es tornen a calcular en canviar d'idioma.
 */

const HOUR_MS = 3_600_000;

/** Semàfor del SLA amb text (el color no és l'única senyal): «Vermell · 50 h sense resposta». */
export function slaText(conversation: Pick<InboxConversation, 'level' | 'hoursWaiting'>): string {
  const hours = Math.max(0, Math.floor(conversation.hoursWaiting));
  const waiting =
    hours < 1
      ? tr('inbox.sla.lessThanOne')
      : tr('inbox.sla.waiting', { hours: formatCount(hours) });
  return `${tr(`inbox.sla.${conversation.level}`)} · ${waiting}`;
}

/** Llegenda del semàfor amb els llindars del SLA configurat (ambre a partir de la meitat). */
export function slaLegend(slaHours: number, locale: Locale = activeLocale()): string {
  const amber = slaHours / 2;
  return tr('inbox.conversations.legend', {
    amber: Number.isInteger(amber) ? formatCount(amber, locale) : formatDecimal(amber, locale),
    sla: formatCount(slaHours, locale),
  });
}

/** Antiguitat: «fa menys d’1 h», «fa 5 h» (menys d'un dia) o «fa 3 dies». */
export function ageText(iso: string, now: Date = new Date()): string {
  const hours = Math.floor((now.getTime() - new Date(iso).getTime()) / HOUR_MS);
  if (!(hours >= 1)) return tr('inbox.age.lessThanHour');
  if (hours < 24) return tr('inbox.age.hours', { count: formatCount(hours) });
  const days = Math.floor(hours / 24);
  return tr(`inbox.age.days.${days === 1 ? 'one' : 'other'}`, { count: formatCount(days) });
}

/** Converses de la més antiga a la més nova (la que fa més temps que espera, primer). */
export function oldestFirst(conversations: readonly InboxConversation[]): InboxConversation[] {
  return [...conversations].sort((a, b) => Date.parse(a.waitingSince) - Date.parse(b.waitingSince));
}

/** Tasques pendents de la safata (totes les seccions). */
export function pendingCount(inbox: BoInbox): number {
  return (
    inbox.conversations.length +
    inbox.alerts.length +
    inbox.teleconsultations.length +
    inbox.decisions.length
  );
}
