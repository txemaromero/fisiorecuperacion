import type { I18nText, QuickReplyView } from '@e-rehab/shared';
import type { QuickReply } from '../generated/prisma/client';

/*
 * Textos de les respostes ràpides (ADR-084), sense decoradors: els fa servir el servei i el paquet de
 * contingut, i es poden provar sense Nest.
 */

const TRANSLATIONS = ['es', 'en'] as const;

/** Text traduïble tal com es desa: retallat i sense idiomes buits. Null si el català és buit. */
export function cleanI18nText(input: Partial<I18nText>): I18nText | null {
  const ca = input.ca?.trim() ?? '';
  if (!ca) return null;
  const text: I18nText = { ca };
  for (const locale of TRANSLATIONS) {
    const value = input[locale]?.trim();
    if (value) text[locale] = value;
  }
  return text;
}

/** Text traduïble d'una columna `Json`: sempre amb `ca` (i un text pla compta com a català). */
export function i18nTextOf(value: unknown): I18nText {
  if (typeof value === 'string') return { ca: value };
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const text: I18nText = { ca: typeof stored['ca'] === 'string' ? stored['ca'] : '' };
  for (const locale of TRANSLATIONS) {
    const translated = stored[locale];
    if (typeof translated === 'string' && translated) text[locale] = translated;
  }
  return text;
}

export function quickReplyView(reply: QuickReply): QuickReplyView {
  return {
    id: reply.id,
    title: i18nTextOf(reply.title),
    body: i18nTextOf(reply.body),
    shared: reply.ownerId === null,
  };
}
