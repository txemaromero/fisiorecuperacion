import {
  type EnvironmentProviders,
  inject,
  isDevMode,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core';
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
import { DICTIONARIES } from './dictionaries';
import { I18n } from './i18n.service';

/** Els diccionaris són a la app (sense descàrregues: funcionen sense connexió). */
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

/** i18n de la app (ADR-051): `@ngx-translate/core` amb els diccionaris de `texts/`. */
export function provideI18n(): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideTranslateService({
      fallbackLang: DEFAULT_LOCALE,
      loader: provideTranslateLoader(BundledTranslateLoader),
      missingTranslationHandler: provideMissingTranslationHandler(ReportMissingTranslation),
    }),
    provideAppInitializer(() => {
      inject(I18n);
    }),
  ]);
}
