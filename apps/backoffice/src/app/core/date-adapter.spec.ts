import { TestBed } from '@angular/core/testing';
import { DateAdapter } from '@angular/material/core';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { afterEach, describe, expect, it } from 'vitest';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { ER_DATE_FORMATS, type ErDateAdapter } from './date-adapter';
import { DatePickerLocale } from './date-picker-locale';
import { provideDatepickerIntl } from './datepicker-intl';

function setup(): { adapter: ErDateAdapter; i18n: I18n; intl: MatDatepickerIntl } {
  TestBed.configureTestingModule({ providers: [provideI18nTesting(), provideDatepickerIntl()] });
  TestBed.inject(DatePickerLocale);
  TestBed.inject(MatDatepickerIntl);
  TestBed.tick();
  return {
    adapter: TestBed.inject(DateAdapter) as ErDateAdapter,
    i18n: TestBed.inject(I18n),
    intl: TestBed.inject(MatDatepickerIntl),
  };
}

const sameDay = (date: Date | null, y: number, m: number, d: number) =>
  date !== null && date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;

describe('ErDateAdapter (ADR-092)', () => {
  afterEach(() => TestBed.inject(I18n).use('ca', false));

  it('reads day/month/year and ISO dates as local dates', () => {
    const { adapter } = setup();
    for (const text of ['8/12/2026', '08-12-2026', '08.12.2026', ' 2026-12-08 ']) {
      expect(sameDay(adapter.parse(text, null), 2026, 12, 8)).toBe(true);
    }
    expect(adapter.parse('', null)).toBeNull();
    for (const text of ['13/13/2026', '31/02/2026', 'demà']) {
      expect(adapter.isValid(adapter.parse(text, null)!)).toBe(false);
    }
    const date = new Date(2026, 11, 8);
    expect(adapter.parse(date, null)).toEqual(date);
  });

  it('reads the values of the forms, which are text', () => {
    const { adapter } = setup();
    expect(sameDay(adapter.deserialize('2026-12-08'), 2026, 12, 8)).toBe(true);
    const time = adapter.deserialize('18:30')!;
    expect([time.getHours(), time.getMinutes()]).toEqual([18, 30]);
    const dateTime = adapter.deserialize('2026-12-08T09:15')!;
    expect(sameDay(dateTime, 2026, 12, 8) && dateTime.getHours() === 9).toBe(true);
    expect(adapter.deserialize('')).toBeNull();
  });

  it('shows dd/mm/yyyy and 24 h in the three languages and starts the week on Monday', () => {
    const { adapter } = setup();
    const date = new Date(2026, 11, 8, 18, 0);
    for (const locale of ['ca-ES', 'es-ES', 'en-GB']) {
      adapter.setLocale(locale);
      expect(adapter.format(date, ER_DATE_FORMATS.display.dateInput)).toBe('08/12/2026');
      expect(adapter.format(date, ER_DATE_FORMATS.display.timeInput)).toBe('18:00');
    }
    expect(adapter.getFirstDayOfWeek()).toBe(1);
  });

  it('follows the language of the backoffice', () => {
    const { adapter, i18n, intl } = setup();
    expect(adapter.getMonthNames('long')[11]).toBe('desembre');
    expect(intl.openCalendarLabel).toBe('Obrir el calendari');
    i18n.use('es', false);
    TestBed.tick();
    expect(adapter.getMonthNames('long')[11]).toBe('diciembre');
    expect(intl.openCalendarLabel).toBe('Abrir el calendario');
    expect(intl.formatYearRangeLabel('2016', '2039')).toBe('De 2016 a 2039');
    i18n.use('en', false);
    TestBed.tick();
    expect(adapter.getMonthNames('long')[11]).toBe('December');
    expect(intl.nextMonthLabel).toBe('Next month');
  });
});
