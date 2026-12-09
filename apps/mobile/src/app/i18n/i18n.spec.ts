import { TestBed } from '@angular/core/testing';
import { computed } from '@angular/core';
import { DICTIONARIES, keysOf } from './dictionaries';
import { I18n, initialLocale } from './i18n.service';
import { provideI18nTesting } from './testing';

describe('i18n', () => {
  afterEach(() => localStorage.removeItem('er.locale'));

  it('has the same keys and no empty texts in every language', () => {
    const ca = keysOf(DICTIONARIES.ca).sort();
    expect(ca.length).toBeGreaterThan(100);
    expect(keysOf(DICTIONARIES.es).sort()).toEqual(ca);
    expect(keysOf(DICTIONARIES.en).sort()).toEqual(ca);
    for (const locale of ['ca', 'es', 'en'] as const) {
      const empty = keysOf(DICTIONARIES[locale]).filter((key) => {
        const value = key
          .split('.')
          .reduce<unknown>(
            (node, part) => (node as Record<string, unknown>)[part],
            DICTIONARIES[locale],
          );
        return typeof value !== 'string' || value.trim() === '';
      });
      expect(empty, `textos buits en ${locale}`).toEqual([]);
    }
  });

  it('starts with the saved language, then the device one, then Catalan', () => {
    localStorage.setItem('er.locale', 'es');
    expect(initialLocale()).toBe('es');
    localStorage.removeItem('er.locale');
    const languages = vi.spyOn(navigator, 'languages', 'get');
    languages.mockReturnValue(['en-GB', 'en']);
    expect(initialLocale()).toBe('en');
    languages.mockReturnValue(['fr-FR', 'de']);
    expect(initialLocale()).toBe('ca');
    languages.mockRestore();
  });

  it('switches the whole app language at once (hot), plurals and dates included', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    const i18n = TestBed.inject(I18n);
    const tab = computed(() => i18n.t('common.tabs.configuracio'));
    expect(tab()).toBe('Configuració');
    expect(i18n.plural('common.tabs.unread', 1)).toBe('1 missatge sense llegir');
    expect(i18n.longDate('2026-11-16')).toBe('dilluns, 16 de novembre');

    i18n.use('en');
    expect(tab()).toBe('Settings');
    expect(i18n.plural('common.tabs.unread', 3)).toBe('3 unread messages');
    expect(i18n.longDate('2026-11-16')).toBe('Monday, 16 November');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('er.locale')).toBe('en');

    i18n.use('es');
    expect(tab()).toBe('Configuración');
    expect(i18n.intl()).toBe('es-ES');
  });
});
