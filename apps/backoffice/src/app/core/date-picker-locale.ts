import { effect, inject, Injectable, untracked } from '@angular/core';
import { DateAdapter } from '@angular/material/core';
import { I18n } from '../i18n/i18n.service';

/**
 * Els selectors de data i d'hora segueixen l'idioma del backoffice (ADR-092): el format de les dates
 * canvia a l'instant quan es canvia l'idioma. Les etiquetes del calendari, a `provideDatepickerIntl`.
 */
@Injectable({ providedIn: 'root' })
export class DatePickerLocale {
  private readonly adapter = inject<DateAdapter<Date>>(DateAdapter);
  private readonly i18n = inject(I18n);

  constructor() {
    effect(() => {
      const locale = this.i18n.intl();
      untracked(() => this.adapter.setLocale(locale));
    });
  }
}
