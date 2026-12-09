const KEY = 'er.device.id';
let memory: string | null = null;

/**
 * Identificador d'aquest dispositiu (no és una dada personal): el fa servir el registre de les
 * notificacions push (ADR-049). Es conserva encara que es tanqui la sessió.
 */
export function deviceId(): string {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return stored;
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    memory ??= crypto.randomUUID();
    return memory;
  }
}
