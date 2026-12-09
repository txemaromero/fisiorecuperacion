import { describe, expect, it } from 'vitest';
import { EDITORIAL_TRANSITIONS, normalizeForSearch } from './catalog.js';

describe('normalizeForSearch', () => {
  it('ignores case and diacritics', () => {
    expect(normalizeForSearch('Pròtesi de GENOLL')).toBe('protesi de genoll');
    expect(normalizeForSearch('Tendó rotulià')).toBe('tendo rotulia');
    expect(normalizeForSearch('  Canell / Mà  ')).toBe('canell / ma');
  });

  it('treats the Catalan geminated l the same in every spelling', () => {
    expect(normalizeForSearch('col·lateral')).toBe('collateral');
    expect(normalizeForSearch('col.lateral')).toBe('collateral');
    expect(normalizeForSearch('COL·LATERAL')).toBe('collateral');
  });

  it('removes LIKE wildcards', () => {
    expect(normalizeForSearch(String.raw`50%_x\y`)).toBe('50 x y');
  });
});

describe('EDITORIAL_TRANSITIONS', () => {
  it('only reaches PUBLISHED through VALIDATED', () => {
    const into = Object.entries(EDITORIAL_TRANSITIONS)
      .filter(([, targets]) => targets.includes('PUBLISHED'))
      .map(([from]) => from);
    expect(into).toEqual(['VALIDATED']);
  });
});
