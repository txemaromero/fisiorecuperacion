import {
  effect,
  type EnvironmentProviders,
  inject,
  Injectable,
  isDevMode,
  makeEnvironmentProviders,
  provideAppInitializer,
  untracked,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { DEFAULT_LOCALE, type Locale } from '@e-rehab/shared';
import {
  type MissingTranslationHandler,
  type MissingTranslationHandlerParams,
  provideMissingTranslationHandler,
  provideTranslateLoader,
  provideTranslateService,
  type TranslateLoader,
  type TranslationObject,
} from '@ngx-translate/core';
import { type Observable, of } from 'rxjs';
import { provideErDates } from '../core/date-adapter';
import { DatePickerLocale } from '../core/date-picker-locale';
import { DICTIONARIES } from './dictionaries';
import { I18n } from './i18n.service';

/** Els diccionaris van dins del paquet del backoffice (sense descàrregues). */
export class BundledTranslateLoader implements TranslateLoader {
  getTranslation(lang: string): Observable<TranslationObject> {
    return of((DICTIONARIES[lang as Locale] ?? DICTIONARIES[DEFAULT_LOCALE]) as TranslationObject);
  }
}

/** Una clau sense text: en desenvolupament, es veu a la consola (i a la pantalla, la clau). */
export class ReportMissingTranslation implements MissingTranslationHandler {
  handle(params: MissingTranslationHandlerParams): string {
    if (isDevMode()) console.warn(`[i18n] Falta el text «${params.key}»`);
    return params.key;
  }
}

/**
 * Títol de la pestanya del navegador: el `title` de cada ruta és una clau (`titles.patients`) i s'hi
 * afegeix el nom del backoffice. Es torna a escriure quan canvia l'idioma.
 */
@Injectable()
export class I18nTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18n);
  private key: string | undefined;

  constructor() {
    super();
    effect(() => {
      this.i18n.lang();
      untracked(() => this.apply());
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key = this.buildTitle(snapshot);
    this.apply();
  }

  private apply(): void {
    const suffix = this.i18n.t('common.titles.suffix');
    this.title.setTitle(this.key ? `${this.i18n.t(this.key)} · ${suffix}` : suffix);
  }
}

/**
 * i18n del backoffice (ADR-059): `@ngx-translate/core` amb els diccionaris de `texts/`, i els selectors
 * de data i d'hora en l'idioma del backoffice (ADR-092).
 */
export function provideI18n(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideTranslateService({
      fallbackLang: DEFAULT_LOCALE,
      loader: provideTranslateLoader(BundledTranslateLoader),
      missingTranslationHandler: provideMissingTranslationHandler(ReportMissingTranslation),
    }),
    { provide: TitleStrategy, useClass: I18nTitleStrategy },
    provideErDates(),
    provideAppInitializer(() => {
      inject(I18n);
      inject(DatePickerLocale);
    }),
  ]);
}
