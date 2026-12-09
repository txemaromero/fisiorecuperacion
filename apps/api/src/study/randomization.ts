import type { StudyGroup } from '@e-rehab/shared';
import { createHash } from 'node:crypto';

/** PRNG petit i determinista (mulberry32): la mateixa llavor dona la mateixa seqüència. */
export function seededRandom(seed: string): () => number {
  let state = createHash('sha256').update(seed).digest().readUInt32BE(0);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Assignació aleatòria reproduïble (ADR-065): s'ordenen els participants per id, es barregen amb el PRNG
 * de la llavor (Fisher-Yates) i s'alternen els grups començant per `first`. Amb la mateixa llavor i els
 * mateixos participants surten els mateixos grups, i la diferència entre grups és com a màxim d'un.
 */
export function assignGroups(
  patientIds: readonly string[],
  seed: string,
  first: StudyGroup = 'INTERVENTION',
): Map<string, StudyGroup> {
  const ids = [...new Set(patientIds)].sort();
  const random = seededRandom(`${seed}|${ids.join(',')}`);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  const second: StudyGroup = first === 'INTERVENTION' ? 'CONTROL' : 'INTERVENTION';
  return new Map(ids.map((id, index) => [id, index % 2 === 0 ? first : second]));
}
