import { describe, expect, it } from 'vitest';
import type { QuickReply } from '../generated/prisma/client';
import { cleanI18nText, i18nTextOf, quickReplyView } from './quick-reply-text';

describe('quick reply texts (ADR-084)', () => {
  it('trims the texts and leaves out the empty translations', () => {
    expect(cleanI18nText({ ca: ' Gel ', es: ' Hielo ', en: '   ' })).toEqual({
      ca: 'Gel',
      es: 'Hielo',
    });
    expect(cleanI18nText({ ca: 'Gel' })).toEqual({ ca: 'Gel' });
  });

  it('needs the Catalan text', () => {
    expect(cleanI18nText({ ca: '   ', es: 'Hielo' })).toBeNull();
    expect(cleanI18nText({ es: 'Hielo' })).toBeNull();
  });

  it('reads what is stored, also a plain text or something unexpected', () => {
    expect(i18nTextOf({ ca: 'Gel', es: 'Hielo', en: '', fr: 'Glace' })).toEqual({
      ca: 'Gel',
      es: 'Hielo',
    });
    expect(i18nTextOf('Gel')).toEqual({ ca: 'Gel' });
    expect(i18nTextOf(null)).toEqual({ ca: '' });
    expect(i18nTextOf({ es: 7 })).toEqual({ ca: '' });
  });

  it('tells the shared ones apart from the own ones', () => {
    const row = (ownerId: string | null) =>
      ({
        id: 'r',
        ownerId,
        title: { ca: 'Gel' },
        body: { ca: 'Posa’t gel.', en: 'Ice.' },
        createdAt: new Date(),
      }) as QuickReply;
    expect(quickReplyView(row(null))).toEqual({
      id: 'r',
      title: { ca: 'Gel' },
      body: { ca: 'Posa’t gel.', en: 'Ice.' },
      shared: true,
    });
    expect(quickReplyView(row('u')).shared).toBe(false);
  });
});
