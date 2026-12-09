import { type EnvironmentProviders, Injectable, makeEnvironmentProviders } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_DATE_LOCALE,
  type MatDateFormats,
  NativeDateAdapter,
} from '@angular/material/core';
import { INTL_LOCALE } from '@e-rehab/shared';
import { activeLocale } from '../i18n/i18n.service';

/**
 * Formats amb `Intl` (ADR-092): dd/mm/aaaa i 24 h en els tres idiomes del backoffice (ca-ES, es-ES i
 * en-GB), independentment de l'idioma del navegador.
 */
export const ER_DATE_FORMATS: MatDateFormats = {
  parse: { dateInput: null, timeInput: null },
  display: {
    dateInput: { day: '2-digit', month: '2-digit', year: 'numeric' },
    timeInput: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
    timeOptionLabel: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
  },
};

/** El que escriu la persona: 8/12/2026, 08-12-2026, 08.12.2026… */
const DAY_MONTH_YEAR = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
/** El text dels formularis i de l'API. */
const YEAR_MONTH_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR_MINUTE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Dates dels selectors de Material (ADR-092). Sobre el `NativeDateAdapter`:
 * - `parse` llegeix dia/mes/any (el natiu fa servir `Date.parse`, que ho llegeix a l'estil dels EUA) i
 *   també `aaaa-mm-dd`, sempre en hora local;
 * - `deserialize` accepta els valors de text dels formularis (`aaaa-mm-dd`, `HH:mm`, `aaaa-mm-ddTHH:mm`);
 * - la setmana comença en dilluns.
 */
@Injectable()
export class ErDateAdapter extends NativeDateAdapter {
  override getFirstDayOfWeek(): number {
    return 1;
  }

  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (value instanceof Date) return this.clone(value);
    if (typeof value !== 'string') return super.parse(value, parseFormat);
    const text = value.trim();
    if (!text) return null;
    const dmy = DAY_MONTH_YEAR.exec(text);
    if (dmy) return this.local(+dmy[3]!, +dmy[2]!, +dmy[1]!);
    const ymd = YEAR_MONTH_DAY.exec(text);
    if (ymd) return this.local(+ymd[1]!, +ymd[2]!, +ymd[3]!);
    return this.invalid();
  }

  override deserialize(value: unknown): Date | null {
    if (typeof value === 'string') {
      const ymd = YEAR_MONTH_DAY.exec(value);
      if (ymd) return this.local(+ymd[1]!, +ymd[2]!, +ymd[3]!);
      const hm = HOUR_MINUTE.exec(value);
      if (hm) return this.setTime(this.today(), +hm[1]!, +hm[2]!, 0);
      const dt = DATE_TIME.exec(value);
      if (dt) return this.local(+dt[1]!, +dt[2]!, +dt[3]!, +dt[4]!, +dt[5]!);
    }
    return super.deserialize(value);
  }

  /** Data local; no vàlida si el dia no existeix (31/02). */
  private local(year: number, month: number, day: number, hours = 0, minutes = 0): Date {
    const date = new Date(year, month - 1, day, hours, minutes);
    const exists =
      date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    return exists && hours < 24 && minutes < 60 ? date : this.invalid();
  }
}

/** Adaptador, formats i idioma inicial dels selectors de data i d'hora. */
export function provideErDates(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: DateAdapter, useClass: ErDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ER_DATE_FORMATS },
    { provide: MAT_DATE_LOCALE, useFactory: () => INTL_LOCALE[activeLocale()] },
  ]);
}
