import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  ASSESSMENT_KINDS,
  ASSESSMENT_LIMITS,
  type AssessmentKind,
  BODY_SIDES,
  type BodySide,
  type BoPatientDetail,
  type PlanView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { BoPlansApi } from '../plans/bo-plans.api';
import { shortDate, todayLocal } from '../plans/plan-labels';
import {
  apiFieldErrors,
  applyFieldErrors,
  assessmentInput,
  clearFieldErrors,
  createAssessmentForm,
  muscleStrengthRow,
  patchAssessmentForm,
  rangeOfMotionRow,
} from './assessment-form';
import { assessmentKindLabel, bodySideLabel, danielsLabel } from './assessment-labels';
import { BoAssessmentsApi, NEW_ASSESSMENT } from './bo-assessments.api';

const L = ASSESSMENT_LIMITS;
const range = (min: number, max: number) =>
  Array.from({ length: max - min + 1 }, (_, i) => min + i);

/**
 * Formulari de valoració clínica (RF-BO-5, ADR-061): inicial, de seguiment
 * o final. Es valida al client amb l'esquema compartit i els errors de l'API marquen els mateixos camps.
 */
@Component({
  selector: 'er-assessment-form-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    // Les peces soltes: el mòdul porta el seu MatDatepickerIntl i no es traduiria (ADR-092).
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatProgressSpinnerModule,
    MatSelectModule,
    TranslatePipe,
  ],
  // Les etiquetes del calendari, traduïdes (ADR-092).
  providers: [provideDatepickerIntl()],
  template: `
    <a mat-button [routerLink]="['/pacients', id()]">{{ 'assessments.form.back' | translate }}</a>
    <h1>{{ title() }}</h1>

    @if (!isNew() && existing.isLoading() && !existing.value()) {
      <mat-spinner diameter="32" [attr.aria-label]="'assessments.form.loading' | translate" />
    } @else if (!isNew() && existing.error()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else if (!isNew() && !current()) {
      <p role="status">{{ 'assessments.form.notFound' | translate }}</p>
    } @else {
      @if (current(); as a) {
        <p class="muted">{{ authorLine() }}</p>
      }
      <p class="muted">{{ 'assessments.form.optionalHint' | translate }}</p>

      <!-- Desplegable d'una escala de l'1 al 10 («Sense valorar» per defecte). -->
      <ng-template #scale let-control let-label="label" let-hint="hint">
        <mat-form-field appearance="outline" class="scale">
          <mat-label>{{ label | translate }}</mat-label>
          <mat-select [formControl]="control">
            <mat-option [value]="null">{{ 'assessments.form.notAssessed' | translate }}</mat-option>
            @for (value of scaleValues; track value) {
              <mat-option [value]="value">{{ value }}</mat-option>
            }
          </mat-select>
          <mat-hint>{{ hint | translate }}</mat-hint>
          <mat-error>{{ 'assessments.form.scaleError' | translate }}</mat-error>
        </mat-form-field>
      </ng-template>

      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <section aria-labelledby="general-title">
          <h2 id="general-title">{{ 'assessments.form.general.title' | translate }}</h2>
          <div class="row">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'assessments.form.general.kind' | translate }}</mat-label>
              <mat-select formControlName="kind">
                @for (kind of kinds; track kind) {
                  <mat-option [value]="kind">{{ kindLabel(kind) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'assessments.form.general.date' | translate }}</mat-label>
              <input matInput [matDatepicker]="assessedOnPicker" formControlName="assessedOn" />
              <mat-datepicker-toggle matIconSuffix [for]="assessedOnPicker" />
              <mat-datepicker #assessedOnPicker />
              <mat-error>{{ 'assessments.form.general.dateError' | translate }}</mat-error>
            </mat-form-field>
            <mat-form-field appearance="outline" class="grow">
              <mat-label>{{ 'assessments.form.general.plan' | translate }}</mat-label>
              <mat-select formControlName="planId">
                <mat-option [value]="null">{{
                  'assessments.form.general.noPlan' | translate
                }}</mat-option>
                @for (plan of planOptions(); track plan.id) {
                  <mat-option [value]="plan.id">{{ plan.label }}</mat-option>
                }
              </mat-select>
              <mat-error>{{ 'assessments.form.general.planError' | translate }}</mat-error>
            </mat-form-field>
          </div>
        </section>

        <section aria-labelledby="rom-title">
          <h2 id="rom-title">{{ 'assessments.form.rom.title' | translate }}</h2>
          <p class="muted">{{ 'assessments.form.rom.hint' | translate }}</p>
          <div formArrayName="rangeOfMotion" class="items">
            @for (row of form.controls.rangeOfMotion.controls; track row; let i = $index) {
              <div
                class="item"
                role="group"
                [formGroupName]="i"
                [attr.aria-label]="'assessments.form.rom.row' | translate: { number: i + 1 }"
              >
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'assessments.form.rom.joint' | translate }}</mat-label>
                  <input matInput formControlName="joint" [maxlength]="maxName" />
                  <mat-error>{{ 'assessments.form.textError' | translate }}</mat-error>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'assessments.form.rom.movement' | translate }}</mat-label>
                  <input matInput formControlName="movement" [maxlength]="maxName" />
                  <mat-error>{{ 'assessments.form.textError' | translate }}</mat-error>
                </mat-form-field>
                <mat-form-field appearance="outline" class="side">
                  <mat-label>{{ 'assessments.form.rom.side' | translate }}</mat-label>
                  <mat-select formControlName="side">
                    @for (side of sides; track side) {
                      <mat-option [value]="side">{{ sideLabel(side) }}</mat-option>
                    }
                  </mat-select>
                  <mat-error>{{ 'assessments.form.sideError' | translate }}</mat-error>
                </mat-form-field>
                <mat-form-field appearance="outline" class="number">
                  <mat-label>{{ 'assessments.form.rom.degrees' | translate }}</mat-label>
                  <input
                    matInput
                    type="number"
                    formControlName="degrees"
                    [min]="limits.degreesMin"
                    [max]="limits.degreesMax"
                    step="1"
                  />
                  <mat-error>{{ 'assessments.form.rom.degreesError' | translate }}</mat-error>
                </mat-form-field>
                <button
                  mat-button
                  type="button"
                  (click)="form.controls.rangeOfMotion.removeAt(i)"
                  [attr.aria-label]="
                    'assessments.form.rom.removeLabel' | translate: { number: i + 1 }
                  "
                >
                  {{ 'assessments.form.rom.remove' | translate }}
                </button>
              </div>
            } @empty {
              <p>{{ 'assessments.form.rom.empty' | translate }}</p>
            }
          </div>
          @if (form.controls.rangeOfMotion.length < limits.maxItems) {
            <button mat-stroked-button type="button" (click)="addRangeOfMotion()">
              {{ 'assessments.form.rom.add' | translate }}
            </button>
          }
        </section>

        <section aria-labelledby="muscle-title">
          <h2 id="muscle-title">{{ 'assessments.form.muscle.title' | translate }}</h2>
          <p class="muted">{{ 'assessments.form.muscle.hint' | translate }}</p>
          <div formArrayName="muscleStrength" class="items">
            @for (row of form.controls.muscleStrength.controls; track row; let i = $index) {
              <div
                class="item"
                role="group"
                [formGroupName]="i"
                [attr.aria-label]="'assessments.form.muscle.row' | translate: { number: i + 1 }"
              >
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'assessments.form.muscle.muscle' | translate }}</mat-label>
                  <input matInput formControlName="muscle" [maxlength]="maxName" />
                  <mat-error>{{ 'assessments.form.textError' | translate }}</mat-error>
                </mat-form-field>
                <mat-form-field appearance="outline" class="side">
                  <mat-label>{{ 'assessments.form.muscle.side' | translate }}</mat-label>
                  <mat-select formControlName="side">
                    @for (side of sides; track side) {
                      <mat-option [value]="side">{{ sideLabel(side) }}</mat-option>
                    }
                  </mat-select>
                  <mat-error>{{ 'assessments.form.sideError' | translate }}</mat-error>
                </mat-form-field>
                <mat-form-field appearance="outline" class="grade">
                  <mat-label>{{ 'assessments.form.muscle.grade' | translate }}</mat-label>
                  <mat-select formControlName="grade">
                    @for (grade of danielsGrades; track grade) {
                      <mat-option [value]="grade">{{ gradeLabel(grade) }}</mat-option>
                    }
                  </mat-select>
                  <mat-error>{{ 'assessments.form.muscle.gradeError' | translate }}</mat-error>
                </mat-form-field>
                <button
                  mat-button
                  type="button"
                  (click)="form.controls.muscleStrength.removeAt(i)"
                  [attr.aria-label]="
                    'assessments.form.muscle.removeLabel' | translate: { number: i + 1 }
                  "
                >
                  {{ 'assessments.form.muscle.remove' | translate }}
                </button>
              </div>
            } @empty {
              <p>{{ 'assessments.form.muscle.empty' | translate }}</p>
            }
          </div>
          @if (form.controls.muscleStrength.length < limits.maxItems) {
            <button mat-stroked-button type="button" (click)="addMuscleStrength()">
              {{ 'assessments.form.muscle.add' | translate }}
            </button>
          }
        </section>

        <section aria-labelledby="symptoms-title">
          <h2 id="symptoms-title">{{ 'assessments.form.symptoms.title' | translate }}</h2>
          <div class="row">
            <ng-container
              *ngTemplateOutlet="
                scale;
                context: {
                  $implicit: form.controls.pain,
                  label: 'assessments.form.symptoms.pain',
                  hint: 'assessments.form.symptoms.painHint',
                }
              "
            />
            <ng-container
              *ngTemplateOutlet="
                scale;
                context: {
                  $implicit: form.controls.dailyLifeImpact,
                  label: 'assessments.form.symptoms.dailyLife',
                  hint: 'assessments.form.symptoms.dailyLifeHint',
                }
              "
            />
          </div>
        </section>

        <section aria-labelledby="specific-title" formGroupName="specificScale">
          <h2 id="specific-title">{{ 'assessments.form.specific.title' | translate }}</h2>
          <p class="muted">{{ 'assessments.form.specific.hint' | translate }}</p>
          <div class="row">
            <mat-form-field appearance="outline" class="grow">
              <mat-label>{{ 'assessments.form.specific.name' | translate }}</mat-label>
              <input matInput formControlName="name" [maxlength]="maxName" />
              <mat-error>{{ 'assessments.form.textError' | translate }}</mat-error>
            </mat-form-field>
            <mat-form-field appearance="outline" class="number">
              <mat-label>{{ 'assessments.form.specific.score' | translate }}</mat-label>
              <input
                matInput
                type="number"
                formControlName="score"
                min="0"
                [max]="limits.specificScoreMax"
                step="1"
              />
              <mat-error>{{ 'assessments.form.specific.scoreError' | translate }}</mat-error>
            </mat-form-field>
            <mat-form-field appearance="outline" class="number wide">
              <mat-label>{{ 'assessments.form.specific.max' | translate }}</mat-label>
              <input
                matInput
                type="number"
                formControlName="max"
                min="1"
                [max]="limits.specificScoreMax"
                step="1"
              />
              <mat-error>{{ 'assessments.form.specific.maxError' | translate }}</mat-error>
            </mat-form-field>
          </div>
          <mat-checkbox formControlName="higherIsBetter">{{
            'assessments.form.specific.higherIsBetter' | translate
          }}</mat-checkbox>
        </section>

        <section aria-labelledby="adherence-title">
          <h2 id="adherence-title">{{ 'assessments.form.adherence.title' | translate }}</h2>
          <div class="row" formGroupName="adherence">
            <mat-form-field appearance="outline" class="scale">
              <mat-label>{{ 'assessments.form.adherence.exercisesPerWeek' | translate }}</mat-label>
              <input
                matInput
                type="number"
                formControlName="exercisesPerWeek"
                min="0"
                [max]="limits.exercisesPerWeekMax"
                step="1"
              />
              <mat-hint>{{
                'assessments.form.adherence.exercisesPerWeekHint' | translate
              }}</mat-hint>
              <mat-error>{{
                'assessments.form.adherence.exercisesPerWeekError' | translate
              }}</mat-error>
            </mat-form-field>
            <ng-container
              *ngTemplateOutlet="
                scale;
                context: {
                  $implicit: form.controls.adherence.controls.doubts,
                  label: 'assessments.form.adherence.doubts',
                  hint: 'assessments.form.adherence.doubtsHint',
                }
              "
            />
          </div>
        </section>

        <section aria-labelledby="saturation-title">
          <h2 id="saturation-title">{{ 'assessments.form.saturation.title' | translate }}</h2>
          <div class="row">
            <ng-container
              *ngTemplateOutlet="
                scale;
                context: {
                  $implicit: form.controls.saturation.controls.inPersonNeed,
                  label: 'assessments.form.saturation.inPersonNeed',
                  hint: 'assessments.form.saturation.inPersonNeedHint',
                }
              "
            />
            <ng-container
              *ngTemplateOutlet="
                scale;
                context: {
                  $implicit: form.controls.saturation.controls.externalInfo,
                  label: 'assessments.form.saturation.externalInfo',
                  hint: 'assessments.form.saturation.externalInfoHint',
                }
              "
            />
          </div>
        </section>

        @if (isFinal()) {
          <section aria-labelledby="final-title" data-testid="assessment-final">
            <h2 id="final-title">{{ 'assessments.form.final.title' | translate }}</h2>
            <div class="row">
              <ng-container
                *ngTemplateOutlet="
                  scale;
                  context: {
                    $implicit: form.controls.satisfaction,
                    label: 'assessments.form.final.satisfaction',
                    hint: 'assessments.form.final.satisfactionHint',
                  }
                "
              />
              <ng-container
                *ngTemplateOutlet="
                  scale;
                  context: {
                    $implicit: form.controls.perceivedImprovement,
                    label: 'assessments.form.final.improvement',
                    hint: 'assessments.form.final.improvementHint',
                  }
                "
              />
            </div>
          </section>
        }

        <section aria-labelledby="notes-title">
          <h2 id="notes-title">{{ 'assessments.form.notes.title' | translate }}</h2>
          <mat-form-field appearance="outline" class="full">
            <mat-label>{{ 'assessments.form.notes.label' | translate }}</mat-label>
            <textarea matInput rows="4" formControlName="notes" [maxlength]="notesMax"></textarea>
            <mat-hint>{{ 'assessments.form.notes.hint' | translate }}</mat-hint>
          </mat-form-field>
        </section>

        @if (error(); as message) {
          <p class="er-error" role="alert">{{ message }}</p>
        }
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="busy()" data-testid="assessment-save">
            {{ 'assessments.form.save' | translate }}
          </button>
          <a mat-button [routerLink]="['/pacients', id()]">{{
            'common.actions.cancel' | translate
          }}</a>
          @if (canDelete() && !confirmingDelete()) {
            <button
              mat-button
              type="button"
              class="danger"
              (click)="confirmingDelete.set(true)"
              [disabled]="busy()"
            >
              {{ 'assessments.form.delete' | translate }}
            </button>
          }
        </div>
        @if (confirmingDelete()) {
          <div class="confirm" role="group" aria-labelledby="delete-confirm">
            <p id="delete-confirm">{{ 'assessments.form.deleteConfirm' | translate }}</p>
            <button mat-flat-button type="button" (click)="remove()" [disabled]="busy()">
              {{ 'assessments.form.deleteYes' | translate }}
            </button>
            <button mat-button type="button" (click)="confirmingDelete.set(false)">
              {{ 'common.actions.cancel' | translate }}
            </button>
          </div>
        }
      </form>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 0 0 0.5rem;
    }
    form {
      display: grid;
      gap: 1.5rem;
      max-width: 60rem;
    }
    section {
      display: grid;
      gap: 0.5rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .row,
    .item {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 0 1rem;
    }
    .items {
      display: grid;
      gap: 0.25rem;
    }
    .item button {
      margin-top: 0.5rem;
    }
    .grow,
    .full {
      flex: 1;
      min-width: 14rem;
    }
    .full {
      width: 100%;
    }
    .side {
      width: 10rem;
    }
    .number {
      width: 8rem;
    }
    .number.wide {
      width: 14rem;
    }
    .grade {
      width: 20rem;
    }
    .scale {
      width: 20rem;
    }
    .muted {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .actions,
    .confirm {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .confirm p {
      margin: 0;
      flex-basis: 100%;
    }
    .danger {
      color: var(--mat-sys-error);
    }
  `,
})
export class AssessmentFormPage {
  /** Id del pacient (paràmetre de la ruta). */
  readonly id = input.required<string>();
  /** Id de la valoració, o `nova`. */
  readonly assessmentId = input.required<string>();

  private readonly api = inject(BoAssessmentsApi);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly kinds = ASSESSMENT_KINDS;
  protected readonly sides = BODY_SIDES;
  protected readonly limits = L;
  protected readonly maxName = L.maxName;
  protected readonly notesMax = L.notesMax;
  protected readonly scaleValues = range(L.scaleMin, L.scaleMax);
  protected readonly danielsGrades = range(L.danielsMin, L.danielsMax);

  readonly form = createAssessmentForm(todayLocal());
  protected readonly isNew = computed(() => this.assessmentId() === NEW_ASSESSMENT);
  private readonly kind = toSignal(this.form.controls.kind.valueChanges, {
    initialValue: this.form.controls.kind.value,
  });
  /** La satisfacció i la millora percebuda només es demanen a la valoració final. */
  protected readonly isFinal = computed(() => this.kind() === 'FINAL');

  protected readonly patient = httpResource<BoPatientDetail>(
    () => `${this.baseUrl}/bo/patients/${encodeURIComponent(this.id())}`,
  );
  private readonly plans = inject(BoPlansApi).patientPlans(this.id);
  /** Per editar-ne una: la llista del pacient (l'API no té lectura d'una sola valoració). */
  protected readonly existing = this.api.list(
    computed(() => (this.isNew() ? undefined : this.id())),
  );
  protected readonly current = computed(
    () => this.existing.value()?.find((a) => a.id === this.assessmentId()) ?? null,
  );

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmingDelete = signal(false);

  protected readonly title = computed(() => {
    const name = this.patient.value()?.fullName;
    const key = this.isNew() ? 'titleNew' : 'titleEdit';
    return name
      ? this.i18n.t(`assessments.form.${key}For`, { name })
      : this.i18n.t(`assessments.form.${key}`);
  });
  protected readonly loadError = computed(() => errorMessage(this.existing.error()));
  protected readonly authorLine = computed(() => {
    const a = this.current();
    if (!a) return '';
    return this.i18n.t('assessments.form.author', {
      name: a.physio?.fullName ?? '—',
      date: shortDate(a.updatedAt, this.i18n.lang()),
    });
  });
  protected readonly planOptions = computed(() => {
    const locale = this.i18n.lang();
    return (this.plans.value() ?? []).map((plan: PlanView) => ({
      id: plan.id,
      label: `${plan.phases.map((p) => p.treatment.name).join(' → ')} · ${shortDate(
        plan.startDate,
        locale,
      )}–${shortDate(plan.endDate, locale)}`,
    }));
  });
  /** Només l'autor o l'administració poden esborrar-la (com a l'API). */
  protected readonly canDelete = computed(() => {
    const a = this.current();
    return !!a && (this.auth.hasRole('ADMIN') || a.physio?.id === this.auth.user()?.id);
  });

  constructor() {
    // En arribar la valoració que s'edita, s'omple el formulari (una sola vegada).
    let patched: string | null = null;
    effect(() => {
      const a = this.current();
      if (a && patched !== a.id) {
        patched = a.id;
        untracked(() => patchAssessmentForm(this.form, a));
      }
    });
  }

  protected kindLabel(kind: AssessmentKind): string {
    return assessmentKindLabel(kind);
  }

  protected sideLabel(side: BodySide): string {
    return bodySideLabel(side);
  }

  protected gradeLabel(grade: number): string {
    return danielsLabel(grade);
  }

  addRangeOfMotion(): void {
    this.form.controls.rangeOfMotion.push(rangeOfMotionRow());
  }

  addMuscleStrength(): void {
    this.form.controls.muscleStrength.push(muscleStrengthRow());
  }

  async save(): Promise<void> {
    clearFieldErrors(this.form);
    const result = assessmentInput(this.form.getRawValue());
    if (!result.ok) {
      this.showErrors(result.errors);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      if (this.isNew()) await this.api.create(this.id(), result.input);
      else await this.api.update(this.id(), this.assessmentId(), result.input);
      this.snackBar.open(this.i18n.t('assessments.form.saved'), undefined, { duration: 3000 });
      await this.router.navigate(['/pacients', this.id()]);
    } catch (error) {
      const fields = apiFieldErrors(error);
      if (fields.length > 0) applyFieldErrors(this.form, fields);
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.remove(this.id(), this.assessmentId());
      this.snackBar.open(this.i18n.t('assessments.form.deleted'), undefined, { duration: 3000 });
      await this.router.navigate(['/pacients', this.id()]);
    } catch (error) {
      this.error.set(errorMessage(error));
      this.confirmingDelete.set(false);
    } finally {
      this.busy.set(false);
    }
  }

  /** Marca els camps, ho anuncia i porta el focus al primer camp amb error. */
  private showErrors(paths: readonly string[]): void {
    applyFieldErrors(this.form, paths);
    this.error.set(this.i18n.plural('assessments.form.invalid', paths.length));
    afterNextRender(
      () => {
        this.host.nativeElement
          .querySelector<HTMLElement>(
            'input.ng-invalid, textarea.ng-invalid, mat-select.ng-invalid',
          )
          ?.focus();
      },
      { injector: this.injector },
    );
  }
}
