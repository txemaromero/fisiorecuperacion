import { normalizeForSearch } from '@e-rehab/shared';

type SearchPart = string | readonly string[] | object | null | undefined;

/**
 * Text de cerca d'una entitat (ADR-025): tots els idiomes dels textos traduïbles i les etiquetes,
 * normalitzats i units. Es desa a `searchText` i es cerca amb LIKE (índex GIN trigrama).
 */
export function buildSearchText(...parts: SearchPart[]): string {
  const words: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (typeof part === 'string') words.push(part);
    else if (Array.isArray(part)) words.push(...part);
    else words.push(...Object.values(part).filter((v): v is string => typeof v === 'string'));
  }
  return normalizeForSearch(words.join(' '));
}
