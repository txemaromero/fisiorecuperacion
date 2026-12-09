import { describe, expect, it } from 'vitest';
import { compareAssessments, emptyAssessment, validateAssessment } from './assessments.js';

const valid = {
  ...emptyAssessment(),
  rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 95 }],
  muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT', grade: 3 }],
  pain: 7,
  dailyLifeImpact: 6,
  specificScale: { name: 'Lysholm', score: 52, max: 100, higherIsBetter: true },
  adherence: { exercisesPerWeek: 4, doubts: 3 },
  saturation: { inPersonNeed: 5, externalInfo: 4 },
};

describe('validateAssessment', () => {
  it('accepts a complete assessment and trims the names', () => {
    const result = validateAssessment('INITIAL', {
      ...valid,
      muscleStrength: [{ muscle: '  Quàdriceps ', side: 'RIGHT', grade: 3 }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.muscleStrength[0]?.muscle).toBe('Quàdriceps');
  });

  it('rejects Daniels outside 0–5, scales outside 1–10 and unknown sides', () => {
    const result = validateAssessment('FOLLOW_UP', {
      ...valid,
      muscleStrength: [{ muscle: 'Isquiotibials', side: 'LEFT', grade: 6 }],
      rangeOfMotion: [{ joint: 'Genoll', movement: 'Extensió', side: 'UP', degrees: -5 }],
      pain: 0,
      adherence: { exercisesPerWeek: 3, doubts: 11 },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual(
        expect.arrayContaining([
          'muscleStrength.0.grade',
          'rangeOfMotion.0.side',
          'rangeOfMotion.0.degrees',
          'pain',
          'adherence.doubts',
        ]),
      );
    }
  });

  it('only allows satisfaction and perceived improvement in the final assessment', () => {
    const final = { ...valid, satisfaction: 9, perceivedImprovement: 8 };
    expect(validateAssessment('FINAL', final).ok).toBe(true);
    const initial = validateAssessment('INITIAL', final);
    expect(initial.ok).toBe(false);
    if (!initial.ok) expect(initial.errors).toEqual(['satisfaction', 'perceivedImprovement']);
  });

  it('rejects a score above the scale maximum', () => {
    const result = validateAssessment('INITIAL', {
      ...valid,
      specificScale: { name: 'Lysholm', score: 120, max: 100, higherIsBetter: true },
    });
    expect(result.ok).toBe(false);
  });
});

describe('compareAssessments', () => {
  it('matches the balances and knows which direction is better', () => {
    const latest = {
      ...emptyAssessment(),
      rangeOfMotion: [
        { joint: 'genoll', movement: 'flexió', side: 'RIGHT' as const, degrees: 125 },
      ],
      muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT' as const, grade: 5 }],
      pain: 2,
      specificScale: { name: 'Lysholm', score: 88, max: 100, higherIsBetter: true },
      satisfaction: 9,
    };
    const result = validateAssessment('INITIAL', valid);
    if (!result.ok) throw new Error('invalid');
    const rows = compareAssessments(result.data, latest);
    const by = (metric: string) => rows.find((r) => r.metric === metric);

    expect(by('rangeOfMotion')).toMatchObject({
      initial: 95,
      latest: 125,
      delta: 30,
      improved: true,
    });
    expect(by('muscleStrength')).toMatchObject({ initial: 3, latest: 5, improved: true });
    expect(by('pain')).toMatchObject({ initial: 7, latest: 2, delta: -5, improved: true });
    expect(by('specificScale')).toMatchObject({ initial: 52, latest: 88, improved: true });
    expect(by('dailyLifeImpact')).toMatchObject({ initial: 6, latest: null, delta: null });
    expect(by('satisfaction')).toMatchObject({ initial: null, latest: 9 });
  });
});
