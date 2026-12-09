import {
  type AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import type { BoPlanDetail, ExerciseLoad, PlanPhaseView } from '@e-rehab/shared';
import { type DateValue, hourMinute, validTime } from '../core/date-fields';
import type { PlanPhaseUpdate } from './bo-plans.api';

/** Camps de càrrega que es poden ajustar per a un pacient (`ExerciseLoadDto` de l'API). */
export const LOAD_FIELDS = ['sets', 'reps', 'durationSec', 'restSec', 'perWeek'] as const;
export type LoadField = (typeof LOAD_FIELDS)[number];

/** Límits de cada camp (els mateixos que valida l'API). */
export const LOAD_LIMITS: Readonly<Record<LoadField, { min: number; max: number }>> = {
  sets: { min: 1, max: 20 },
  reps: { min: 1, max: 200 },
  durationSec: { min: 1, max: 3600 },
  restSec: { min: 0, max: 600 },
  perWeek: { min: 1, max: 7 },
};

/** Límits del cronograma d'una fase (`UpdatePlanPhaseDto`). */
export const PHASE_LIMITS = { durationMax: 365, sessionsMax: 500 } as const;

/** Nombre enter (o buit). */
export function integer(control: AbstractControl): ValidationErrors | null {
  const value = control.value as unknown;
  return value === null || value === '' || Number.isInteger(value) ? null : { integer: true };
}

const optionalCount = (value: number | null) =>
  new FormControl<number | null>(value, [
    integer,
    Validators.min(1),
    Validators.max(PHASE_LIMITS.sessionsMax),
  ]);

export type LoadRowForm = FormGroup<
  { exerciseId: FormControl<string> } & Record<LoadField, FormControl<number | null>>
>;

export type PhaseEditForm = FormGroup<{
  durationDays: FormControl<number | null>;
  weekdays: FormControl<number[]>;
  suggestedTime: FormControl<DateValue | null>;
  maxSessions: FormControl<number | null>;
  advanceAfterSessions: FormControl<number | null>;
  /** Si s'envien els ajustos de càrrega (substitueixen els anteriors de la fase). */
  adjustLoads: FormControl<boolean>;
  loads: FormArray<LoadRowForm>;
}>;

export type PhaseEditValue = ReturnType<PhaseEditForm['getRawValue']>;

/** Fila de càrrega d'un exercici: els camps buits fan servir el valor del catàleg. */
export function loadRowForm(exerciseId: string, load: ExerciseLoad = {}): LoadRowForm {
  const field = (name: LoadField) =>
    new FormControl<number | null>(load[name] ?? null, [
      integer,
      Validators.min(LOAD_LIMITS[name].min),
      Validators.max(LOAD_LIMITS[name].max),
    ]);
  return new FormGroup({
    exerciseId: new FormControl(exerciseId, { nonNullable: true }),
    sets: field('sets'),
    reps: field('reps'),
    durationSec: field('durationSec'),
    restSec: field('restSec'),
    perWeek: field('perWeek'),
  });
}

/** Formulari d'una fase amb els valors actuals. */
export function phaseEditForm(phase: PlanPhaseView): PhaseEditForm {
  return new FormGroup({
    durationDays: new FormControl<number | null>(phase.durationDays, [
      Validators.required,
      integer,
      Validators.min(1),
      Validators.max(PHASE_LIMITS.durationMax),
    ]),
    weekdays: new FormControl<number[]>([...phase.weekdays], {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(1)],
    }),
    suggestedTime: new FormControl<DateValue | null>(phase.suggestedTime, {
      nonNullable: true,
      validators: [Validators.required, validTime],
    }),
    maxSessions: optionalCount(phase.maxSessions),
    advanceAfterSessions: optionalCount(phase.advanceAfterSessions),
    adjustLoads: new FormControl(false, { nonNullable: true }),
    loads: new FormArray<LoadRowForm>([]),
  });
}

/** Càrrega ajustada actual de cada exercici d'una fase (`BoPlanDetail.overrides`). */
export function phaseOverrides(
  overrides: BoPlanDetail['overrides'],
  phaseId: string,
): Map<string, ExerciseLoad> {
  const byExercise = new Map<string, ExerciseLoad>();
  for (const override of overrides) {
    if (override.phaseId !== phaseId) continue;
    const load: ExerciseLoad = {};
    for (const field of LOAD_FIELDS) {
      const value = override.load[field];
      if (typeof value === 'number') load[field] = value;
    }
    byExercise.set(override.exerciseId, load);
  }
  return byExercise;
}

/** Torna a posar el cronograma de la fase tal com l'ha desat l'API (la càrrega es manté). */
export function resetPhaseForm(form: PhaseEditForm, phase: PlanPhaseView): void {
  form.patchValue({
    durationDays: phase.durationDays,
    weekdays: [...phase.weekdays],
    suggestedTime: phase.suggestedTime,
    maxSessions: phase.maxSessions,
    advanceAfterSessions: phase.advanceAfterSessions,
  });
  form.markAsPristine();
  form.markAsUntouched();
}

/**
 * Càrrega ajustada d'un exercici: només els camps omplerts que són diferents del catàleg (l'API
 * combina l'ajust amb la càrrega del catàleg camp a camp).
 */
export function loadOverride(
  defaults: ExerciseLoad,
  edited: Partial<Record<LoadField, number | null>>,
): Record<string, number> {
  const load: Record<string, number> = {};
  for (const field of LOAD_FIELDS) {
    const value = edited[field];
    if (value === null || value === undefined || Number.isNaN(Number(value))) continue;
    if (Number(value) !== defaults[field]) load[field] = Number(value);
  }
  return load;
}

/** Ajust desat d'un exercici que no surt a la llista publicada del tractament de la fase. */
export interface KeptOverride {
  exerciseId: string;
  load: ExerciseLoad;
}

/**
 * Ajustos de la fase d'exercicis que ja no són a la llista publicada (s'han despublicat o tret del
 * tractament). No es poden editar, però s'han de tornar a enviar en desar: l'API substitueix tots els
 * ajustos de la fase i, si no, es perdrien.
 */
export function keptOverrides(
  current: ReadonlyMap<string, ExerciseLoad>,
  shownIds: Iterable<string>,
): KeptOverride[] {
  const shown = new Set(shownIds);
  return [...current]
    .filter(([exerciseId, load]) => !shown.has(exerciseId) && Object.keys(load).length > 0)
    .map(([exerciseId, load]) => ({ exerciseId, load: { ...load } }));
}

/** Càrrega en el format de l'API (només els camps amb valor). */
function loadRecord(load: ExerciseLoad): Record<string, number> {
  const record: Record<string, number> = {};
  for (const field of LOAD_FIELDS) {
    const value = load[field];
    if (typeof value === 'number') record[field] = value;
  }
  return record;
}

/**
 * Cos de `PATCH /bo/plans/:id/phases/:phaseId`. Els ajustos de càrrega només s'hi afegeixen si s'han
 * activat i es coneixen els exercicis (`defaults`): l'API substitueix tots els de la fase, per això
 * s'hi tornen a posar tal qual els dels exercicis que no es poden editar (`kept`).
 */
export function phaseUpdate(
  value: PhaseEditValue,
  defaults: ReadonlyMap<string, ExerciseLoad> | null,
  kept: readonly KeptOverride[] = [],
): PlanPhaseUpdate {
  const update: PlanPhaseUpdate = {
    durationDays: Number(value.durationDays),
    weekdays: [...value.weekdays].sort((a, b) => a - b),
    suggestedTime: hourMinute(value.suggestedTime),
    maxSessions: value.maxSessions === null ? null : Number(value.maxSessions),
    advanceAfterSessions:
      value.advanceAfterSessions === null ? null : Number(value.advanceAfterSessions),
  };
  if (value.adjustLoads && defaults) {
    const edited = value.loads.map((row) => ({
      exerciseId: row.exerciseId,
      load: loadOverride(defaults.get(row.exerciseId) ?? {}, row),
    }));
    const preserved = kept
      .filter((override) => !defaults.has(override.exerciseId))
      .map((override) => ({ exerciseId: override.exerciseId, load: loadRecord(override.load) }));
    update.overrides = [...edited, ...preserved].filter(
      (override) => Object.keys(override.load).length > 0,
    );
  }
  return update;
}
