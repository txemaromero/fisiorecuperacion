import { describe, expect, it } from 'vitest';
import { calculateAge, requiresGuardian } from './age.js';

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('calculateAge', () => {
  it('counts completed years', () => {
    expect(calculateAge(d('1990-06-15'), d('2026-06-15'))).toBe(36);
    expect(calculateAge(d('1990-06-15'), d('2026-06-14'))).toBe(35);
    expect(calculateAge(d('1990-06-15'), d('2026-07-01'))).toBe(36);
  });

  it('handles 29 February birthdays', () => {
    expect(calculateAge(d('2008-02-29'), d('2024-02-28'))).toBe(15);
    expect(calculateAge(d('2008-02-29'), d('2024-02-29'))).toBe(16);
  });

  it('rejects invalid dates', () => {
    expect(() => calculateAge(new Date('nope'), d('2026-01-01'))).toThrow(RangeError);
  });
});

describe('requiresGuardian', () => {
  it('is true below 16 and false from the 16th birthday', () => {
    expect(requiresGuardian(d('2010-11-19'), d('2026-11-18'))).toBe(true);
    expect(requiresGuardian(d('2010-11-18'), d('2026-11-18'))).toBe(false);
  });
});
