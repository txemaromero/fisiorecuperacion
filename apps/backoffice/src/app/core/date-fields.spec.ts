import { FormControl } from '@angular/forms';
import { describe, expect, it } from 'vitest';
import { type DateValue, hourMinute, isoDate, validTime } from './date-fields';

describe('date fields (ADR-092)', () => {
  it('turns the values of the pickers into text', () => {
    expect(isoDate(new Date(2026, 11, 8, 23, 59))).toBe('2026-12-08');
    expect(isoDate('2026-12-08')).toBe('2026-12-08');
    expect(isoDate(null)).toBe('');
    expect(isoDate(new Date(Number.NaN))).toBe('');
    expect(hourMinute(new Date(2026, 11, 8, 7, 5))).toBe('07:05');
    expect(hourMinute('18:00')).toBe('18:00');
    expect(hourMinute(undefined)).toBe('');
  });

  it('accepts a valid time from the picker or as text', () => {
    const control = new FormControl<DateValue | null>('', { validators: validTime });
    expect(control.valid).toBe(true);
    for (const value of ['18:00', new Date(2026, 11, 8, 9, 30)]) {
      control.setValue(value);
      expect(control.valid).toBe(true);
    }
    for (const value of ['25:00', '9:5', new Date(Number.NaN)]) {
      control.setValue(value);
      expect(control.hasError('time')).toBe(true);
    }
  });
});
