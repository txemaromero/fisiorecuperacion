import { describe, expect, it } from 'vitest';
import {
  advanceLabelCa,
  alertTypeForFeedback,
  NOTIFICATION_ADVANCES,
  type QuestionTemplate,
  resolveQuestion,
  validateAnswers,
} from './plans.js';

describe('alertTypeForFeedback', () => {
  it('escalates low ratings first, then doubts', () => {
    expect(alertTypeForFeedback(1, false)).toBe('LOW_RATING');
    expect(alertTypeForFeedback(4, true)).toBe('LOW_RATING');
    expect(alertTypeForFeedback(5, true)).toBe('DOUBT');
    expect(alertTypeForFeedback(5, false)).toBeNull();
    expect(alertTypeForFeedback(10, false)).toBeNull();
  });
});

describe('questionnaires', () => {
  const templates: QuestionTemplate[] = [
    {
      id: 'pain',
      type: 'SCALE',
      label: { ca: 'Dolor', es: 'Dolor (es)' },
      required: true,
      min: 1,
      max: 10,
    },
    { id: 'visits', type: 'YES_NO', label: { ca: 'Visites' }, required: true },
    { id: 'notes', type: 'TEXT', label: { ca: 'Notes' }, required: false, maxLength: 5 },
    {
      id: 'mood',
      type: 'SINGLE_CHOICE',
      label: { ca: 'Ànim' },
      required: false,
      options: [
        { value: 'good', label: { ca: 'Bé' } },
        { value: 'bad', label: { ca: 'Malament', en: 'Bad' } },
      ],
    },
  ];
  const questions = templates.map((q) => resolveQuestion(q, 'ca'));

  it('accepts valid answers and skips optional ones', () => {
    expect(validateAnswers(questions, { pain: 3, visits: false })).toEqual([]);
    expect(
      validateAnswers(questions, { pain: 10, visits: true, notes: 'bé', mood: 'bad' }),
    ).toEqual([]);
  });

  it('reports missing, out of range, wrong type and unknown answers', () => {
    expect(validateAnswers(questions, {})).toEqual(['pain', 'visits']);
    expect(
      validateAnswers(questions, {
        pain: 11,
        visits: 'sí',
        notes: 'massa llarg',
        mood: 'x',
        extra: 1,
      }),
    ).toEqual(['extra', 'pain', 'visits', 'notes', 'mood']);
    expect(validateAnswers(questions, { pain: 2.5, visits: true })).toEqual(['pain']);
  });

  it('resolves texts in the requested locale with Catalan as fallback', () => {
    expect(resolveQuestion(templates[0]!, 'es').label).toBe('Dolor (es)');
    expect(resolveQuestion(templates[3]!, 'en').options).toEqual([
      { value: 'good', label: 'Bé' },
      { value: 'bad', label: 'Bad' },
    ]);
  });
});

describe('advanceLabelCa', () => {
  it('names every reminder advance in Catalan', () => {
    expect(NOTIFICATION_ADVANCES.map(advanceLabelCa)).toEqual([
      '5 minuts abans',
      '15 minuts abans',
      '30 minuts abans',
      '1 hora abans',
      '1 dia abans',
    ]);
    expect(advanceLabelCa(120)).toBe('2 hores abans');
  });
});
