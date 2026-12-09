import { describe, expect, it } from 'vitest';
import { lockUntil, MAX_FAILED_LOGINS } from './login-lock';

const now = new Date('2026-11-19T10:00:00Z');
const minutesAfterNow = (date: Date | null) =>
  date === null ? null : (date.getTime() - now.getTime()) / 60_000;

describe('lockUntil', () => {
  it('does not lock before the fifth consecutive failure', () => {
    for (let count = 0; count < MAX_FAILED_LOGINS; count++) {
      expect(lockUntil(count, now)).toBeNull();
    }
  });

  it('doubles the lock time from the fifth failure', () => {
    expect(minutesAfterNow(lockUntil(5, now))).toBe(1);
    expect(minutesAfterNow(lockUntil(6, now))).toBe(2);
    expect(minutesAfterNow(lockUntil(7, now))).toBe(4);
    expect(minutesAfterNow(lockUntil(10, now))).toBe(32);
  });

  it('caps the lock at one hour', () => {
    expect(minutesAfterNow(lockUntil(11, now))).toBe(60);
    expect(minutesAfterNow(lockUntil(50, now))).toBe(60);
  });
});
