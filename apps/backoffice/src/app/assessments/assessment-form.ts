import { FormArray, FormControl, FormGroup, type AbstractControl } from '@angular/forms';
import {
  type AssessmentData,
  type AssessmentInput,
  type AssessmentKind,
  type AssessmentView,
  type BodySide,
  type MuscleStrengthItem,
  type RangeOfMotionItem,
  validateAssessment,
} from '@e-rehab/shared';
import { apiErrorOf } from '../core/api-error';
import { type DateValue, isoDate } from '../core/date-fields';

/*
 * Formulari de la valoració clínica (ADR-061). Els controls tenen els mateixos noms que
 * `AssessmentData` (més `kind`, `assessedOn`, `planId` i `notes`): així els camins d'error de
 * `validateAssessment` i de l'API (`details.fields`, p. ex. `muscleStrength.0.grade`) apunten
 * directament al control amb `form.get(camí)`.
 */

export type RangeOfMotionRow = FormGroup<{
  joint: FormControl<string>;
  movement: FormControl<string>;
  side: FormControl<BodySide | null>;
  degrees: FormControl<number | null>;
}>;

export type MuscleStrengthRow = FormGroup<{
  muscle: FormControl<string>;
  side: FormControl<BodySide | null>;
  grade: FormControl<number | null>;
}>;

export type AssessmentForm = FormGroup<{
  kind: FormControl<AssessmentKind>;
  assessedOn: FormControl<DateValue | null>;
  planId: FormControl<string | null>;
  rangeOfMotion: FormArray<RangeOfMotionRow>;
  muscleStrength: FormArray<MuscleStrengthRow>;
  pain: FormControl<number | null>;
  dailyLifeImpact: FormControl<number | null>;
  specificScale: FormGroup<{
    name: FormControl<string>;
    score: FormControl<number | null>;
    max: FormControl<number | null>;
    higherIsBetter: FormControl<boolean>;
  }>;
  adherence: FormGroup<{
    exercisesPerWeek: FormControl<number | null>;
    doubts: FormControl<number | null>;
  }>;
  saturation: FormGroup<{
    inPersonNeed: FormControl<number | null>;
    externalInfo: FormControl<number | null>;
  }>;
  satisfaction: FormControl<number | null>;
  perceivedImprovement: FormControl<number | null>;
  notes: FormControl<string>;
}>;

export type AssessmentFormValue = ReturnType<AssessmentForm['getRawValue']>;

const nullableNumber = () => new FormControl<number | null>(null);

export function rangeOfMotionRow(item?: Partial<RangeOfMotionItem>): RangeOfMotionRow {
  return new FormGroup({
    joint: new FormControl(item?.joint ?? '', { nonNullable: true }),
    movement: new FormControl(item?.movement ?? '', { nonNullable: true }),
    side: new FormControl<BodySide | null>(item?.side ?? null),
    degrees: new FormControl<number | null>(item?.degrees ?? null),
  });
}

export function muscleStrengthRow(item?: Partial<MuscleStrengthItem>): MuscleStrengthRow {
  return new FormGroup({
    muscle: new FormControl(item?.muscle ?? '', { nonNullable: true }),
    side: new FormControl<BodySide | null>(item?.side ?? null),
    grade: new FormControl<number | null>(item?.grade ?? null),
  });
}

/** Formulari buit (valoració inicial d'avui, sense cap escala valorada). */
export function createAssessmentForm(today: string): AssessmentForm {
  return new FormGroup({
    kind: new FormControl<AssessmentKind>('INITIAL', { nonNullable: true }),
    assessedOn: new FormControl<DateValue | null>(today, { nonNullable: true }),
    planId: new FormControl<string | null>(null),
    rangeOfMotion: new FormArray<RangeOfMotionRow>([]),
    muscleStrength: new FormArray<MuscleStrengthRow>([]),
    pain: nullableNumber(),
    dailyLifeImpact: nullableNumber(),
    specificScale: new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      score: nullableNumber(),
      max: nullableNumber(),
      higherIsBetter: new FormControl(true, { nonNullable: true }),
    }),
    adherence: new FormGroup({ exercisesPerWeek: nullableNumber(), doubts: nullableNumber() }),
    saturation: new FormGroup({ inPersonNeed: nullableNumber(), externalInfo: nullableNumber() }),
    satisfaction: nullableNumber(),
    perceivedImprovement: nullableNumber(),
    notes: new FormControl('', { nonNullable: true }),
  });
}

/** Omple el formulari amb una valoració desada (per editar-la). */
export function patchAssessmentForm(form: AssessmentForm, view: AssessmentView): void {
  const { data } = view;
  form.controls.rangeOfMotion.clear();
  for (const item of data.rangeOfMotion) form.controls.rangeOfMotion.push(rangeOfMotionRow(item));
  form.controls.muscleStrength.clear();
  for (const item of data.muscleStrength)
    form.controls.muscleStrength.push(muscleStrengthRow(item));
  form.patchValue({
    kind: view.kind,
    assessedOn: view.assessedOn,
    planId: view.planId,
    pain: data.pain,
    dailyLifeImpact: data.dailyLifeImpact,
    specificScale: data.specificScale
      ? {
          name: data.specificScale.name,
          score: data.specificScale.score,
          max: data.specificScale.max,
          higherIsBetter: data.specificScale.higherIsBetter,
        }
      : { name: '', score: null, max: null, higherIsBetter: true },
    adherence: { ...data.adherence },
    saturation: { ...data.saturation },
    satisfaction: data.satisfaction,
    perceivedImprovement: data.perceivedImprovement,
    notes: view.notes ?? '',
  });
  form.markAsPristine();
}

/**
 * Contingut de la valoració tal com és al formulari (sense validar): l'escala específica en blanc és
 * «sense valorar» (null) i la satisfacció i la millora percebuda només compten a la final.
 */
export function assessmentDraft(value: AssessmentFormValue): AssessmentData {
  const scale = value.specificScale;
  const scaleBlank = scale.name.trim() === '' && scale.score === null && scale.max === null;
  const isFinal = value.kind === 'FINAL';
  // Els nuls dels camps obligatoris (graus, grau, costat) es queden: la validació els marca.
  return {
    rangeOfMotion: value.rangeOfMotion.map((row) => ({
      joint: row.joint,
      movement: row.movement,
      side: row.side as BodySide,
      degrees: row.degrees as number,
    })),
    muscleStrength: value.muscleStrength.map((row) => ({
      muscle: row.muscle,
      side: row.side as BodySide,
      grade: row.grade as number,
    })),
    pain: value.pain,
    dailyLifeImpact: value.dailyLifeImpact,
    specificScale: scaleBlank
      ? null
      : {
          name: scale.name,
          score: scale.score as number,
          max: scale.max,
          higherIsBetter: scale.higherIsBetter,
        },
    adherence: { ...value.adherence },
    saturation: { ...value.saturation },
    satisfaction: isFinal ? value.satisfaction : null,
    perceivedImprovement: isFinal ? value.perceivedImprovement : null,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type AssessmentInputResult =
  { ok: true; input: AssessmentInput } | { ok: false; errors: string[] };

/** Valida el formulari amb l'esquema compartit (`validateAssessment`) i en fa el cos de la petició. */
export function assessmentInput(value: AssessmentFormValue): AssessmentInputResult {
  const errors: string[] = [];
  const assessedOn = isoDate(value.assessedOn);
  if (!DATE.test(assessedOn) || Number.isNaN(Date.parse(assessedOn))) {
    errors.push('assessedOn');
  }
  const result = validateAssessment(value.kind, assessmentDraft(value));
  if (!result.ok) errors.push(...result.errors);
  if (!result.ok || errors.length > 0) return { ok: false, errors };
  const notes = value.notes.trim();
  return {
    ok: true,
    input: {
      kind: value.kind,
      assessedOn,
      planId: value.planId || null,
      data: result.data,
      notes: notes || null,
    },
  };
}

/** Treu els errors marcats abans (el formulari no té validadors propis: la validació és la compartida). */
export function clearFieldErrors(control: AbstractControl): void {
  if (control instanceof FormGroup || control instanceof FormArray) {
    for (const child of Object.values(control.controls) as AbstractControl[]) {
      clearFieldErrors(child);
    }
  }
  control.updateValueAndValidity({ onlySelf: true, emitEvent: false });
}

/** Control d'un camí d'error (`pain`, `rangeOfMotion.0.joint`…); null si no n'hi ha cap. */
export function controlForPath(form: AssessmentForm, path: string): AbstractControl | null {
  return form.get(path);
}

/**
 * Marca els controls dels camins amb error (`{ invalid: true }`, que s'esborra en canviar el valor).
 * Retorna els camins que no corresponen a cap control (p. ex., `data` o una llista sencera).
 */
export function applyFieldErrors(form: AssessmentForm, paths: readonly string[]): string[] {
  const unmatched: string[] = [];
  for (const path of paths) {
    const control = controlForPath(form, path);
    if (!control) {
      unmatched.push(path);
      continue;
    }
    control.setErrors({ ...control.errors, invalid: true });
    control.markAsTouched();
  }
  return unmatched;
}

/** Camins amb error d'una resposta 400 de l'API (`details.fields`), o cap. */
export function apiFieldErrors(error: unknown): string[] {
  const fields = apiErrorOf(error)?.details?.['fields'];
  return Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string') : [];
}
