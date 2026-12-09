import { describe, expect, it } from 'vitest';
import { longDateCa } from './dates.js';
import {
  canJoin,
  canTransitionTeleconsultation,
  joinWindow,
  meetingUrlMatches,
} from './teleconsultations.js';

describe('teleconsultation rules', () => {
  it('only allows the transitions of the state machine', () => {
    expect(canTransitionTeleconsultation('REQUESTED', 'SCHEDULED')).toBe(true);
    expect(canTransitionTeleconsultation('REQUESTED', 'CANCELLED')).toBe(true);
    expect(canTransitionTeleconsultation('REQUESTED', 'COMPLETED')).toBe(false);
    expect(canTransitionTeleconsultation('SCHEDULED', 'SCHEDULED')).toBe(true);
    expect(canTransitionTeleconsultation('SCHEDULED', 'NO_SHOW')).toBe(true);
    for (const terminal of ['COMPLETED', 'CANCELLED', 'NO_SHOW'] as const) {
      expect(canTransitionTeleconsultation(terminal, 'SCHEDULED')).toBe(false);
      expect(canTransitionTeleconsultation(terminal, 'CANCELLED')).toBe(false);
    }
  });

  it('opens the join button 10 minutes before and closes it 15 minutes after the end', () => {
    const start = '2026-11-27T16:00:00.000Z';
    expect(joinWindow(start, 30)).toEqual({
      opensAt: new Date('2026-11-27T15:50:00.000Z'),
      closesAt: new Date('2026-11-27T16:45:00.000Z'),
    });
    const consultation = {
      status: 'SCHEDULED' as const,
      scheduledAt: start,
      durationMinutes: 30,
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
    };
    expect(canJoin(consultation, new Date('2026-11-27T15:49:00.000Z'))).toBe(false);
    expect(canJoin(consultation, new Date('2026-11-27T15:50:00.000Z'))).toBe(true);
    expect(canJoin(consultation, new Date('2026-11-27T16:45:00.000Z'))).toBe(true);
    expect(canJoin(consultation, new Date('2026-11-27T16:46:00.000Z'))).toBe(false);
    expect(canJoin({ ...consultation, status: 'COMPLETED' }, new Date(start))).toBe(false);
    expect(canJoin({ ...consultation, meetingUrl: null }, new Date(start))).toBe(false);
  });

  it('checks that the link belongs to the chosen provider', () => {
    expect(meetingUrlMatches('MEET', 'https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(meetingUrlMatches('MEET', 'https://meet.google.com/abc-defg-hij?authuser=0')).toBe(true);
    expect(meetingUrlMatches('MEET', 'https://meet.google.com/lookup/xyz')).toBe(false);
    expect(meetingUrlMatches('MEET', 'https://meet.google.com.evil.example/abc-defg-hij')).toBe(
      false,
    );
    expect(meetingUrlMatches('ZOOM', 'https://us02web.zoom.us/j/123456789?pwd=abc')).toBe(true);
    expect(meetingUrlMatches('ZOOM', 'https://zoom.us/j/1')).toBe(true);
    expect(meetingUrlMatches('ZOOM', 'https://zoom.us.evil.example/j/1')).toBe(false);
    expect(meetingUrlMatches('OTHER', 'https://jitsi.example.org/sala')).toBe(true);
    expect(meetingUrlMatches('OTHER', 'http://jitsi.example.org/sala')).toBe(false);
    expect(meetingUrlMatches('OTHER', 'https://user:pass@jitsi.example.org/sala')).toBe(false);
    expect(meetingUrlMatches('OTHER', 'javascript:alert(1)')).toBe(false);
  });

  it('writes long dates in Catalan', () => {
    expect(longDateCa('2026-11-27')).toBe('divendres, 27 de novembre');
    expect(longDateCa('2026-08-03')).toBe('dilluns, 3 d’agost');
  });
});
