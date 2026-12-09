import type { PhysioRef } from './backoffice.js';

// ---------------------------------------------------------------------------
// Valoracions clíniques (RF-BO-3, ADR-061)
// ---------------------------------------------------------------------------

export const AssessmentKind = {
  INITIAL: 'INITIAL',
  FOLLOW_UP: 'FOLLOW_UP',
  FINAL: 'FINAL',
} as const;
export type AssessmentKind = (typeof AssessmentKind)[keyof typeof AssessmentKind];
export const ASSESSMENT_KINDS: readonly AssessmentKind[] = Object.values(AssessmentKind);

export const BodySide = { LEFT: 'LEFT', RIGHT: 'RIGHT', BILATERAL: 'BILATERAL' } as const;
export type BodySide = (typeof BodySide)[keyof typeof BodySide];
export const BODY_SIDES: readonly BodySide[] = Object.values(BodySide);

/** Límits de l'esquema: els comparteixen el formulari del backoffice i la validació de l'API. */
export const ASSESSMENT_LIMITS = {
  /** Escales de l'1 al 10 (dolor, vida diària, dubtes, saturació, satisfacció, millora). */
  scaleMin: 1,
  scaleMax: 10,
  /** Escala de Daniels (0 = sense contracció, 5 = força normal). */
  danielsMin: 0,
  danielsMax: 5,
  degreesMin: 0,
  degreesMax: 360,
  maxItems: 30,
  maxName: 80,
  exercisesPerWeekMax: 50,
  specificScoreMax: 1000,
  notesMax: 4000,
} as const;

/** Balanç articular: graus d'un moviment d'una articulació. */
export interface RangeOfMotionItem {
  joint: string;
  movement: string;
  side: BodySide;
  degrees: number;
}

/** Balanç muscular amb l'escala de Daniels (0–5). */
export interface MuscleStrengthItem {
  muscle: string;
  side: BodySide;
  grade: number;
}

/** Escala específica de la patologia (p. ex., KOOS, Lysholm, DASH). */
export interface SpecificScale {
  name: string;
  score: number;
  /** Puntuació màxima de l'escala (per a la comparativa). */
  max: number | null;
  /** Si una puntuació més alta és millor (Lysholm) o pitjor (DASH). */
  higherIsBetter: boolean;
}

/** Contingut d'una valoració. Les escales de l'1 al 10 són opcionals (null si no s'han valorat). */
export interface AssessmentData {
  rangeOfMotion: RangeOfMotionItem[];
  muscleStrength: MuscleStrengthItem[];
  /** Dolor (1 = gens, 10 = el pitjor imaginable). */
  pain: number | null;
  /** Afectació en la vida diària (1 = gens, 10 = total). */
  dailyLifeImpact: number | null;
  specificScale: SpecificScale | null;
  adherence: {
    /** Dies a la setmana que fa els exercicis. */
    exercisesPerWeek: number | null;
    /** Dubtes sobre els exercicis (1 = cap, 10 = molts). */
    doubts: number | null;
  };
  saturation: {
    /** Necessitat d'una cita presencial (1 = cap, 10 = molta). */
    inPersonNeed: number | null;
    /** Recerca d'informació fora de Fisiorecuperación (1 = gens, 10 = molta). */
    externalInfo: number | null;
  };
  /** Només a la valoració final. */
  satisfaction: number | null;
  perceivedImprovement: number | null;
}

export function emptyAssessment(): AssessmentData {
  return {
    rangeOfMotion: [],
    muscleStrength: [],
    pain: null,
    dailyLifeImpact: null,
    specificScale: null,
    adherence: { exercisesPerWeek: null, doubts: null },
    saturation: { inPersonNeed: null, externalInfo: null },
    satisfaction: null,
    perceivedImprovement: null,
  };
}

export type AssessmentValidation =
  { ok: true; data: AssessmentData } | { ok: false; errors: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Valida (i normalitza) el contingut d'una valoració: retorna les dades netes o la llista de camins amb
 * error (`pain`, `muscleStrength.0.grade`…). La fan servir l'API i el formulari del backoffice.
 */
export function validateAssessment(kind: AssessmentKind, input: unknown): AssessmentValidation {
  const L = ASSESSMENT_LIMITS;
  const errors: string[] = [];
  if (!isObject(input)) return { ok: false, errors: ['data'] };

  const text = (value: unknown, path: string): string => {
    if (typeof value !== 'string' || value.trim() === '' || value.trim().length > L.maxName) {
      errors.push(path);
      return '';
    }
    return value.trim();
  };
  const int = (value: unknown, path: string, min: number, max: number): number => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
      errors.push(path);
      return min;
    }
    return value;
  };
  const optional = (value: unknown, path: string, min: number, max: number): number | null =>
    value === null || value === undefined ? null : int(value, path, min, max);
  const scale = (value: unknown, path: string) => optional(value, path, L.scaleMin, L.scaleMax);
  const side = (value: unknown, path: string): BodySide => {
    if (!BODY_SIDES.includes(value as BodySide)) errors.push(path);
    return value as BodySide;
  };
  const list = (value: unknown, path: string): unknown[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > L.maxItems) {
      errors.push(path);
      return [];
    }
    return value;
  };

  const rangeOfMotion = list(input['rangeOfMotion'], 'rangeOfMotion').map((item, i) => {
    const path = `rangeOfMotion.${i}`;
    const row = isObject(item) ? item : {};
    if (!isObject(item)) errors.push(path);
    return {
      joint: text(row['joint'], `${path}.joint`),
      movement: text(row['movement'], `${path}.movement`),
      side: side(row['side'], `${path}.side`),
      degrees: int(row['degrees'], `${path}.degrees`, L.degreesMin, L.degreesMax),
    };
  });
  const muscleStrength = list(input['muscleStrength'], 'muscleStrength').map((item, i) => {
    const path = `muscleStrength.${i}`;
    const row = isObject(item) ? item : {};
    if (!isObject(item)) errors.push(path);
    return {
      muscle: text(row['muscle'], `${path}.muscle`),
      side: side(row['side'], `${path}.side`),
      grade: int(row['grade'], `${path}.grade`, L.danielsMin, L.danielsMax),
    };
  });

  let specificScale: SpecificScale | null = null;
  const rawScale = input['specificScale'];
  if (rawScale !== null && rawScale !== undefined) {
    if (!isObject(rawScale)) {
      errors.push('specificScale');
    } else {
      const max = optional(rawScale['max'], 'specificScale.max', 1, L.specificScoreMax);
      const score = int(rawScale['score'], 'specificScale.score', 0, max ?? L.specificScoreMax);
      if (typeof rawScale['higherIsBetter'] !== 'boolean')
        errors.push('specificScale.higherIsBetter');
      specificScale = {
        name: text(rawScale['name'], 'specificScale.name'),
        score,
        max,
        higherIsBetter: rawScale['higherIsBetter'] === true,
      };
    }
  }

  const adherence = isObject(input['adherence']) ? input['adherence'] : {};
  const saturation = isObject(input['saturation']) ? input['saturation'] : {};
  const data: AssessmentData = {
    rangeOfMotion,
    muscleStrength,
    pain: scale(input['pain'], 'pain'),
    dailyLifeImpact: scale(input['dailyLifeImpact'], 'dailyLifeImpact'),
    specificScale,
    adherence: {
      exercisesPerWeek: optional(
        adherence['exercisesPerWeek'],
        'adherence.exercisesPerWeek',
        0,
        L.exercisesPerWeekMax,
      ),
      doubts: scale(adherence['doubts'], 'adherence.doubts'),
    },
    saturation: {
      inPersonNeed: scale(saturation['inPersonNeed'], 'saturation.inPersonNeed'),
      externalInfo: scale(saturation['externalInfo'], 'saturation.externalInfo'),
    },
    satisfaction: scale(input['satisfaction'], 'satisfaction'),
    perceivedImprovement: scale(input['perceivedImprovement'], 'perceivedImprovement'),
  };
  // La satisfacció i la millora percebuda només tenen sentit al final del tractament.
  if (kind !== 'FINAL') {
    if (data.satisfaction !== null) errors.push('satisfaction');
    if (data.perceivedImprovement !== null) errors.push('perceivedImprovement');
  }
  return errors.length > 0 ? { ok: false, errors: [...new Set(errors)] } : { ok: true, data };
}

// ---------------------------------------------------------------------------
// Comparativa (inicial ↔ última final o de seguiment)
// ---------------------------------------------------------------------------

export type AssessmentMetric =
  | 'rangeOfMotion'
  | 'muscleStrength'
  | 'pain'
  | 'dailyLifeImpact'
  | 'specificScale'
  | 'exercisesPerWeek'
  | 'doubts'
  | 'inPersonNeed'
  | 'externalInfo'
  | 'satisfaction'
  | 'perceivedImprovement';

export interface ComparisonRow {
  metric: AssessmentMetric;
  /** Articulació i moviment, múscul o nom de l'escala. */
  label: string | null;
  side: BodySide | null;
  initial: number | null;
  latest: number | null;
  /** latest − initial (null si en falta un). */
  delta: number | null;
  /** Si el canvi és una millora (segons el sentit de la mètrica); null si no hi ha canvi o dades. */
  improved: boolean | null;
}

/** Mètriques en què un valor més baix és millor. */
const LOWER_IS_BETTER: ReadonlySet<AssessmentMetric> = new Set([
  'pain',
  'dailyLifeImpact',
  'doubts',
  'inPersonNeed',
  'externalInfo',
]);

function row(
  metric: AssessmentMetric,
  initial: number | null,
  latest: number | null,
  extra: { label?: string | null; side?: BodySide | null; higherIsBetter?: boolean } = {},
): ComparisonRow {
  const delta = initial === null || latest === null ? null : latest - initial;
  const higherIsBetter = extra.higherIsBetter ?? !LOWER_IS_BETTER.has(metric);
  return {
    metric,
    label: extra.label ?? null,
    side: extra.side ?? null,
    initial,
    latest,
    delta,
    improved: delta === null || delta === 0 ? null : delta > 0 === higherIsBetter,
  };
}

/**
 * Files de la comparativa: els balanços es casen per articulació + moviment + costat (o múscul +
 * costat); la resta, mètrica a mètrica. Si una fila només és en una de les dues, l'altre valor és null.
 */
export function compareAssessments(
  initial: AssessmentData | null,
  latest: AssessmentData | null,
): ComparisonRow[] {
  const rows: ComparisonRow[] = [];
  const rom = new Map<
    string,
    { label: string; side: BodySide; a: number | null; b: number | null }
  >();
  const keyOf = (...parts: string[]) => parts.map((p) => p.toLowerCase()).join('|');
  for (const [which, data] of [
    ['a', initial],
    ['b', latest],
  ] as const) {
    for (const item of data?.rangeOfMotion ?? []) {
      const key = keyOf(item.joint, item.movement, item.side);
      const entry = rom.get(key) ?? {
        label: `${item.joint} · ${item.movement}`,
        side: item.side,
        a: null,
        b: null,
      };
      entry[which] = item.degrees;
      rom.set(key, entry);
    }
  }
  for (const entry of rom.values()) {
    rows.push(row('rangeOfMotion', entry.a, entry.b, { label: entry.label, side: entry.side }));
  }
  const muscles = new Map<
    string,
    { label: string; side: BodySide; a: number | null; b: number | null }
  >();
  for (const [which, data] of [
    ['a', initial],
    ['b', latest],
  ] as const) {
    for (const item of data?.muscleStrength ?? []) {
      const key = keyOf(item.muscle, item.side);
      const entry = muscles.get(key) ?? { label: item.muscle, side: item.side, a: null, b: null };
      entry[which] = item.grade;
      muscles.set(key, entry);
    }
  }
  for (const entry of muscles.values()) {
    rows.push(row('muscleStrength', entry.a, entry.b, { label: entry.label, side: entry.side }));
  }
  rows.push(row('pain', initial?.pain ?? null, latest?.pain ?? null));
  rows.push(
    row('dailyLifeImpact', initial?.dailyLifeImpact ?? null, latest?.dailyLifeImpact ?? null),
  );
  const scaleA = initial?.specificScale ?? null;
  const scaleB = latest?.specificScale ?? null;
  if (scaleA || scaleB) {
    const sameScale = !scaleA || !scaleB || keyOf(scaleA.name) === keyOf(scaleB.name);
    const reference = scaleB ?? scaleA!;
    rows.push(
      row('specificScale', sameScale ? (scaleA?.score ?? null) : null, scaleB?.score ?? null, {
        label: reference.name,
        higherIsBetter: reference.higherIsBetter,
      }),
    );
  }
  rows.push(
    row(
      'exercisesPerWeek',
      initial?.adherence.exercisesPerWeek ?? null,
      latest?.adherence.exercisesPerWeek ?? null,
    ),
  );
  rows.push(row('doubts', initial?.adherence.doubts ?? null, latest?.adherence.doubts ?? null));
  rows.push(
    row(
      'inPersonNeed',
      initial?.saturation.inPersonNeed ?? null,
      latest?.saturation.inPersonNeed ?? null,
    ),
  );
  rows.push(
    row(
      'externalInfo',
      initial?.saturation.externalInfo ?? null,
      latest?.saturation.externalInfo ?? null,
    ),
  );
  rows.push(row('satisfaction', null, latest?.satisfaction ?? null));
  rows.push(row('perceivedImprovement', null, latest?.perceivedImprovement ?? null));
  return rows;
}

// ---------------------------------------------------------------------------
// Vistes de l'API (`/bo/patients/:id/assessments`)
// ---------------------------------------------------------------------------

export interface AssessmentInput {
  kind: AssessmentKind;
  /** AAAA-MM-DD (hora local). */
  assessedOn: string;
  planId?: string | null;
  data: AssessmentData;
  notes?: string | null;
}

export interface AssessmentView {
  id: string;
  patientId: string;
  kind: AssessmentKind;
  assessedOn: string;
  planId: string | null;
  physio: PhysioRef | null;
  data: AssessmentData;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Comparativa de la valoració inicial amb l'última final (o, si no n'hi ha, de seguiment). */
export interface AssessmentComparison {
  initial: AssessmentView | null;
  latest: AssessmentView | null;
  rows: ComparisonRow[];
}
