import type { CatalogExercise, I18nText } from './catalog.js';
import { LOW_RATING_THRESHOLD } from './constants.js';
import type { Locale } from './locale.js';

/** Zona horària de les sessions i del calendari. */
export const APP_TIMEZONE = 'Europe/Madrid';

export const PlanStatus = {
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  FINISHED: 'FINISHED',
  CHANGED: 'CHANGED',
} as const;
export type PlanStatus = (typeof PlanStatus)[keyof typeof PlanStatus];

/** Decisió del fisioterapeuta després del qüestionari final (RF-15). */
export const PlanDecision = {
  FINISHED: 'FINISHED',
  CONTINUE: 'CONTINUE',
  CHANGE: 'CHANGE',
} as const;
export type PlanDecision = (typeof PlanDecision)[keyof typeof PlanDecision];

export const SessionStatus = {
  PENDING: 'PENDING',
  DONE: 'DONE',
  MISSED: 'MISSED',
  SKIPPED: 'SKIPPED',
} as const;
export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

export const AlertType = {
  LOW_RATING: 'LOW_RATING',
  DOUBT: 'DOUBT',
  SLA_BREACH: 'SLA_BREACH',
  MISSED_SESSIONS: 'MISSED_SESSIONS',
} as const;
export type AlertType = (typeof AlertType)[keyof typeof AlertType];

/** Accions de seguiment d'una alerta (RF-BO-1). */
export const ResolutionAction = {
  CHAT: 'CHAT',
  CALL: 'CALL',
  VIRTUAL_VISIT: 'VIRTUAL_VISIT',
  IN_PERSON_REFERRAL: 'IN_PERSON_REFERRAL',
  NO_ACTION: 'NO_ACTION',
} as const;
export type ResolutionAction = (typeof ResolutionAction)[keyof typeof ResolutionAction];

export const RATING_MIN = 1;
export const RATING_MAX = 10;

/**
 * Regla d'escalat del feedback (ADR-032): valoració ≤ 4 → LOW_RATING; si no, un dubte o
 * problema → DOUBT; si no, cap alerta.
 */
export function alertTypeForFeedback(rating: number, hasDoubt: boolean): AlertType | null {
  if (rating <= LOW_RATING_THRESHOLD) return AlertType.LOW_RATING;
  if (hasDoubt) return AlertType.DOUBT;
  return null;
}

/** Colors de les sessions al calendari (sobre el fons blau, RF-10). */
export const CALENDAR_COLORS = ['#E5533D', '#FFD54F', '#80CBC4', '#CE93D8', '#FFFFFF'] as const;
export type CalendarSize = 'NORMAL' | 'LARGE';

/**
 * Tons dels recordatoris (ADR-048). A Android cada to és un canal; els fitxers de so nadius arriben amb
 * els projectes d'iOS i Android (Fase 9): fins aleshores sona el to per defecte del dispositiu.
 */
export const NOTIFICATION_SOUNDS = ['default', 'campana', 'marimba', 'suau'] as const;
export type NotificationSound = (typeof NOTIFICATION_SOUNDS)[number];
export const NOTIFICATION_SOUND_LABELS_CA: Record<NotificationSound, string> = {
  default: 'El del dispositiu',
  campana: 'Campana',
  marimba: 'Marimba',
  suau: 'Suau',
};

/** Antelació dels recordatoris, en minuts (RF-10): 5, 15, 30 o 60 minuts, o 1 dia. */
export const NOTIFICATION_ADVANCES = [5, 15, 30, 60, 1440] as const;
export type NotificationAdvance = (typeof NOTIFICATION_ADVANCES)[number];

/** «15 minuts abans», «1 hora abans», «1 dia abans». */
export function advanceLabelCa(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 dia abans' : `${days} dies abans`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hora abans' : `${hours} hores abans`;
  }
  return minutes === 1 ? '1 minut abans' : `${minutes} minuts abans`;
}

export interface UserPreferences {
  calendarColor: string;
  calendarSize: CalendarSize;
  /** Recordatoris de les sessions i les tele-consultes (ADR-048). */
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  soundName: NotificationSound;
  advanceMinutes: NotificationAdvance;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  calendarColor: '#E5533D',
  calendarSize: 'NORMAL',
  notificationsEnabled: false,
  soundEnabled: true,
  soundName: 'default',
  advanceMinutes: 15,
};

/**
 * Subscripció al calendari (ADR-033). L'URL només es retorna quan es crea: a la BD només hi ha el
 * hash del token.
 */
export interface CalendarFeedInfo {
  active: boolean;
  createdAt: string | null;
  url?: string;
}

// ---------------------------------------------------------------------------
// Vistes del pacient
// ---------------------------------------------------------------------------

export interface PlanSessionView {
  id: string;
  planId: string;
  /** Instant UTC (ISO 8601). */
  scheduledAt: string;
  /** Data i hora locals (Europe/Madrid): `AAAA-MM-DD` i `HH:mm`. */
  localDate: string;
  localTime: string;
  status: SessionStatus;
  treatment: { id: string; name: string; phase: number | null };
  phaseOrder: number;
  feedback: { rating: number; hasDoubt: boolean } | null;
}

export interface PlanProgress {
  done: number;
  missed: number;
  /** Sessions que ja tocaven (fins ara), sense comptar les descartades. */
  scheduledToDate: number;
  /** Totes les sessions del pla, sense les descartades. */
  total: number;
  /** done / (done + missed), o null si encara no n'hi ha cap. */
  adherence: number | null;
  /** Dies seguits amb totes les sessions fetes. */
  streak: number;
}

export interface PlanPhaseView {
  id: string;
  order: number;
  treatment: { id: string; name: string; pathology: string; phase: number | null };
  startDate: string;
  durationDays: number;
  weekdays: number[];
  suggestedTime: string;
  maxSessions: number | null;
  advanceAfterSessions: number | null;
  completedAt: string | null;
  current: boolean;
}

export interface PlanView {
  id: string;
  status: PlanStatus;
  goal: string | null;
  startDate: string;
  endDate: string;
  patient: { id: string; fullName: string };
  physio: { id: string; fullName: string };
  phases: PlanPhaseView[];
  currentPhase: PlanPhaseView | null;
  progress: PlanProgress;
  finalQuestionnaire: { requested: boolean; answered: boolean };
  decision: { decision: PlanDecision; note: string | null; decidedAt: string } | null;
}

/** Sessió del pla amb els exercicis (càrrega ajustada) i què s'ha marcat com a fet (RF-07). */
export interface PlanSessionDetail extends PlanSessionView {
  treatment: PlanSessionView['treatment'] & { pathology: string };
  exercises: (CatalogExercise & { done: boolean })[];
}

/** `GET /me/summary` per a la pantalla d'inici (RF-03). */
export interface MeSummary {
  today: PlanSessionView[];
  next: PlanSessionView | null;
  plans: PlanView[];
  pendingQuestionnaires: PendingQuestionnaire[];
}

export interface FeedbackInput {
  /** Generat al client (idempotent). */
  id: string;
  rating: number;
  hasDoubt: boolean;
  comment?: string;
  /** Fotos o vídeos ja pujats i confirmats (tele-fisioteràpia asíncrona, ADR-044). */
  attachmentIds?: string[];
}

/** Màxim d'adjunts per valoració (ADR-044). */
export const FEEDBACK_MAX_ATTACHMENTS = 3;

/** Un fitxer adjunt amb URL signada de curta durada. */
export interface AttachmentView {
  id: string;
  kind: 'VIDEO' | 'IMAGE';
  mimeType: string;
  url: string;
}

export interface FeedbackResult {
  id: string;
  rating: number;
  hasDoubt: boolean;
  /** Cert si s'ha avisat el fisioterapeuta. */
  alerted: boolean;
}

// ---------------------------------------------------------------------------
// Qüestionaris (RF-15, ADR-034)
// ---------------------------------------------------------------------------

export type QuestionType = 'SCALE' | 'YES_NO' | 'TEXT' | 'SINGLE_CHOICE';

export interface QuestionTemplate {
  id: string;
  type: QuestionType;
  label: I18nText;
  required: boolean;
  min?: number;
  max?: number;
  minLabel?: I18nText;
  maxLabel?: I18nText;
  maxLength?: number;
  options?: { value: string; label: I18nText }[];
}

/** Pregunta amb els textos ja resolts en un idioma. */
export interface QuestionView {
  id: string;
  type: QuestionType;
  label: string;
  required: boolean;
  min?: number;
  max?: number;
  minLabel?: string;
  maxLabel?: string;
  maxLength?: number;
  options?: { value: string; label: string }[];
}

export interface QuestionnaireView {
  id: string;
  kind: 'POST_SESSION' | 'FINAL' | 'CUSTOM';
  version: string;
  title: string;
  questions: QuestionView[];
}

export interface PendingQuestionnaire {
  questionnaire: QuestionnaireView;
  planId: string;
  treatmentName: string;
}

export type AnswerValue = number | boolean | string;
export type Answers = Record<string, AnswerValue>;

/**
 * Valida unes respostes contra les preguntes (API i app). Retorna els ids de les preguntes amb error.
 */
export function validateAnswers(
  questions: readonly Pick<
    QuestionView,
    'id' | 'type' | 'required' | 'min' | 'max' | 'maxLength' | 'options'
  >[],
  answers: Answers,
): string[] {
  const errors: string[] = [];
  const known = new Set(questions.map((q) => q.id));
  for (const key of Object.keys(answers)) if (!known.has(key)) errors.push(key);

  for (const question of questions) {
    const value = answers[question.id];
    if (value === undefined || value === '') {
      if (question.required) errors.push(question.id);
      continue;
    }
    const ok =
      question.type === 'SCALE'
        ? Number.isInteger(value) &&
          (value as number) >= (question.min ?? 1) &&
          (value as number) <= (question.max ?? 10)
        : question.type === 'YES_NO'
          ? typeof value === 'boolean'
          : question.type === 'TEXT'
            ? typeof value === 'string' && value.length <= (question.maxLength ?? 2000)
            : typeof value === 'string' && (question.options ?? []).some((o) => o.value === value);
    if (!ok) errors.push(question.id);
  }
  return errors;
}

/** Resol els textos d'una pregunta en un idioma (català per defecte). */
export function resolveQuestion(question: QuestionTemplate, locale: Locale): QuestionView {
  const text = (value?: I18nText) => (value ? (value[locale] ?? value.ca) : undefined);
  return {
    id: question.id,
    type: question.type,
    label: text(question.label) ?? '',
    required: question.required,
    ...(question.min !== undefined && { min: question.min }),
    ...(question.max !== undefined && { max: question.max }),
    ...(question.minLabel && { minLabel: text(question.minLabel) }),
    ...(question.maxLabel && { maxLabel: text(question.maxLabel) }),
    ...(question.maxLength !== undefined && { maxLength: question.maxLength }),
    ...(question.options && {
      options: question.options.map((o) => ({ value: o.value, label: text(o.label) ?? o.value })),
    }),
  };
}

// ---------------------------------------------------------------------------
// Backoffice
// ---------------------------------------------------------------------------

export interface PlanPhaseInput {
  treatmentId: string;
  durationDays: number;
  weekdays: number[];
  suggestedTime: string;
  maxSessions?: number | null;
  advanceAfterSessions?: number | null;
  overrides?: { exerciseId: string; load: Record<string, number> }[];
}

export interface CreatePlanInput {
  patientId: string;
  goal?: string;
  /** Primer dia (AAAA-MM-DD, hora local). */
  startDate: string;
  phases: PlanPhaseInput[];
}

export interface AlertView {
  id: string;
  type: AlertType;
  status: 'OPEN' | 'RESOLVED';
  createdAt: string;
  patient: { id: string; fullName: string };
  details: Record<string, unknown> | null;
  resolvedAt: string | null;
  resolutionAction: ResolutionAction | null;
  resolutionNote: string | null;
}

/** Feedback d'una sessió, per a la fitxa del pacient al backoffice. */
export interface BoFeedbackView {
  sessionId: string;
  localDate: string;
  treatmentName: string;
  rating: number;
  hasDoubt: boolean;
  comment: string | null;
  attachments: AttachmentView[];
}

export interface BoQuestionnaireResponseView {
  id: string;
  planId: string | null;
  submittedAt: string;
  questions: QuestionView[];
  answers: Answers;
}

export interface BoPlanDetail extends PlanView {
  sessions: PlanSessionView[];
  feedback: BoFeedbackView[];
  finalResponses: BoQuestionnaireResponseView[];
  /** Càrrega ajustada de cada exercici per fase (només els que difereixen del catàleg). */
  overrides: { phaseId: string; exerciseId: string; load: Record<string, number> }[];
}
