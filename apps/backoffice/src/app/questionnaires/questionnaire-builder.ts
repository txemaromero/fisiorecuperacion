import type {
  I18nText,
  Locale,
  QuestionnaireVersionInput,
  QuestionTemplate,
  QuestionType,
} from '@e-rehab/shared';
import { apiErrorOf } from '../core/api-error';
import { tr } from '../i18n/i18n.service';

/*
 * Constructor del qüestionari final (ADR-034): conversió entre el formulari i les plantilles, i les
 * mateixes regles de validació que l'API (`validateQuestions` a apps/api/src/admin/admin-requests.service.ts
 * i el format de versió de `QuestionnaireVersionDto`). Les errades són camins com els de l'API
 * (`questions.0.max`) perquè es mostrin igual vinguin del client o del servidor.
 */

export const QUESTION_TYPES: readonly QuestionType[] = ['SCALE', 'YES_NO', 'TEXT', 'SINGLE_CHOICE'];
export const MAX_QUESTIONS = 40;
/** Identificador d'una pregunta o d'una opció. */
/** Com a l'API: també en camelCase, com els identificadors de la plantilla v1. */
export const QUESTION_ID = /^[a-z][a-zA-Z0-9_]{0,39}$/;
/** Versió: 1.0 o 1.0.1. */
export const VERSION_FORMAT = /^\d+\.\d+(\.\d+)?$/;

/** Text traduïble tal com és al formulari (tres camps, potser buits). */
export type I18nDraft = Record<Locale, string>;

export interface OptionDraft {
  value: string;
  label: I18nDraft;
}

/** Una pregunta tal com és al formulari (tots els camps, sigui quin sigui el tipus). */
export interface QuestionDraft {
  id: string;
  type: QuestionType;
  required: boolean;
  label: I18nDraft;
  min: number | null;
  max: number | null;
  minLabel: I18nDraft;
  maxLabel: I18nDraft;
  maxLength: number | null;
  options: OptionDraft[];
}

export interface QuestionnaireDraft {
  version: string;
  title: I18nDraft;
  questions: QuestionDraft[];
}

export const emptyText = (): I18nDraft => ({ ca: '', es: '', en: '' });

function draftText(text: I18nText | undefined): I18nDraft {
  return { ca: text?.ca ?? '', es: text?.es ?? '', en: text?.en ?? '' };
}

/** El text en català i les traduccions que s'hagin escrit (sense espais sobrers). */
export function textOf(draft: I18nDraft): I18nText {
  const result: I18nText = { ca: draft.ca.trim() };
  for (const locale of ['es', 'en'] as const) {
    const value = draft[locale].trim();
    if (value) result[locale] = value;
  }
  return result;
}

const isBlank = (draft: I18nDraft) => !draft.ca.trim() && !draft.es.trim() && !draft.en.trim();

export function emptyQuestion(type: QuestionType = 'SCALE'): QuestionDraft {
  return {
    id: '',
    type,
    required: true,
    label: emptyText(),
    min: type === 'SCALE' ? 0 : null,
    max: type === 'SCALE' ? 10 : null,
    minLabel: emptyText(),
    maxLabel: emptyText(),
    maxLength: null,
    options: type === 'SINGLE_CHOICE' ? [emptyOption(), emptyOption()] : [],
  };
}

export function emptyOption(): OptionDraft {
  return { value: '', label: emptyText() };
}

export function toDraft(question: QuestionTemplate): QuestionDraft {
  return {
    id: question.id,
    type: question.type,
    required: question.required,
    label: draftText(question.label),
    min: question.min ?? (question.type === 'SCALE' ? 1 : null),
    max: question.max ?? (question.type === 'SCALE' ? 10 : null),
    minLabel: draftText(question.minLabel),
    maxLabel: draftText(question.maxLabel),
    maxLength: question.maxLength ?? null,
    options: (question.options ?? []).map((o) => ({ value: o.value, label: draftText(o.label) })),
  };
}

const numberOrUndefined = (value: number | null): number | undefined =>
  value === null || Number.isNaN(Number(value)) ? undefined : Number(value);

/** Plantilla de la pregunta: només els camps del seu tipus. */
export function toTemplate(draft: QuestionDraft): QuestionTemplate {
  const question: QuestionTemplate = {
    id: draft.id.trim(),
    type: draft.type,
    label: textOf(draft.label),
    required: draft.required,
  };
  if (draft.type === 'SCALE') {
    const min = numberOrUndefined(draft.min);
    const max = numberOrUndefined(draft.max);
    if (min !== undefined) question.min = min;
    if (max !== undefined) question.max = max;
    if (!isBlank(draft.minLabel)) question.minLabel = textOf(draft.minLabel);
    if (!isBlank(draft.maxLabel)) question.maxLabel = textOf(draft.maxLabel);
  }
  if (draft.type === 'TEXT') {
    const maxLength = numberOrUndefined(draft.maxLength);
    if (maxLength !== undefined) question.maxLength = maxLength;
  }
  if (draft.type === 'SINGLE_CHOICE') {
    question.options = draft.options.map((o) => ({
      value: o.value.trim(),
      label: textOf(o.label),
    }));
  }
  return question;
}

export function toInput(draft: QuestionnaireDraft): QuestionnaireVersionInput {
  return {
    version: draft.version.trim(),
    title: textOf(draft.title),
    questions: draft.questions.map(toTemplate),
  };
}

/** Versió següent: 1.0 → 1.1; 2.3.1 → 2.4. Sense versió anterior, 1.0. */
export function nextVersion(version: string | null | undefined): string {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '');
  return match ? `${match[1]}.${Number(match[2]) + 1}` : '1.0';
}

const hasCatalan = (text: unknown): text is I18nText =>
  typeof text === 'object' &&
  text !== null &&
  typeof (text as I18nText).ca === 'string' &&
  (text as I18nText).ca.trim() !== '';

/** Rèplica exacta de `validateQuestions` de l'API. Retorna els camins amb error. */
export function validateQuestions(questions: readonly QuestionTemplate[]): string[] {
  const errors: string[] = [];
  if (questions.length === 0 || questions.length > MAX_QUESTIONS) errors.push('questions');
  const ids = new Set<string>();
  questions.forEach((q, i) => {
    const path = `questions.${i}`;
    if (!QUESTION_ID.test(q.id ?? '') || ids.has(q.id)) errors.push(`${path}.id`);
    ids.add(q.id);
    if (!QUESTION_TYPES.includes(q.type)) errors.push(`${path}.type`);
    if (!hasCatalan(q.label)) errors.push(`${path}.label`);
    if (typeof q.required !== 'boolean') errors.push(`${path}.required`);
    if (q.type === 'SCALE') {
      const min = q.min ?? 1;
      const max = q.max ?? 10;
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 100 || min >= max) {
        errors.push(`${path}.max`);
      }
    }
    if (q.type === 'TEXT' && q.maxLength !== undefined && (q.maxLength < 1 || q.maxLength > 4000)) {
      errors.push(`${path}.maxLength`);
    }
    if (q.type === 'SINGLE_CHOICE') {
      const options = q.options ?? [];
      const values = new Set(options.map((o) => o.value));
      if (options.length < 2 || values.size !== options.length) errors.push(`${path}.options`);
      options.forEach((o, j) => {
        if (!QUESTION_ID.test(o.value ?? '') || !hasCatalan(o.label)) {
          errors.push(`${path}.options.${j}`);
        }
      });
    }
  });
  return errors;
}

/**
 * Tot el que comprova l'API en publicar (format de la versió, títol en català i preguntes), més dues
 * coses que el client pot saber abans: que la versió no existeixi ja i que les etiquetes dels extrems
 * d'una escala, si n'hi ha, tinguin el text en català.
 */
export function validateQuestionnaire(
  draft: QuestionnaireDraft,
  existingVersions: readonly string[] = [],
): string[] {
  const input = toInput(draft);
  const errors: string[] = [];
  if (!VERSION_FORMAT.test(input.version)) errors.push('version');
  else if (existingVersions.includes(input.version)) errors.push('version.taken');
  if (!hasCatalan(input.title)) errors.push('title');
  errors.push(...validateQuestions(input.questions));
  draft.questions.forEach((q, i) => {
    if (q.type !== 'SCALE') return;
    for (const key of ['minLabel', 'maxLabel'] as const) {
      if (!isBlank(q[key]) && !q[key].ca.trim()) errors.push(`questions.${i}.${key}`);
    }
  });
  return errors;
}

/** Camins amb error que retorna l'API (`details.fields` en llista o en objecte, o `details.field`). */
export function serverErrorPaths(error: unknown): string[] {
  const details = apiErrorOf(error)?.details;
  if (!details) return [];
  const fields = details['fields'];
  if (Array.isArray(fields)) return fields.filter((f): f is string => typeof f === 'string');
  if (fields && typeof fields === 'object') return Object.keys(fields);
  // 409: la versió ja existeix.
  return details['field'] === 'version' ? ['version.taken'] : [];
}

const QUESTION_PATH = /^questions\.(\d+)\.(\w+)(?:\.(\d+))?$/;
const GENERAL_ERRORS: Partial<Record<string, string>> = {
  version: 'version',
  'version.taken': 'versionTaken',
  title: 'title',
  questions: 'count',
};
const QUESTION_FIELDS = [
  'id',
  'type',
  'label',
  'required',
  'max',
  'maxLength',
  'options',
  'minLabel',
  'maxLabel',
];

/** Missatge d'un camí amb error, en l'idioma actiu. */
export function errorText(path: string): string {
  const match = QUESTION_PATH.exec(path);
  if (!match) {
    const key = GENERAL_ERRORS[path];
    return key
      ? tr(`questionnaires.errors.${key}`, { max: MAX_QUESTIONS })
      : tr('questionnaires.errors.unknown', { path });
  }
  const [, index, field, option] = match;
  const params = { number: Number(index) + 1, option: Number(option) + 1 };
  if (field === 'options' && option !== undefined)
    return tr('questionnaires.errors.option', params);
  return QUESTION_FIELDS.includes(field!)
    ? tr(`questionnaires.errors.question.${field}`, params)
    : tr('questionnaires.errors.unknown', { path });
}

/** Errades d'una pregunta concreta. */
export function questionErrors(paths: readonly string[], index: number): string[] {
  const prefix = `questions.${index}.`;
  return paths.filter((path) => path.startsWith(prefix));
}
