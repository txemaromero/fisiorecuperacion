import { Component, computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { DICTIONARIES, keysOf } from './dictionaries';
import { I18n, initialLocale } from './i18n.service';
import { provideI18nTesting } from './testing';

@Component({ template: '' })
class EmptyPage {}

describe('i18n del backoffice', () => {
  afterEach(() => localStorage.removeItem('er.bo.locale'));

  it('has the same keys and no empty texts in every language', () => {
    const ca = keysOf(DICTIONARIES.ca).sort();
    expect(ca.length).toBeGreaterThan(50);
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

  it('starts with the saved language, then the browser one, then Catalan', () => {
    localStorage.setItem('er.bo.locale', 'es');
    expect(initialLocale()).toBe('es');
    localStorage.removeItem('er.bo.locale');
    const languages = vi.spyOn(navigator, 'languages', 'get');
    languages.mockReturnValue(['en-GB', 'en']);
    expect(initialLocale()).toBe('en');
    languages.mockReturnValue(['fr-FR', 'de']);
    expect(initialLocale()).toBe('ca');
    languages.mockRestore();
  });

  it('switches the language at once, page title included', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideI18nTesting(),
        provideRouter([
          { path: 'pacients', title: 'common.titles.patients', component: EmptyPage },
        ]),
      ],
    });
    const i18n = TestBed.inject(I18n);
    const nav = computed(() => i18n.t('common.nav.patients'));
    expect(nav()).toBe('Pacients');

    await TestBed.inject(Router).navigateByUrl('/pacients');
    const title = TestBed.inject(Title);
    expect(title.getTitle()).toBe('Pacients · Fisiorecuperación · Backoffice');

    i18n.use('es');
    TestBed.tick();
    expect(nav()).toBe('Pacientes');
    expect(title.getTitle()).toBe('Pacientes · Fisiorecuperación · Backoffice');
    expect(document.documentElement.lang).toBe('es');

    i18n.use('en');
    TestBed.tick();
    expect(title.getTitle()).toBe('Patients · Fisiorecuperación · Back office');
  });
});
