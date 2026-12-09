import { MIN_AGE_WITHOUT_GUARDIAN } from './constants.js';

/**
 * Edat en anys complerts en una data de referència.
 * Les dates es comparen en UTC per evitar desplaçaments de zona horària.
 */
export function calculateAge(birthDate: Date, referenceDate: Date = new Date()): number {
  if (Number.isNaN(birthDate.getTime()) || Number.isNaN(referenceDate.getTime())) {
    throw new RangeError('Invalid date');
  }
  let age = referenceDate.getUTCFullYear() - birthDate.getUTCFullYear();
  const monthDiff = referenceDate.getUTCMonth() - birthDate.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getUTCDate() < birthDate.getUTCDate())) {
    age--;
  }
  return age;
}

/** Cert si l'usuari ha de tenir un compte vinculat a un tutor (RF-LEG-2). */
export function requiresGuardian(birthDate: Date, referenceDate: Date = new Date()): boolean {
  return calculateAge(birthDate, referenceDate) < MIN_AGE_WITHOUT_GUARDIAN;
}
