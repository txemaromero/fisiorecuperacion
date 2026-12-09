import { addLocalDays, atLocal, isoWeekdayOf } from './local-time';

export interface PhaseSchedule {
  /** Primer dia local (AAAA-MM-DD). */
  startDate: string;
  durationDays: number;
  /** Dies ISO (1 = dilluns … 7 = diumenge). */
  weekdays: readonly number[];
  /** Hora local, "HH:mm". */
  suggestedTime: string;
  maxSessions?: number | null;
}

/** Darrer dia (inclòs) d'una fase. */
export function phaseEndDate(phase: Pick<PhaseSchedule, 'startDate' | 'durationDays'>): string {
  return addLocalDays(phase.startDate, phase.durationDays - 1);
}

/**
 * Instants de les sessions d'una fase (ADR-030): els dies triats de la setmana, a l'hora local
 * suggerida (Europe/Madrid, també en els canvis d'horari), com a molt `maxSessions`.
 *
 * Per regenerar només el futur: `after` descarta els instants anteriors o iguals i `alreadyCounted`
 * descompta del màxim les sessions que es conserven.
 */
export function generateSessionTimes(
  phase: PhaseSchedule,
  options: { after?: Date; alreadyCounted?: number } = {},
): Date[] {
  const weekdays = new Set(phase.weekdays);
  const limit =
    phase.maxSessions === null || phase.maxSessions === undefined
      ? Number.POSITIVE_INFINITY
      : Math.max(0, phase.maxSessions - (options.alreadyCounted ?? 0));
  const times: Date[] = [];
  for (let offset = 0; offset < phase.durationDays && times.length < limit; offset++) {
    const day = addLocalDays(phase.startDate, offset);
    if (!weekdays.has(isoWeekdayOf(day))) continue;
    const instant = atLocal(day, phase.suggestedTime);
    if (options.after && instant <= options.after) continue;
    times.push(instant);
  }
  return times;
}

/**
 * Dates d'inici de les fases, una darrere l'altra. Una fase ja acabada abans d'hora (pas de fase)
 * fa començar la següent l'endemà de quan es va acabar.
 */
export function chainPhaseStarts(
  planStart: string,
  phases: readonly { durationDays: number; completedOn?: string | null; startDate?: string }[],
): string[] {
  const starts: string[] = [];
  let next = planStart;
  for (const phase of phases) {
    starts.push(next);
    next = phase.completedOn
      ? addLocalDays(phase.completedOn, 1)
      : addLocalDays(next, phase.durationDays);
  }
  return starts;
}
