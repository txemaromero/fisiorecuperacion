import { DEFAULT_CHAT_SETTINGS } from '@e-rehab/shared';
import { describe, expect, it } from 'vitest';
import { closedSince, isOpen, nextOpening } from './business-hours';

/** Hora de Madrid a l'hivern (UTC+1). */
const winter = (local: string) => new Date(`${local}:00+01:00`);

describe('chat business hours', () => {
  const hours = DEFAULT_CHAT_SETTINGS;

  it('is open on weekdays from 8:00 to 20:00 in Madrid', () => {
    expect(isOpen(winter('2026-11-25T08:00'), hours)).toBe(true); // dimecres
    expect(isOpen(winter('2026-11-25T19:59'), hours)).toBe(true);
    expect(isOpen(winter('2026-11-25T20:00'), hours)).toBe(false);
    expect(isOpen(winter('2026-11-25T07:59'), hours)).toBe(false);
    expect(isOpen(winter('2026-11-28T12:00'), hours)).toBe(false); // dissabte
  });

  it('knows when the current closed period started', () => {
    expect(closedSince(winter('2026-11-25T10:00'), hours)).toBeNull();
    expect(closedSince(winter('2026-11-25T21:00'), hours)).toEqual(winter('2026-11-25T20:00'));
    // Abans d'obrir: el tancament d'ahir. El cap de setmana: el de divendres.
    expect(closedSince(winter('2026-11-26T07:00'), hours)).toEqual(winter('2026-11-25T20:00'));
    expect(closedSince(winter('2026-11-28T12:00'), hours)).toEqual(winter('2026-11-27T20:00'));
    expect(closedSince(winter('2026-11-30T07:30'), hours)).toEqual(winter('2026-11-27T20:00'));
  });

  it('finds the next opening, also across the March time change', () => {
    expect(nextOpening(winter('2026-11-28T12:00'), hours)).toEqual(winter('2026-11-30T08:00'));
    expect(nextOpening(winter('2026-11-25T21:00'), hours)).toEqual(winter('2026-11-26T08:00'));
    // El 29 de març de 2026 canvia l'hora: dilluns 30 a les 8:00 és UTC+2.
    expect(nextOpening(winter('2026-03-28T12:00'), hours)).toEqual(
      new Date('2026-03-30T06:00:00Z'),
    );
    expect(closedSince(new Date('2026-03-29T10:00:00Z'), hours)).toEqual(
      new Date('2026-03-27T19:00:00Z'),
    );
  });

  it('supports always open and never open', () => {
    const always = { openDays: [1, 2, 3, 4, 5, 6, 7], openTime: '00:00', closeTime: '24:00' };
    expect(isOpen(winter('2026-11-28T03:00'), always)).toBe(true);
    expect(isOpen(winter('2026-11-29T23:59'), always)).toBe(true);
    expect(closedSince(winter('2026-11-29T23:59'), always)).toBeNull();

    const never = { openDays: [], openTime: '08:00', closeTime: '20:00' };
    expect(isOpen(winter('2026-11-25T10:00'), never)).toBe(false);
    expect(closedSince(winter('2026-11-25T10:00'), never)).toEqual(new Date(0));
    expect(nextOpening(winter('2026-11-25T10:00'), never)).toBeNull();
  });
});
