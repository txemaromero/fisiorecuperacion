import { describe, expect, it } from 'vitest';
import { parseBirthDate } from './auth.service';

const now = new Date('2026-11-19T12:00:00Z');

describe('parseBirthDate', () => {
  it('accepts real past dates', () => {
    expect(parseBirthDate('1990-05-31', now).toISOString()).toBe('1990-05-31T00:00:00.000Z');
    expect(parseBirthDate('2026-11-19', now).toISOString()).toBe('2026-11-19T00:00:00.000Z');
  });

  it('rejects impossible, future or unreasonable dates', () => {
    for (const value of ['1990-02-30', '2026-11-20', '1900-01-01', '1990-13-01']) {
      expect(() => parseBirthDate(value, now), value).toThrow(/data de naixement/);
    }
  });
});
