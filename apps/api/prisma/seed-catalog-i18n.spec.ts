import { describe, expect, it } from 'vitest';
import { QUICK_REPLY_BODY_MAX, QUICK_REPLY_TITLE_MAX } from '@e-rehab/shared';
import { FINAL_QUESTIONNAIRE_V1 } from '../src/plans/final-questionnaire';
import { EXERCISES, TREATMENTS, ZONES } from './seed-catalog';
import {
  EXERCISE_TRANSLATIONS,
  TREATMENT_TRANSLATIONS,
  ZONE_TRANSLATIONS,
} from './seed-catalog-i18n';
import { QUICK_REPLIES } from './seed-chat';

const LOCALES = ['es', 'en'] as const;
const filled = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

describe('demo catalogue in Spanish and English (ADR-024)', () => {
  it('translates every zone, exercise and treatment, and nothing that does not exist', () => {
    expect(Object.keys(ZONE_TRANSLATIONS).sort()).toEqual(ZONES.map((z) => z.slug).sort());
    expect(Object.keys(EXERCISE_TRANSLATIONS).sort()).toEqual(Object.keys(EXERCISES).sort());
    expect(Object.keys(TREATMENT_TRANSLATIONS).sort()).toEqual(TREATMENTS.map((t) => t.key).sort());
    for (const locale of LOCALES) {
      for (const zone of Object.values(ZONE_TRANSLATIONS)) expect(filled(zone[locale])).toBe(true);
      for (const texts of [
        ...Object.values(EXERCISE_TRANSLATIONS),
        ...Object.values(TREATMENT_TRANSLATIONS),
      ]) {
        for (const value of Object.values(texts[locale])) expect(filled(value)).toBe(true);
      }
    }
  });

  it('keeps the phase in the name of the phased treatments', () => {
    for (const treatment of TREATMENTS.filter((t) => t.phase)) {
      const t = TREATMENT_TRANSLATIONS[treatment.key]!;
      expect(t.es.name).toContain(`(Fase ${treatment.phase})`);
      expect(t.en.name).toContain(`(Phase ${treatment.phase})`);
    }
  });

  it('asks the final questionnaire in the three languages', () => {
    const texts = [
      FINAL_QUESTIONNAIRE_V1.title,
      ...FINAL_QUESTIONNAIRE_V1.questions.flatMap((q) =>
        [q.label, q.minLabel, q.maxLabel].filter((text) => text !== undefined),
      ),
    ];
    for (const text of texts) {
      for (const locale of LOCALES) expect(filled(text[locale])).toBe(true);
    }
  });

  it('writes the shared quick replies in the three languages, within the API limits (ADR-084)', () => {
    for (const reply of QUICK_REPLIES) {
      for (const locale of ['ca', ...LOCALES] as const) {
        expect(filled(reply.title[locale])).toBe(true);
        expect(filled(reply.body[locale])).toBe(true);
        expect(reply.title[locale].length).toBeLessThanOrEqual(QUICK_REPLY_TITLE_MAX);
        expect(reply.body[locale].length).toBeLessThanOrEqual(QUICK_REPLY_BODY_MAX);
      }
    }
    // Al paquet de contingut s'emparellen pel títol en català: no es pot repetir.
    expect(new Set(QUICK_REPLIES.map((r) => r.title.ca)).size).toBe(QUICK_REPLIES.length);
  });
});
