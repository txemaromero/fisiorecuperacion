import { effect, inject, Injectable, type Provider, untracked } from '@angular/core';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { I18n } from '../i18n/i18n.service';

/**
 * Etiquetes del calendari en l'idioma del backoffice (ADR-092). Es dona en cada pantalla que fa servir
 * `matDatepicker` (`provideDatepickerIntl`): així el codi del calendari no entra al paquet inicial.
 */
@Injectable()
export class ErDatepickerIntl extends MatDatepickerIntl {
  private readonly i18n = inject(I18n);

  constructor() {
    super();
    effect(() => {
      this.i18n.lang();
      untracked(() => this.translate());
    });
  }

  override formatYearRangeLabel(start: string, end: string): string {
    return this.t('yearRange', { start, end });
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.t(`common.datepicker.${key}`, params);
  }

  private translate(): void {
    this.calendarLabel = this.t('calendar');
    this.openCalendarLabel = this.t('open');
    this.closeCalendarLabel = this.t('close');
    this.prevMonthLabel = this.t('prevMonth');
    this.nextMonthLabel = this.t('nextMonth');
    this.prevYearLabel = this.t('prevYear');
    this.nextYearLabel = this.t('nextYear');
    this.prevMultiYearLabel = this.t('prevYears');
    this.nextMultiYearLabel = this.t('nextYears');
    this.switchToMonthViewLabel = this.t('chooseDate');
    this.switchToMultiYearViewLabel = this.t('chooseMonthYear');
    this.startDateLabel = this.t('startDate');
    this.endDateLabel = this.t('endDate');
    this.comparisonDateLabel = this.t('comparison');
    this.changes.next();
  }
}

/** Per als components amb `matDatepicker`: les etiquetes del calendari traduïdes. */
export function provideDatepickerIntl(): Provider {
  return { provide: MatDatepickerIntl, useClass: ErDatepickerIntl };
}
