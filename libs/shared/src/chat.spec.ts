import { describe, expect, it } from 'vitest';
import {
  autoReplyText,
  DEFAULT_CHAT_SETTINGS,
  describeChatHours,
  describeSla,
  messagePreview,
  slaLevel,
} from './chat.js';

describe('chat texts', () => {
  it('describes the opening hours in Catalan', () => {
    expect(describeChatHours(DEFAULT_CHAT_SETTINGS)).toBe(
      'de dilluns a divendres, de 8:00 a 20:00',
    );
    expect(
      describeChatHours({ openDays: [1, 2, 3, 4, 5, 6, 7], openTime: '00:00', closeTime: '24:00' }),
    ).toBe('cada dia, tot el dia');
    expect(describeChatHours({ openDays: [5, 1, 3], openTime: '09:30', closeTime: '14:00' })).toBe(
      'dilluns, dimecres, divendres, de 9:30 a 14:00',
    );
    expect(describeChatHours({ openDays: [], openTime: '08:00', closeTime: '20:00' })).toContain(
      'sense horari',
    );
    expect(describeSla(48)).toBe('2 dies');
    expect(describeSla(24)).toBe('1 dia');
    expect(describeSla(36)).toBe('36 hores');
  });

  it('writes an automatic reply with the hours, the response time and 112', () => {
    const text = autoReplyText(DEFAULT_CHAT_SETTINGS);
    expect(text).toContain('de dilluns a divendres, de 8:00 a 20:00');
    expect(text).toContain('2 dies');
    expect(text).toContain('112');
  });

  it('colours the SLA traffic light', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    expect(slaLevel(hoursAgo(2), now, 48)).toBe('GREEN');
    expect(slaLevel(hoursAgo(24), now, 48)).toBe('AMBER');
    expect(slaLevel(hoursAgo(47.9), now, 48)).toBe('AMBER');
    expect(slaLevel(hoursAgo(48), now, 48)).toBe('RED');
  });

  it('previews every kind of message', () => {
    const base = { body: null, attachment: null, exercise: null, link: null };
    expect(messagePreview({ ...base, kind: 'TEXT', body: 'Hola' })).toBe('Hola');
    expect(
      messagePreview({
        ...base,
        kind: 'ATTACHMENT',
        attachment: { id: 'a', kind: 'VIDEO', mimeType: 'video/mp4', url: '' },
      }),
    ).toBe('🎬 Vídeo');
    expect(
      messagePreview({
        ...base,
        kind: 'EXERCISE_CARD',
        exercise: { id: 'e', title: 'Pont', thumbnailUrl: null },
      }),
    ).toBe('Exercici: Pont');
  });
});
