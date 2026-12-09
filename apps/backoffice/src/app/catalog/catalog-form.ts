import type { AbstractControl, ValidationErrors } from '@angular/forms';
import { parseList } from './catalog-labels';

/** Valor de l'id a la ruta per crear un element nou (`/cataleg/exercicis/nou`). */
export const NEW_ID = 'nou';

/** Nombre enter (o buit). */
export function integerValidator(control: AbstractControl<number | null>): ValidationErrors | null {
  return control.value === null || Number.isInteger(control.value) ? null : { integer: true };
}

/** Fins a 20 etiquetes de 40 caràcters com a màxim (com l'API). */
export function tagsError(text: string): 'tooMany' | 'tooLong' | null {
  const tags = parseList(text);
  if (tags.length > 20) return 'tooMany';
  if (tags.some((tag) => tag.length > 40)) return 'tooLong';
  return null;
}

export function tagsValidator(control: AbstractControl<string>): ValidationErrors | null {
  const error = tagsError(control.value);
  return error ? { [error]: true } : null;
}

/** Enllaç `https://` amb domini (l'API ho torna a comprovar amb `IsUrl`). */
export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Mateixos elements i en el mateix ordre. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Mou l'element `index` una posició amunt (-1) o avall (+1). Retorna una llista nova. */
export function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
    return [...items];
  }
  const result = [...items];
  [result[index], result[target]] = [result[target]!, result[index]!];
  return result;
}
