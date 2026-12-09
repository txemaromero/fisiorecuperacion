import { createHmac, hkdfSync } from 'node:crypto';

/**
 * Seudònims estables per a l'exportació (ADR-065): HMAC-SHA256 de l'id amb una subclau derivada (HKDF)
 * de la clau de dades. El mateix pacient té sempre el mateix seudònim i, sense la clau, no es pot tornar
 * a l'id. La subclau és només per a això: no serveix per desxifrar res.
 */
export class Pseudonymizer {
  private readonly key: Buffer;

  constructor(dataKeyBase64: string) {
    this.key = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(dataKeyBase64, 'base64'),
        Buffer.from('e-rehab'),
        Buffer.from('study-export-pseudonym-v1'),
        32,
      ),
    );
  }

  /** `P-` i 12 caràcters hexadecimals en majúscules. */
  pseudonym(id: string): string {
    const digest = createHmac('sha256', this.key).update(id).digest('hex');
    return `P-${digest.slice(0, 12).toUpperCase()}`;
  }
}

/** Franges d'edat de l'exportació: mai la data de naixement ni l'edat exacta. */
export function ageBand(age: number): string {
  if (age < 16) return '<16';
  if (age < 25) return '16-24';
  if (age >= 65) return '65+';
  const low = Math.floor((age - 5) / 10) * 10 + 5;
  return `${low}-${low + 9}`;
}
