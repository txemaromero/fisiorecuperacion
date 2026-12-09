/** Intents fallits permesos abans de bloquejar temporalment el compte. */
export const MAX_FAILED_LOGINS = 5;
const MAX_LOCK_MINUTES = 60;

/**
 * Bloqueig progressiu: a partir del 5è intent fallit seguit, 1, 2, 4, 8… minuts,
 * fins a un màxim de 60. Retorna fins quan queda bloquejat o `null` si encara no cal bloquejar.
 */
export function lockUntil(failedCount: number, now: Date = new Date()): Date | null {
  if (failedCount < MAX_FAILED_LOGINS) return null;
  const minutes = Math.min(2 ** (failedCount - MAX_FAILED_LOGINS), MAX_LOCK_MINUTES);
  return new Date(now.getTime() + minutes * 60_000);
}
