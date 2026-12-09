/*
 * Dates locals com a text AAAA-MM-DD i noms en català (app, backoffice i correus de l'API).
 */

export const MONTHS_CA = [
  'gener',
  'febrer',
  'març',
  'abril',
  'maig',
  'juny',
  'juliol',
  'agost',
  'setembre',
  'octubre',
  'novembre',
  'desembre',
] as const;

export const WEEKDAYS_CA = [
  'dilluns',
  'dimarts',
  'dimecres',
  'dijous',
  'divendres',
  'dissabte',
  'diumenge',
] as const;

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y!, m!, d ?? 1];
}

/** 1 = dilluns … 7 = diumenge (càlcul en UTC, independent de la zona del dispositiu). */
export function isoWeekdayCa(date: string): number {
  const [y, m, d] = parts(date);
  return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
}

/** "de novembre", "d'octubre". */
export function ofMonthCa(month: number): string {
  const name = MONTHS_CA[month - 1]!;
  return /^[aeiou]/.test(name) ? `d’${name}` : `de ${name}`;
}

/** "dilluns, 16 de novembre". */
export function longDateCa(date: string): string {
  const [, m, d] = parts(date);
  return `${WEEKDAYS_CA[isoWeekdayCa(date) - 1]}, ${d} ${ofMonthCa(m)}`;
}
