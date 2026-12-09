import type { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * Valor d'un camp de data o d'hora del backoffice (ADR-092): el text que hi posa el formulari
 * (`aaaa-mm-dd`, `HH:mm`, `aaaa-mm-ddTHH:mm`) o el `Date` que hi deixa el selector quan s'edita.
 */
export type DateValue = Date | string;

const pad = (n: number): string => String(n).padStart(2, '0');

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** La data en text local `aaaa-mm-dd` (buit si no n'hi ha o no és vàlida). */
export function isoDate(value: DateValue | null | undefined): string {
  if (!(value instanceof Date)) return value ?? '';
  if (isNaN(value.getTime())) return '';
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** L'hora en text `HH:mm` (buit si no n'hi ha o no és vàlida). */
export function hourMinute(value: DateValue | null | undefined): string {
  if (!(value instanceof Date)) return value ?? '';
  if (isNaN(value.getTime())) return '';
  return `${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

/** Una hora vàlida: un `Date` del selector o el text `HH:mm` (el buit el comprova `required`). */
export function validTime(control: AbstractControl<DateValue | null>): ValidationErrors | null {
  const value = control.value;
  if (value === null || value === '') return null;
  return hourMinute(value) && (value instanceof Date || TIME.test(value)) ? null : { time: true };
}
