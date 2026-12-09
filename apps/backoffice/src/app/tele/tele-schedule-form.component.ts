import { Component, computed, inject, input, type OnInit, output } from '@angular/core';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import {
  MatTimepicker,
  MatTimepickerInput,
  MatTimepickerToggle,
} from '@angular/material/timepicker';
import { MatSelectModule } from '@angular/material/select';
import {
  MEETING_PROVIDER_LABELS,
  MeetingProviderKind,
  meetingUrlMatches,
  type ScheduleTeleconsultationInput,
  type SlotPeriod,
  TELECONSULTATION_DURATIONS,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import { type DateValue, hourMinute, isoDate, validTime } from '../core/date-fields';
import { I18n } from '../i18n/i18n.service';
import { todayLocal } from '../plans/plan-labels';

/** Hora de començament per defecte de cada franja preferida. */
const PERIOD_START: Record<SlotPeriod, string> = {
  MORNING: '09:00',
  MIDDAY: '13:00',
  AFTERNOON: '17:00',
};

/** Valors inicials: la data actual de la tele-consulta o la primera franja que va proposar el pacient. */
export function scheduleDefaults(
  consultation: TeleconsultationView | null,
  today: string,
): ScheduleTeleconsultationInput {
  if (consultation?.localDate && consultation.localTime) {
    return {
      date: consultation.localDate,
      time: consultation.localTime,
      durationMinutes: consultation.durationMinutes,
      provider: consultation.provider ?? 'MEET',
      meetingUrl: consultation.meetingUrl ?? '',
    };
  }
  const slot = consultation?.preferredSlots[0];
  return {
    date: slot && slot.date >= today ? slot.date : today,
    time: slot ? PERIOD_START[slot.period] : '17:00',
    durationMinutes: 30,
    provider: 'MEET',
    meetingUrl: '',
  };
}

/**
 * Data, hora, durada, plataforma i enllaç d'una tele-consulta (RF-BO-4, ADR-042). Valida que l'enllaç
 * sigui del proveïdor triat, com l'API.
 */
@Component({
  selector: 'er-tele-schedule-form',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    // Les peces soltes: el mòdul porta el seu MatDatepickerIntl i no es traduiria (ADR-092).
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatTimepicker,
    MatTimepickerInput,
    MatTimepickerToggle,
    MatSelectModule,
    TranslatePipe,
  ],
  // Les etiquetes del calendari, traduïdes (ADR-092).
  providers: [provideDatepickerIntl()],
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="form">
      <div class="row">
        <mat-form-field appearance="outline">
          <mat-label>{{ 'tele.form.date' | translate }}</mat-label>
          <input matInput [matDatepicker]="datePicker" formControlName="date" [min]="today" />
          <mat-datepicker-toggle matIconSuffix [for]="datePicker" />
          <mat-datepicker #datePicker />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'tele.form.time' | translate }}</mat-label>
          <input matInput [matTimepicker]="timePicker" formControlName="time" />
          <mat-timepicker-toggle
            matIconSuffix
            [for]="timePicker"
            [aria-label]="'common.timepicker.open' | translate"
          />
          <mat-timepicker #timePicker interval="15m" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'tele.form.duration' | translate }}</mat-label>
          <mat-select formControlName="durationMinutes">
            @for (minutes of durations; track minutes) {
              <mat-option [value]="minutes">{{ durationText(minutes) }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'tele.form.provider' | translate }}</mat-label>
          <mat-select formControlName="provider">
            @for (provider of providers(); track provider.value) {
              <mat-option [value]="provider.value">{{ provider.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <mat-form-field appearance="outline" class="url">
        <mat-label>{{ 'tele.form.url' | translate }}</mat-label>
        <input matInput type="url" formControlName="meetingUrl" placeholder="https://…" />
        @if (form.controls.meetingUrl.invalid && form.controls.meetingUrl.touched) {
          <mat-error>{{ urlError() }}</mat-error>
        }
      </mat-form-field>
      <div class="actions">
        <button mat-flat-button type="submit" [disabled]="busy()">
          {{ submitLabel() ?? ('common.actions.confirm' | translate) }}
        </button>
        <button mat-button type="button" (click)="dismissed.emit()">
          {{ 'common.actions.close' | translate }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .form {
      display: grid;
      gap: 0.25rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .url {
      width: 100%;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class TeleScheduleFormComponent implements OnInit {
  readonly consultation = input<TeleconsultationView | null>(null);
  /** Text del botó d'enviar (per defecte, «Confirmar»). */
  readonly submitLabel = input<string>();
  readonly busy = input(false);
  readonly submitted = output<ScheduleTeleconsultationInput>();
  readonly dismissed = output();

  private readonly i18n = inject(I18n);
  protected readonly today = todayLocal();
  protected readonly durations = TELECONSULTATION_DURATIONS;
  protected readonly providers = computed(() =>
    Object.values(MeetingProviderKind).map((value) => ({
      value,
      label: MEETING_PROVIDER_LABELS[this.i18n.lang()][value],
    })),
  );

  readonly form = new FormGroup({
    date: new FormControl<DateValue | null>('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    time: new FormControl<DateValue | null>('', {
      nonNullable: true,
      validators: [Validators.required, validTime],
    }),
    durationMinutes: new FormControl(30, { nonNullable: true }),
    provider: new FormControl<MeetingProviderKind>('MEET', { nonNullable: true }),
    meetingUrl: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, (control) => this.urlMatchesProvider(control)],
    }),
  });

  constructor() {
    // En canviar de plataforma, l'enllaç es torna a validar.
    this.form.controls.provider.valueChanges.subscribe(() =>
      this.form.controls.meetingUrl.updateValueAndValidity(),
    );
  }

  ngOnInit(): void {
    const defaults = scheduleDefaults(this.consultation(), this.today);
    this.form.setValue(defaults);
  }

  /** L'enllaç és del proveïdor triat (la mateixa regla que l'API). */
  private urlMatchesProvider(control: AbstractControl): ValidationErrors | null {
    const url = String(control.value ?? '').trim();
    const provider = this.form?.controls.provider.value ?? 'MEET';
    return !url || meetingUrlMatches(provider, url) ? null : { provider: true };
  }

  protected urlError(): string {
    const provider = this.form.controls.provider.value;
    return provider === 'OTHER'
      ? this.i18n.t('tele.form.urlHttps')
      : this.i18n.t('tele.form.urlProvider', {
          provider: MEETING_PROVIDER_LABELS[this.i18n.lang()][provider],
          example:
            provider === 'MEET'
              ? 'https://meet.google.com/abc-defg-hij'
              : 'https://us02web.zoom.us/j/…',
        });
  }

  protected durationText(minutes: number): string {
    return this.i18n.plural('tele.minutes', minutes);
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.submitted.emit({
      ...value,
      date: isoDate(value.date),
      time: hourMinute(value.time),
      meetingUrl: value.meetingUrl.trim(),
    });
  }
}
