import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  type WritableSignal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatTimepicker,
  MatTimepickerInput,
  MatTimepickerToggle,
} from '@angular/material/timepicker';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import type {
  BoCatalogExercise,
  BoPlanDetail,
  ExerciseLoad,
  I18nText,
  PlanPhaseView,
  PlanView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoPlansApi } from './bo-plans.api';
import {
  LOAD_FIELDS,
  LOAD_LIMITS,
  type LoadField,
  loadRowForm,
  PHASE_LIMITS,
  type KeptOverride,
  keptOverrides,
  type PhaseEditForm,
  phaseEditForm,
  phaseOverrides,
  phaseUpdate,
  resetPhaseForm,
} from './plan-edit';
import { planStatusLabel, shortDate, WEEKDAY_OPTIONS } from './plan-labels';

/** Ajust d'un exercici no publicat, amb el títol si encara és al tractament. */
interface UnpublishedRow extends KeptOverride {
  title: I18nText | null;
}

/** Estat de l'editor d'una fase. */
interface PhaseEditor {
  readonly id: string;
  readonly number: number;
  readonly form: PhaseEditForm;
  /** Càrrega ajustada que ja té la fase, per exercici (es precarrega al formulari). */
  readonly current: ReadonlyMap<string, ExerciseLoad>;
  readonly adjust: WritableSignal<boolean>;
  readonly exercises: WritableSignal<BoCatalogExercise[] | null>;
  /** Ajustos desats d'exercicis que ja no són publicats: es veuen i es conserven, però no s'editen. */
  readonly unpublished: WritableSignal<UnpublishedRow[]>;
  readonly exercisesState: WritableSignal<'idle' | 'loading' | 'ready' | 'error'>;
  readonly busy: WritableSignal<boolean>;
  readonly error: WritableSignal<string | null>;
}

const EDITABLE: readonly PlanView['status'][] = ['ACTIVE', 'PAUSED'];

/**
 * Editor del pla (RF-BO-2): objectiu i estat, i per a cada fase pendent o en curs, el cronograma
 * (durada, dies, hora, màxim de sessions i pas de fase automàtic) i la càrrega per exercici. Cada
 * canvi passa per `PlansService.reschedule` a l'API: només es regeneren les sessions futures pendents.
 */
@Component({
  selector: 'er-plan-edit-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatTimepicker,
    MatTimepickerInput,
    MatTimepickerToggle,
    MatProgressSpinnerModule,
    MatSelectModule,
    TranslatePipe,
  ],
  template: `
    <a mat-button [routerLink]="['/plans', id()]">{{ 'plans.edit.back' | translate }}</a>
    <h1>{{ title() }}</h1>

    @if (plan.isLoading() && !view()) {
      <mat-spinner diameter="32" [attr.aria-label]="'plans.edit.loading' | translate" />
    } @else if (plan.error()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else if (view(); as p) {
      @if (!editable()) {
        <p role="status">{{ 'plans.edit.closed' | translate }}</p>
      } @else {
        <p class="note">{{ 'plans.edit.reschedule' | translate }}</p>

        <mat-card appearance="outlined">
          <mat-card-content>
            <form [formGroup]="planForm" (ngSubmit)="savePlan()" novalidate>
              <h2>{{ 'plans.edit.plan.title' | translate }}</h2>
              <div class="row">
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'plans.edit.plan.goal' | translate }}</mat-label>
                  <input matInput formControlName="goal" maxlength="500" />
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'plans.edit.plan.status' | translate }}</mat-label>
                  <mat-select formControlName="status">
                    @for (status of statuses; track status) {
                      <mat-option [value]="status">{{ statusLabel(status) }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              </div>
              @if (planError(); as message) {
                <p class="er-error" role="alert">{{ message }}</p>
              }
              <button mat-flat-button type="submit" [disabled]="planBusy()">
                {{ 'plans.edit.plan.save' | translate }}
              </button>
            </form>
          </mat-card-content>
        </mat-card>

        @for (editor of editors(); track editor.id) {
          @let phase = phaseOf(p, editor.id);
          <mat-card appearance="outlined">
            <mat-card-content>
              <h2 [id]="'phase-title-' + editor.number">
                {{
                  'plans.edit.phase.title'
                    | translate: { number: editor.number, treatment: phase.treatment.name }
                }}
                @if (phase.current) {
                  <span class="badge">{{ 'plans.edit.phase.current' | translate }}</span>
                }
              </h2>
              @if (phase.completedAt) {
                <p>
                  {{ 'plans.edit.phase.completed' | translate: { date: date(phase.completedAt) } }}
                </p>
              } @else {
                <p class="muted">
                  {{ 'plans.edit.phase.startsOn' | translate: { date: date(phase.startDate) } }}
                </p>
                <form
                  [formGroup]="editor.form"
                  (ngSubmit)="savePhase(editor)"
                  novalidate
                  [attr.aria-labelledby]="'phase-title-' + editor.number"
                >
                  <div class="row">
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'plans.edit.phase.duration' | translate }}</mat-label>
                      <input
                        matInput
                        type="number"
                        min="1"
                        [max]="limits.durationMax"
                        step="1"
                        formControlName="durationDays"
                      />
                      <mat-error>{{ 'plans.edit.phase.durationError' | translate }}</mat-error>
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'plans.edit.phase.suggestedTime' | translate }}</mat-label>
                      <input
                        matInput
                        [matTimepicker]="timePicker"
                        formControlName="suggestedTime"
                      />
                      <mat-timepicker-toggle
                        matIconSuffix
                        [for]="timePicker"
                        [aria-label]="'common.timepicker.open' | translate"
                      />
                      <mat-timepicker #timePicker interval="15m" />
                      <mat-error>{{ 'plans.edit.phase.timeError' | translate }}</mat-error>
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'plans.edit.phase.maxSessions' | translate }}</mat-label>
                      <input
                        matInput
                        type="number"
                        min="1"
                        [max]="limits.sessionsMax"
                        step="1"
                        formControlName="maxSessions"
                        [placeholder]="'plans.edit.phase.optional' | translate"
                      />
                      <mat-error>{{ 'plans.edit.phase.countError' | translate }}</mat-error>
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'plans.edit.phase.advanceAfter' | translate }}</mat-label>
                      <input
                        matInput
                        type="number"
                        min="1"
                        [max]="limits.sessionsMax"
                        step="1"
                        formControlName="advanceAfterSessions"
                        [placeholder]="'plans.edit.phase.optional' | translate"
                      />
                      <mat-error>{{ 'plans.edit.phase.countError' | translate }}</mat-error>
                    </mat-form-field>
                  </div>
                  <p class="label" [id]="'phase-weekdays-' + editor.number">
                    {{ 'plans.edit.phase.weekdays' | translate }}
                  </p>
                  <mat-button-toggle-group
                    multiple
                    formControlName="weekdays"
                    [attr.aria-labelledby]="'phase-weekdays-' + editor.number"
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
                  @if (editor.form.controls.weekdays.invalid) {
                    <p class="er-error">{{ 'plans.edit.phase.weekdaysError' | translate }}</p>
                  }

                  <h3>{{ 'plans.edit.load.title' | translate }}</h3>
                  <mat-checkbox formControlName="adjustLoads" (change)="toggleLoads(editor)">{{
                    'plans.edit.load.adjust' | translate
                  }}</mat-checkbox>
                  @if (!editor.adjust()) {
                    <p class="muted">{{ 'plans.edit.load.keep' | translate }}</p>
                  } @else {
                    <p class="muted">{{ 'plans.edit.load.hint' | translate }}</p>
                    @switch (editor.exercisesState()) {
                      @case ('loading') {
                        <mat-spinner
                          diameter="24"
                          [attr.aria-label]="'plans.edit.load.loading' | translate"
                        />
                      }
                      @case ('error') {
                        <p class="er-error" role="alert">
                          {{ 'plans.edit.load.error' | translate }}
                        </p>
                      }
                      @case ('ready') {
                        <div formArrayName="loads" class="exercises">
                          @for (
                            row of editor.form.controls.loads.controls;
                            track row;
                            let j = $index
                          ) {
                            @let exercise = editor.exercises()![j]!;
                            <fieldset [formGroupName]="j">
                              <legend>{{ exerciseTitle(exercise) }}</legend>
                              <div class="row">
                                @for (field of loadFields; track field) {
                                  <mat-form-field appearance="outline" class="load">
                                    <mat-label>{{
                                      'plans.edit.load.' + field | translate
                                    }}</mat-label>
                                    <input
                                      matInput
                                      type="number"
                                      step="1"
                                      [min]="loadLimits[field].min"
                                      [max]="loadLimits[field].max"
                                      [formControlName]="field"
                                    />
                                    <mat-hint>{{
                                      'plans.edit.load.catalog'
                                        | translate
                                          : { value: catalogValue(exercise.defaultLoad, field) }
                                    }}</mat-hint>
                                    <mat-error>{{
                                      'plans.edit.load.range' | translate: loadLimits[field]
                                    }}</mat-error>
                                  </mat-form-field>
                                }
                              </div>
                            </fieldset>
                          } @empty {
                            <p>{{ 'plans.edit.load.empty' | translate }}</p>
                          }
                          @for (kept of editor.unpublished(); track kept.exerciseId) {
                            <div
                              class="readonly"
                              role="group"
                              data-testid="plan-unpublished-override"
                              [attr.aria-label]="unpublishedLabel(kept)"
                            >
                              <p class="legend">{{ unpublishedLabel(kept) }}</p>
                              <p>{{ loadText(kept.load) }}</p>
                            </div>
                          }
                          @if (editor.unpublished().length > 0) {
                            <p class="muted">{{ 'plans.edit.load.unpublishedHint' | translate }}</p>
                          }
                        </div>
                      }
                    }
                  }

                  @if (editor.error(); as message) {
                    <p class="er-error" role="alert">{{ message }}</p>
                  }
                  <div class="actions">
                    <button
                      mat-flat-button
                      type="submit"
                      [disabled]="editor.busy()"
                      [attr.data-testid]="'plan-phase-save-' + editor.number"
                    >
                      {{ 'plans.edit.phase.save' | translate: { number: editor.number } }}
                    </button>
                  </div>
                </form>
              }
            </mat-card-content>
          </mat-card>
        }
      }
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.75rem;
      font: var(--mat-sys-title-medium);
    }
    h3 {
      margin: 1.25rem 0 0.5rem;
      font: var(--mat-sys-title-small);
    }
    mat-card {
      max-width: 60rem;
      margin-bottom: 1rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .grow {
      flex: 1;
      min-width: 16rem;
    }
    .badge {
      margin-left: 0.5rem;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .label {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-body-medium);
    }
    .note,
    .muted {
      max-width: 60rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .exercises {
      display: grid;
      gap: 0.75rem;
    }
    fieldset {
      margin: 0;
      padding: 0.5rem 1rem 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    legend {
      padding: 0 0.25rem;
      font: var(--mat-sys-title-small);
    }
    .readonly {
      padding: 0.5rem 1rem;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    .readonly p {
      margin: 0 0 0.25rem;
    }
    .readonly .legend {
      font: var(--mat-sys-title-small);
    }
    .load {
      width: 9rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class PlanEditPage {
  /** Id del pla (paràmetre de la ruta). */
  readonly id = input.required<string>();

  private readonly api = inject(BoPlansApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly weekdays = WEEKDAY_OPTIONS;
  protected readonly limits = PHASE_LIMITS;
  protected readonly loadFields = LOAD_FIELDS;
  protected readonly loadLimits = LOAD_LIMITS;
  protected readonly statuses = ['ACTIVE', 'PAUSED'] as const;

  protected readonly plan = this.api.plan(this.id);
  /** L'última versió del pla: la de la càrrega o la que retorna l'API en desar. */
  private readonly saved = signal<PlanView | null>(null);
  protected readonly view = computed<PlanView | null>(
    () => this.saved() ?? this.plan.value() ?? null,
  );
  protected readonly editable = computed(() => {
    const p = this.view();
    return !!p && EDITABLE.includes(p.status);
  });
  protected readonly editors = signal<PhaseEditor[]>([]);
  protected readonly loadError = computed(() => errorMessage(this.plan.error()));
  protected readonly title = computed(() => {
    const name = this.view()?.patient.fullName;
    return name ? this.i18n.t('plans.edit.titleFor', { name }) : this.i18n.t('plans.edit.title');
  });

  readonly planForm = new FormGroup({
    goal: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(500)] }),
    status: new FormControl<'ACTIVE' | 'PAUSED'>('ACTIVE', { nonNullable: true }),
  });
  protected readonly planBusy = signal(false);
  protected readonly planError = signal<string | null>(null);

  constructor() {
    // Els formularis es fan una sola vegada, quan arriba el pla.
    let built: string | null = null;
    effect(() => {
      const p = this.plan.value();
      if (p && built !== p.id) {
        built = p.id;
        untracked(() => this.build(p));
      }
    });
  }

  private build(plan: BoPlanDetail): void {
    this.saved.set(null);
    this.resetPlanForm(plan);
    const editors = plan.phases.map((phase): PhaseEditor => {
      const current = phaseOverrides(plan.overrides ?? [], phase.id);
      // Si la fase ja té ajustos, l'ajust de càrrega surt activat i amb els valors actuals.
      const adjusted = current.size > 0 && !phase.completedAt;
      const form = phaseEditForm(phase);
      form.controls.adjustLoads.setValue(adjusted);
      return {
        id: phase.id,
        number: phase.order + 1,
        form,
        current,
        adjust: signal(adjusted),
        exercises: signal<BoCatalogExercise[] | null>(null),
        unpublished: signal<UnpublishedRow[]>([]),
        exercisesState: signal<'idle' | 'loading' | 'ready' | 'error'>('idle'),
        busy: signal(false),
        error: signal<string | null>(null),
      };
    });
    this.editors.set(editors);
    for (const editor of editors) if (editor.adjust()) void this.loadExercises(editor);
  }

  private resetPlanForm(plan: PlanView): void {
    this.planForm.reset({
      goal: plan.goal ?? '',
      status: plan.status === 'PAUSED' ? 'PAUSED' : 'ACTIVE',
    });
  }

  protected phaseOf(plan: PlanView, phaseId: string): PlanPhaseView {
    return plan.phases.find((phase) => phase.id === phaseId)!;
  }

  protected date(value: string): string {
    return shortDate(value, this.i18n.lang());
  }

  protected statusLabel(status: PlanView['status']): string {
    return planStatusLabel(status);
  }

  protected exerciseTitle(exercise: BoCatalogExercise): string {
    return exercise.title[this.i18n.lang()] || exercise.title.ca;
  }

  protected catalogValue(load: ExerciseLoad, field: LoadField): string {
    return load[field] === undefined ? '—' : String(load[field]);
  }

  protected unpublishedLabel(row: UnpublishedRow): string {
    const title = row.title ? row.title[this.i18n.lang()] || row.title.ca : null;
    return title
      ? this.i18n.t('plans.edit.load.unpublishedNamed', { title })
      : this.i18n.t('plans.edit.load.unpublished');
  }

  /** «Sèries: 2 · Repeticions: 15». */
  protected loadText(load: ExerciseLoad): string {
    return LOAD_FIELDS.filter((field) => load[field] !== undefined)
      .map((field) =>
        this.i18n.t('plans.edit.load.value', {
          label: this.i18n.t(`plans.edit.load.${field}`),
          value: load[field],
        }),
      )
      .join(' · ');
  }

  /** En activar l'ajust de càrrega es carreguen (una vegada) els exercicis del tractament de la fase. */
  async toggleLoads(editor: PhaseEditor): Promise<void> {
    const on = editor.form.controls.adjustLoads.value;
    editor.adjust.set(on);
    if (on) await this.loadExercises(editor);
  }

  /**
   * Exercicis publicats del tractament, amb la càrrega ajustada actual (els buits, la del catàleg). Els
   * ajustos d'exercicis que ja no són publicats es mostren a part, sense editar-los.
   */
  private async loadExercises(editor: PhaseEditor): Promise<void> {
    if (editor.exercisesState() === 'ready' || editor.exercisesState() === 'loading') return;
    const phase = this.view()?.phases.find((p) => p.id === editor.id);
    if (!phase) return;
    editor.exercisesState.set('loading');
    try {
      const all = await this.api.treatmentExercises(phase.treatment.id);
      // El pacient només veu els exercicis publicats (PatientSessionsService).
      const exercises = all.filter((exercise) => exercise.status === 'PUBLISHED');
      editor.form.controls.loads.clear();
      for (const exercise of exercises) {
        editor.form.controls.loads.push(loadRowForm(exercise.id, editor.current.get(exercise.id)));
      }
      editor.exercises.set(exercises);
      editor.unpublished.set(
        keptOverrides(
          editor.current,
          exercises.map((exercise) => exercise.id),
        ).map((kept) => {
          const exercise = all.find((item) => item.id === kept.exerciseId);
          return { ...kept, title: exercise?.title ?? null };
        }),
      );
      editor.exercisesState.set('ready');
    } catch {
      editor.exercisesState.set('error');
    }
  }

  async savePlan(): Promise<void> {
    const p = this.view();
    if (!p || this.planForm.invalid) {
      this.planForm.markAllAsTouched();
      return;
    }
    this.planBusy.set(true);
    this.planError.set(null);
    try {
      const value = this.planForm.getRawValue();
      const updated = await this.api.update(p.id, {
        goal: value.goal.trim(),
        status: value.status,
      });
      this.saved.set(updated);
      this.resetPlanForm(updated);
      this.snackBar.open(this.i18n.t('plans.edit.plan.saved'), undefined, { duration: 3000 });
    } catch (error) {
      this.planError.set(errorMessage(error));
    } finally {
      this.planBusy.set(false);
    }
  }

  async savePhase(editor: PhaseEditor): Promise<void> {
    const p = this.view();
    if (!p) return;
    if (editor.form.invalid) {
      editor.form.markAllAsTouched();
      editor.error.set(this.i18n.t('plans.edit.invalid'));
      return;
    }
    editor.busy.set(true);
    editor.error.set(null);
    try {
      const exercises = editor.exercisesState() === 'ready' ? editor.exercises() : null;
      const defaults = exercises
        ? new Map(exercises.map((exercise) => [exercise.id, exercise.defaultLoad]))
        : null;
      const updated = await this.api.updatePhase(
        p.id,
        editor.id,
        phaseUpdate(editor.form.getRawValue(), defaults, editor.unpublished()),
      );
      this.saved.set(updated);
      const phase = updated.phases.find((item) => item.id === editor.id);
      if (phase) resetPhaseForm(editor.form, phase);
      this.snackBar.open(
        this.i18n.t('plans.edit.phase.saved', { number: editor.number }),
        undefined,
        { duration: 4000 },
      );
    } catch (error) {
      editor.error.set(errorMessage(error));
    } finally {
      editor.busy.set(false);
    }
  }
}
