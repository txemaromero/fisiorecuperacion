import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL_DOCUMENT_TYPES } from '@e-rehab/shared';
import { legalTexts } from './legal-texts';

const repoRoot = resolve(__dirname, '../../..');
const PLACEHOLDER = /\{\{[A-ZÇ_]+\}\}/g;
const placeholders = (body: string) => [...new Set(body.match(PLACEHOLDER) ?? [])].sort();

describe('legal texts of the seed in Catalan, Spanish and English', () => {
  const texts = legalTexts(repoRoot);
  const catalan = texts.filter((t) => t.locale === 'ca');

  it('has the four texts in Catalan, the source language', () => {
    expect(catalan.map((t) => t.text.type).sort()).toEqual([...LEGAL_DOCUMENT_TYPES].sort());
  });

  it('translates each one with the same type, version and placeholders', () => {
    for (const locale of ['es', 'en'] as const) {
      const translated = texts.filter((t) => t.locale === locale);
      expect(translated.map((t) => t.file)).toEqual(catalan.map((t) => t.file));
      for (const source of catalan) {
        const translation = translated.find((t) => t.file === source.file)!.text;
        expect(translation.type, `${locale}/${source.file}`).toBe(source.text.type);
        // La mateixa versió: canviar d'idioma no demana tornar a acceptar res.
        expect(translation.version, `${locale}/${source.file}`).toBe(source.text.version);
        expect(translation.title.trim(), `${locale}/${source.file}`).not.toBe('');
        expect(translation.title, `${locale}/${source.file}`).not.toBe(source.text.title);
        // L'API substitueix aquests camps: no es poden traduir ni perdre.
        expect(placeholders(translation.body), `${locale}/${source.file}`).toEqual(
          placeholders(source.text.body),
        );
      }
    }
  });
});
