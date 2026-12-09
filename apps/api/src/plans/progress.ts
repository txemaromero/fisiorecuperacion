import type { PlanProgress, SessionStatus } from '@e-rehab/shared';
import { localDateOf } from './local-time';

export interface SessionPoint {
  scheduledAt: Date;
  status: SessionStatus;
}

/**
 * Progrés d'un pla (RF-03, RF-BO-1): fetes, perdudes, adherència i ratxa. Les descartades (SKIPPED)
 * no compten. La ratxa és el nombre de dies seguits (dels que tenien sessions) amb totes fetes; les
 * pendents d'avui no la trenquen.
 */
export function computeProgress(sessions: readonly SessionPoint[], now: Date): PlanProgress {
  const counted = sessions.filter((s) => s.status !== 'SKIPPED');
  const done = counted.filter((s) => s.status === 'DONE').length;
  const missed = counted.filter((s) => s.status === 'MISSED').length;
  return {
    done,
    missed,
    scheduledToDate: counted.filter((s) => s.scheduledAt <= now).length,
    total: counted.length,
    adherence: done + missed === 0 ? null : done / (done + missed),
    streak: computeStreak(counted, now),
  };
}

export function computeStreak(sessions: readonly SessionPoint[], now: Date): number {
  const byDay = new Map<string, SessionStatus[]>();
  for (const session of sessions) {
    if (session.scheduledAt > now && session.status === 'PENDING') continue;
    const day = localDateOf(session.scheduledAt);
    byDay.set(day, [...(byDay.get(day) ?? []), session.status]);
  }
  const today = localDateOf(now);
  let streak = 0;
  for (const day of [...byDay.keys()].sort().reverse()) {
    const statuses = byDay.get(day) ?? [];
    if (statuses.every((s) => s === 'DONE')) {
      streak++;
      continue;
    }
    // Avui encara es pot fer: les pendents d'avui no trenquen la ratxa.
    if (day === today && statuses.every((s) => s === 'DONE' || s === 'PENDING')) continue;
    break;
  }
  return streak;
}
