import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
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
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type BoCatalogTreatment,
  type BoPatientDetail,
  type CreatePlanInput,
  INTL_LOCALE,
  type Locale,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import { type DateValue, hourMinute, isoDate, validTime } from '../core/date-fields';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { activeLocale, I18n } from '../i18n/i18n.service';
import { BoPlansApi } from './bo-plans.api';
import { todayLocal, WEEKDAY_OPTIONS } from './plan-labels';

type PhaseForm = FormGroup<{
  treatmentId: FormControl<string>;
  durationDays: FormControl<number>;
  weekdays: FormControl<number[]>;
  suggestedTime: FormControl<DateValue | null>;
  advanceAfterSessions: FormControl<number | null>;
}>;

function phaseForm(previous?: PhaseForm): PhaseForm {
  return new FormGroup({
    treatmentId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    durationDays: new FormControl(14, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(365)],
    }),
    weekdays: new FormControl<number[]>(previous?.controls.weekdays.value ?? [1, 3, 5], {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(1)],
    }),
    suggestedTime: new FormControl<DateValue | null>(
      previous?.controls.suggestedTime.value ?? '18:00',
      { nonNullable: true, validators: [Validators.required, validTime] },
    ),
    advanceAfterSessions: new FormControl<number | null>(null, [
      Validators.min(1),
      Validators.max(500),
    ]),
  });
}

/** Nom del tractament per triar-lo, en l'idioma actiu (el català si no està traduït). */
export function treatmentOption(t: BoCatalogTreatment, locale: Locale = activeLocale()): string {
  return t.name[locale] || t.name.ca;
}

/**
 * Nou pla per a un pacient (RF-BO-2, versió de la Fase 3): fases amb tractaments publicats, data
 * d'inici, durada, dies, hora i pas de fase automàtic opcional. L'ajust de càrrega per exercici i
 * l'editor complet arriben a la Fase 8 (l'API ja l'accepta).
 */
@Component({
  selector: 'er-new-plan',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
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
    <a mat-button [routerLink]="['/pacients', id()]">{{ 'plans.new.back' | translate }}</a>
    <h1>
      @if (patient.value(); as p) {
        {{ 'plans.new.titleFor' | translate: { name: p.fullName } }}
      } @else {
        {{ 'plans.new.title' | translate }}
      }
    </h1>

    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <div class="row">
        <mat-form-field appearance="outline">
          <mat-label>{{ 'plans.new.startDate' | translate }}</mat-label>
          <input matInput [matDatepicker]="startPicker" formControlName="startDate" [min]="today" />
          <mat-datepicker-toggle matIconSuffix [for]="startPicker" />
          <mat-datepicker #startPicker />
          @if (form.controls.startDate.hasError('required')) {
            <mat-error>{{ 'plans.new.startDateRequired' | translate }}</mat-error>
          }
        </mat-form-field>
        <mat-form-field appearance="outline" class="grow">
          <mat-label>{{ 'plans.new.goal' | translate }}</mat-label>
          <input matInput formControlName="goal" maxlength="500" />
        </mat-form-field>
      </div>

      @for (phase of form.controls.phases.controls; track phase; let i = $index) {
        <mat-card appearance="outlined" [formGroup]="phase">
          <mat-card-content>
            <div class="phase-title">
              <h2 [id]="'phase-' + i">{{ 'plans.new.phase' | translate: { number: i + 1 } }}</h2>
              @if (form.controls.phases.length > 1) {
                <button mat-button type="button" (click)="removePhase(i)">
                  {{ 'plans.new.removePhase' | translate: { number: i + 1 } }}
                </button>
              }
            </div>
            <mat-form-field appearance="outline" class="full">
              <mat-label>{{ 'plans.new.treatment' | translate }}</mat-label>
              <mat-select formControlName="treatmentId">
                @for (t of treatments(); track t.id) {
                  <mat-option [value]="t.id">{{ t.label }}</mat-option>
                }
              </mat-select>
              @if (phase.controls.treatmentId.hasError('required')) {
                <mat-error>{{ 'plans.new.treatmentRequired' | translate }}</mat-error>
              }
            </mat-form-field>
            <div class="row">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'plans.new.duration' | translate }}</mat-label>
                <input matInput type="number" min="1" max="365" formControlName="durationDays" />
                @if (phase.controls.durationDays.invalid) {
                  <mat-error>{{ 'plans.new.durationRange' | translate }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'plans.new.suggestedTime' | translate }}</mat-label>
                <input matInput [matTimepicker]="timePicker" formControlName="suggestedTime" />
                <mat-timepicker-toggle
                  matIconSuffix
                  [for]="timePicker"
                  [aria-label]="'common.timepicker.open' | translate"
                />
                <mat-timepicker #timePicker interval="15m" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'plans.new.advanceAfter' | translate }}</mat-label>
                <input
                  matInput
                  type="number"
                  min="1"
                  formControlName="advanceAfterSessions"
                  [placeholder]="'plans.new.optional' | translate"
                />
              </mat-form-field>
            </div>
            <p class="label" [id]="'weekdays-' + i">{{ 'plans.new.weekdays' | translate }}</p>
            <mat-button-toggle-group
              multiple
              formControlName="weekdays"
              [attr.aria-labelledby]="'weekdays-' + i"
            >
              @for (day of weekdays; track day.value) {
                <!-- L'abreviatura es veu; el lector de pantalla diu el nom sencer (sense aria-label: el nom
                     surt del contingut i no contradiu el text visible). -->
                <mat-button-toggle [value]="day.value">
                  <span aria-hidden="true">{{ day.short }}</span>
                  <span class="er-visually-hidden">{{ day.long }}</span>
                </mat-button-toggle>
              }
            </mat-button-toggle-group>
            @if (phase.controls.weekdays.invalid && phase.touched) {
              <p class="er-error">{{ 'plans.new.weekdaysRequired' | translate }}</p>
            }
          </mat-card-content>
        </mat-card>
      }

      @if (form.controls.phases.length < 10) {
        <button mat-stroked-button type="button" (click)="addPhase()">
          {{ 'plans.new.addPhase' | translate }}
        </button>
      }

      @if (error(); as message) {
        <p class="er-error" role="alert">{{ message }}</p>
      }
      <div class="actions">
        <button mat-flat-button type="submit" [disabled]="busy()">
          {{ 'plans.new.create' | translate }}
        </button>
        <a mat-button [routerLink]="['/pacients', id()]">{{
          'common.actions.cancel' | translate
        }}</a>
      </div>
    </form>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    form {
      display: grid;
      gap: 1rem;
      max-width: 48rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .grow,
    .full {
      flex: 1;
      width: 100%;
    }
    .phase-title {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 0.75rem;
    }
    .label {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-body-medium);
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class NewPlanPage {
  /** Id del pacient (paràmetre de la ruta). */
  readonly id = input.required<string>();

  private readonly api = inject(BoPlansApi);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly today = todayLocal();
  protected readonly weekdays = WEEKDAY_OPTIONS;
  protected readonly patient = httpResource<BoPatientDetail>(
    () => `${this.baseUrl}/bo/patients/${encodeURIComponent(this.id())}`,
  );
  private readonly published = this.api.publishedTreatments();
  protected readonly treatments = computed(() => {
    const locale = this.i18n.lang();
    return [...(this.published.value() ?? [])]
      .map((t) => ({ id: t.id, label: treatmentOption(t, locale) }))
      .sort((a, b) => a.label.localeCompare(b.label, INTL_LOCALE[locale]));
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  readonly form = new FormGroup({
    startDate: new FormControl<DateValue | null>(this.today, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    goal: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    phases: new FormArray<PhaseForm>([phaseForm()]),
  });

  addPhase(): void {
    this.form.controls.phases.push(phaseForm(this.form.controls.phases.controls.at(-1)));
  }

  removePhase(index: number): void {
    this.form.controls.phases.removeAt(index);
  }

  /** Cos de la petició (exportat per als tests). */
  input(): CreatePlanInput {
    const value = this.form.getRawValue();
    return {
      patientId: this.id(),
      goal: value.goal.trim() || undefined,
      startDate: isoDate(value.startDate),
      phases: value.phases.map((p) => ({
        treatmentId: p.treatmentId,
        durationDays: Number(p.durationDays),
        weekdays: [...p.weekdays].sort(),
        suggestedTime: hourMinute(p.suggestedTime),
        advanceAfterSessions: p.advanceAfterSessions ? Number(p.advanceAfterSessions) : null,
      })),
    };
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.i18n.t('plans.new.invalid'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const plan = await this.api.create(this.input());
      this.snackBar.open(this.i18n.t('plans.new.created'), undefined, { duration: 4000 });
      await this.router.navigate(['/plans', plan.id]);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
