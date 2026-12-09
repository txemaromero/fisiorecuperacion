/**
 * Textos legals del seed (`docs/legal/<idioma>/*.md`): el català és la font i el castellà i l'anglès en
 * són traduccions, amb el mateix tipus, la mateixa versió i els mateixos camps ({{ENTITAT}}…) que
 * l'API substitueix. Tots estan pendents de revisió jurídica.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type LegalDocumentType, type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';

export interface LegalText {
  type: LegalDocumentType;
  version: string;
  title: string;
  body: string;
}

/** Llegeix un text legal amb capçalera YAML mínima (type, version, title). */
export function readLegal(path: string): LegalText {
  const raw = readFileSync(path, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) throw new Error(`${path}: falta la capçalera`);
  const meta = Object.fromEntries(
    match[1]!.split(/\r?\n/).map((line) => {
      const [key, ...rest] = line.split(':');
      return [
        key!.trim(),
        rest
          .join(':')
          .trim()
          .replace(/^'(.*)'$/, '$1'),
      ];
    }),
  );
  return {
    type: meta['type'] as LegalDocumentType,
    version: meta['version']!,
    title: meta['title']!,
    body: match[2]!.trim(),
  };
}

/** Els textos de cada idioma que hi hagi a `docs/legal/` (fitxer, idioma i contingut). */
export function legalTexts(repoRoot: string): { file: string; locale: Locale; text: LegalText }[] {
  return SUPPORTED_LOCALES.flatMap((locale) => {
    const dir = join(repoRoot, 'docs', 'legal', locale);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.endsWith('.md'))
      .sort()
      .map((file) => ({ file, locale, text: readLegal(join(dir, file)) }));
  });
}
