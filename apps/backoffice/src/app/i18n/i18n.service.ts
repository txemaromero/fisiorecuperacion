import { computed, inject, Injectable, signal } from '@angular/core';
import {
  DEFAULT_LOCALE,
  INTL_LOCALE,
  isSupportedLocale,
  type Locale,
  longDate,
} from '@e-rehab/shared';
import { TranslateService } from '@ngx-translate/core';
import { DICTIONARIES } from './dictionaries';

const STORAGE_KEY = 'er.bo.locale';

let activeLang: (() => Locale) | null = null;
let activeTranslate: ((key: string, params?: Record<string, unknown>) => string) | null = null;

/** Idioma actiu, per a les funcions que no tenen injecció (missatges d'error, ajudants de text). */
export function activeLocale(): Locale {
  return activeLang?.() ?? DEFAULT_LOCALE;
}

/** Text traduït des de fora d'un component (no reactiu: per a missatges puntuals). */
export function tr(key: string, params?: Record<string, unknown>): string {
  return activeTranslate ? activeTranslate(key, params) : key;
}

function storedLocale(): Locale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value && isSupportedLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/** L'idioma triat, si n'hi ha; si no, el del navegador si és castellà o anglès; si no, el català. */
export function initialLocale(): Locale {
  const stored = storedLocale();
  if (stored) return stored;
  const languages = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []);
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0] ?? '';
    if (isSupportedLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

/**
 * Idioma del backoffice (ADR-051, ADR-059): català, castellà o anglès, canviable en calent. Les plantilles fan servir
 * la pipe `translate` de `@ngx-translate/core`; el codi TS i els `computed`, `t()`, que depèn del senyal
 * `lang` i es torna a calcular en canviar d'idioma. L'elecció es desa al navegador (es conserva en
 * tancar la sessió) i, amb sessió, al servidor (correus i avisos en el mateix idioma, ADR-052).
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly translate = inject(TranslateService);
  private readonly current = signal<Locale>(DEFAULT_LOCALE);
  /** Idioma actual. */
  readonly lang = this.current.asReadonly();
  /** Etiqueta per a `Intl` (`ca-ES`, `es-ES`, `en-GB`). */
  readonly intl = computed(() => INTL_LOCALE[this.current()]);

  constructor() {
    this.translate.setTranslation(DEFAULT_LOCALE, DICTIONARIES[DEFAULT_LOCALE]);
    this.translate.setFallbackLang(DEFAULT_LOCALE);
    this.apply(initialLocale());
    activeLang = () => this.lang();
    activeTranslate = (key, params) => this.t(key, params);
  }

  /** La persona ha triat un idioma en aquest dispositiu. */
  hasChoice(): boolean {
    return storedLocale() !== null;
  }

  /** Canvia l'idioma de tot el backoffice a l'instant. */
  use(locale: Locale, remember = true): void {
    if (remember) {
      try {
        localStorage.setItem(STORAGE_KEY, locale);
      } catch {
        // Sense emmagatzematge: l'idioma durarà fins que es tanqui la app.
      }
    }
    this.apply(locale);
  }

  private apply(locale: Locale): void {
    for (const lang of new Set<Locale>([DEFAULT_LOCALE, locale])) {
      this.translate.setTranslation(lang, DICTIONARIES[lang]);
    }
    this.translate.use(locale);
    this.current.set(locale);
    if (typeof document !== 'undefined') document.documentElement.lang = locale;
  }

  /** Text traduït (reactiu dins de `computed` i plantilles: depèn de `lang`). */
  t(key: string, params?: Record<string, unknown>): string {
    this.current();
    return this.translate.instant(key, params) as string;
  }

  /** `clau.one` amb 1 i `clau.other` amb la resta; el paràmetre `{{count}}` sempre hi és. */
  plural(key: string, count: number, params?: Record<string, unknown>): string {
    return this.t(`${key}.${count === 1 ? 'one' : 'other'}`, { count, ...params });
  }

  /** «dilluns, 16 de novembre» en l'idioma actual. */
  longDate(localDate: string): string {
    return longDate(localDate, this.current());
  }
}
