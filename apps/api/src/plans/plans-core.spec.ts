import ICAL from 'ical.js';
import { describe, expect, it } from 'vitest';
import { buildIcs, escapeText, foldLine } from './ics';
import { atLocal, isoWeekdayOf, localDateOf, localTimeOf, startOfLocalDay } from './local-time';
import { computeProgress, computeStreak } from './progress';
import { chainPhaseStarts, generateSessionTimes, phaseEndDate } from './schedule';

const iso = (dates: Date[]) => dates.map((d) => d.toISOString());

describe('local time (Europe/Madrid)', () => {
  it('converts local dates and times across both daylight saving changes', () => {
    expect(atLocal('2026-03-28', '18:00').toISOString()).toBe('2026-03-28T17:00:00.000Z');
    expect(atLocal('2026-03-29', '18:00').toISOString()).toBe('2026-03-29T16:00:00.000Z');
    expect(atLocal('2026-10-24', '18:00').toISOString()).toBe('2026-10-24T16:00:00.000Z');
    expect(atLocal('2026-10-25', '18:00').toISOString()).toBe('2026-10-25T17:00:00.000Z');
    // 02:30 no existeix el 29 de març: s'avança a les 03:30 locals.
    expect(localTimeOf(atLocal('2026-03-29', '02:30'))).toBe('03:30');
  });

  it('uses the local calendar day, not the UTC one', () => {
    const lateNight = new Date('2026-11-18T23:30:00Z');
    expect(localDateOf(lateNight)).toBe('2026-11-19');
    expect(startOfLocalDay(lateNight).toISOString()).toBe('2026-11-18T23:00:00.000Z');
    expect(isoWeekdayOf('2026-11-23')).toBe(1);
    expect(isoWeekdayOf('2026-11-22')).toBe(7);
  });
});

describe('generateSessionTimes', () => {
  const phase = {
    startDate: '2026-11-16', // dilluns
    durationDays: 14,
    weekdays: [1, 3, 5],
    suggestedTime: '18:00',
  };

  it('schedules the chosen weekdays at the local time for the whole phase', () => {
    const times = generateSessionTimes(phase);
    expect(times.map(localDateOf)).toEqual([
      '2026-11-16',
      '2026-11-18',
      '2026-11-20',
      '2026-11-23',
      '2026-11-25',
      '2026-11-27',
    ]);
    expect(new Set(times.map(localTimeOf))).toEqual(new Set(['18:00']));
    expect(phaseEndDate(phase)).toBe('2026-11-29');
  });

  it('keeps 18:00 local time across the October change', () => {
    const times = generateSessionTimes({ ...phase, startDate: '2026-10-19', weekdays: [6, 7] });
    expect(iso(times).slice(0, 4)).toEqual([
      '2026-10-24T16:00:00.000Z',
      '2026-10-25T17:00:00.000Z',
      '2026-10-31T17:00:00.000Z',
      '2026-11-01T17:00:00.000Z',
    ]);
  });

  it('honours the maximum and regenerates only the future', () => {
    expect(generateSessionTimes({ ...phase, maxSessions: 4 })).toHaveLength(4);
    const future = generateSessionTimes(
      { ...phase, maxSessions: 4 },
      { after: atLocal('2026-11-19', '12:00'), alreadyCounted: 2 },
    );
    expect(future.map(localDateOf)).toEqual(['2026-11-20', '2026-11-23']);
  });

  it('chains the phases one after another, also after an early phase change', () => {
    expect(chainPhaseStarts('2026-11-16', [{ durationDays: 14 }, { durationDays: 21 }])).toEqual([
      '2026-11-16',
      '2026-11-30',
    ]);
    expect(
      chainPhaseStarts('2026-11-16', [
        { durationDays: 14, completedOn: '2026-11-24' },
        { durationDays: 21 },
      ]),
    ).toEqual(['2026-11-16', '2026-11-25']);
  });
});

describe('computeProgress', () => {
  const now = atLocal('2026-11-20', '12:00');
  const at = (date: string, time = '18:00') => atLocal(date, time);

  it('counts done, missed and adherence without skipped sessions', () => {
    const progress = computeProgress(
      [
        { scheduledAt: at('2026-11-16'), status: 'DONE' },
        { scheduledAt: at('2026-11-18'), status: 'MISSED' },
        { scheduledAt: at('2026-11-19'), status: 'DONE' },
        { scheduledAt: at('2026-11-20'), status: 'PENDING' },
        { scheduledAt: at('2026-11-23'), status: 'PENDING' },
        { scheduledAt: at('2026-11-25'), status: 'SKIPPED' },
      ],
      now,
    );
    expect(progress).toEqual({
      done: 2,
      missed: 1,
      scheduledToDate: 3,
      total: 5,
      adherence: 2 / 3,
      streak: 1,
    });
  });

  it('counts consecutive days with every session done; today pending does not break it', () => {
    expect(
      computeStreak(
        [
          { scheduledAt: at('2026-11-13'), status: 'MISSED' },
          { scheduledAt: at('2026-11-16'), status: 'DONE' },
          { scheduledAt: at('2026-11-18', '09:00'), status: 'DONE' },
          { scheduledAt: at('2026-11-18', '19:00'), status: 'DONE' },
          { scheduledAt: at('2026-11-20', '18:00'), status: 'PENDING' },
        ],
        now,
      ),
    ).toBe(2);
    expect(computeStreak([], now)).toBe(0);
  });
});

describe('buildIcs', () => {
  it('escapes text and folds long lines at 75 octets', () => {
    expect(escapeText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    const folded = foldLine(`SUMMARY:${'à'.repeat(60)}`);
    for (const line of folded.split('\r\n')) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'à'.repeat(60)}`);
  });

  it('produces a calendar that a standard parser reads back', () => {
    const ics = buildIcs(
      [
        {
          uid: 'abc@e-rehab',
          start: atLocal('2026-11-23', '18:00'),
          durationMinutes: 30,
          summary: 'Fisiorecuperación · Pròtesi de genoll, Fase 1; sessió',
          description: 'Obre l’app per començar.\nContingut de demostració',
          url: 'http://localhost:8100/sessio/abc',
        },
        {
          uid: 'def@e-rehab',
          start: atLocal('2026-11-25', '18:00'),
          durationMinutes: 30,
          summary: 'Descartada',
          cancelled: true,
        },
      ],
      { name: 'Fisiorecuperación · Sessions', now: new Date('2026-11-19T10:00:00Z') },
    );
    expect(ics.endsWith('\r\n')).toBe(true);

    const calendar = new ICAL.Component(ICAL.parse(ics));
    const events = calendar.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
    expect(events).toHaveLength(2);
    expect(events[0]!.summary).toBe('Fisiorecuperación · Pròtesi de genoll, Fase 1; sessió');
    expect(events[0]!.description).toBe('Obre l’app per començar.\nContingut de demostració');
    expect(events[0]!.startDate.toJSDate().toISOString()).toBe('2026-11-23T17:00:00.000Z');
    expect(events[0]!.endDate.toJSDate().toISOString()).toBe('2026-11-23T17:30:00.000Z');
    expect(events[1]!.component.getFirstPropertyValue('status')).toBe('CANCELLED');
  });
});
