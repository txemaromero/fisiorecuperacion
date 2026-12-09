import type { ApiErrorCode } from './auth.js';
import type { CatalogExercise } from './catalog.js';
import type {
  Answers,
  FeedbackInput,
  FeedbackResult,
  PendingQuestionnaire,
  PlanSessionView,
  PlanView,
} from './plans.js';

// ---------------------------------------------------------------------------
// Cua de sincronització (ADR-046)
// ---------------------------------------------------------------------------

export const SyncOperationType = {
  SESSION_COMPLETE: 'SESSION_COMPLETE',
  SESSION_FEEDBACK: 'SESSION_FEEDBACK',
  /** Respostes del qüestionari final (ADR-086). */
  QUESTIONNAIRE_RESPONSE: 'QUESTIONNAIRE_RESPONSE',
  /** Fotos o vídeos afegits a una valoració ja enviada (ADR-087). */
  FEEDBACK_ATTACHMENTS: 'FEEDBACK_ATTACHMENTS',
} as const;
export type SyncOperationType = (typeof SyncOperationType)[keyof typeof SyncOperationType];

/** Màxim d'operacions per lot de `POST /sync`. */
export const SYNC_MAX_OPERATIONS = 50;

export interface SessionCompleteInput {
  exercises: { id: string; done: boolean }[];
  /** Quan es va obrir la sessió al dispositiu (ISO 8601). */
  startedAt?: string;
}

/** Respostes del qüestionari final d'un pla, a la versió que ha vist el pacient (ADR-086). */
export interface QuestionnaireResponseInput {
  questionnaireId: string;
  planId: string;
  answers: Answers;
}

interface SyncOperationBase {
  /** Generat al client (UUID): si torna a arribar, el servidor respon el mateix sense repetir-la. */
  id: string;
  /** Quan es va fer al dispositiu (ISO 8601); el servidor no accepta instants futurs. */
  occurredAt: string;
}

/** Adjunts ja pujats i confirmats que s'afegeixen a una valoració (ADR-087). */
export interface FeedbackAttachmentsInput {
  feedbackId: string;
  attachmentIds: string[];
}

/** Operacions d'una sessió del pla (completar-la, valorar-la i afegir-hi adjunts). */
export type SessionSyncOperation =
  | (SyncOperationBase & {
      type: 'SESSION_COMPLETE';
      sessionId: string;
      complete: SessionCompleteInput;
    })
  | (SyncOperationBase & { type: 'SESSION_FEEDBACK'; sessionId: string; feedback: FeedbackInput })
  | (SyncOperationBase & {
      type: 'FEEDBACK_ATTACHMENTS';
      sessionId: string;
      attach: FeedbackAttachmentsInput;
    });

export type SyncOperationInput =
  | SessionSyncOperation
  | (SyncOperationBase & { type: 'QUESTIONNAIRE_RESPONSE'; response: QuestionnaireResponseInput });

/** L'operació és d'una sessió (porta `sessionId`). */
export function isSessionOperation(op: SyncOperationInput): op is SessionSyncOperation {
  return op.type !== 'QUESTIONNAIRE_RESPONSE';
}

export interface SyncRequest {
  operations: SyncOperationInput[];
}

/**
 * APPLIED: s'ha aplicat ara. DUPLICATE: ja s'havia aplicat abans (mateix resultat). REJECTED: no es pot
 * aplicar (p. ej., el pla ha canviat); tornar-la a enviar dona el mateix error.
 */
export type SyncOperationStatus = 'APPLIED' | 'DUPLICATE' | 'REJECTED';

export interface SyncOperationResult {
  id: string;
  status: SyncOperationStatus;
  /**
   * La sessió, la valoració o, en el qüestionari, l'id de la resposta desada. En els adjunts, quants en
   * té ara la valoració.
   */
  result?: PlanSessionView | FeedbackResult | { id: string } | FeedbackAttachmentsResult;
  error?: { statusCode: number; code: ApiErrorCode; message: string };
}

export interface FeedbackAttachmentsResult {
  feedbackId: string;
  attachments: number;
}

export interface SyncResponse {
  results: SyncOperationResult[];
}

// ---------------------------------------------------------------------------
// Paquet sense connexió (ADR-045)
// ---------------------------------------------------------------------------

/** Exercicis d'una fase del pla amb la càrrega ajustada per al pacient. */
export interface OfflinePhase {
  planId: string;
  phaseOrder: number;
  pathology: string;
  exercises: CatalogExercise[];
}

/** `GET /me/offline`: el que la app necessita per funcionar sense connexió. */
export interface OfflineBundle {
  generatedAt: string;
  /** Interval de dates locals (inclòs) de les sessions. */
  from: string;
  to: string;
  plans: PlanView[];
  sessions: PlanSessionView[];
  phases: OfflinePhase[];
  pendingQuestionnaires: PendingQuestionnaire[];
  /** Mida màxima dels adjunts de la valoració, per comprovar-la abans de desar-los (ADR-087). */
  uploadLimits: FeedbackUploadLimits;
}

/** Límits dels adjunts de la valoració (els del xat: `UploadLimitsService`), en bytes. */
export interface FeedbackUploadLimits {
  imageBytes: number;
  videoBytes: number;
}

/** Els de l'API per defecte (`CHAT_MAX_IMAGE_MB` i `CHAT_MAX_VIDEO_MB`), si el paquet no en porta. */
export const FEEDBACK_UPLOAD_DEFAULTS: FeedbackUploadLimits = {
  imageBytes: 10 * 1024 * 1024,
  videoBytes: 50 * 1024 * 1024,
};

/** Dies del paquet: el mes anterior i els dos següents. */
export const OFFLINE_PAST_DAYS = 31;
export const OFFLINE_FUTURE_DAYS = 62;

// ---------------------------------------------------------------------------
// Dispositius (push, ADR-049)
// ---------------------------------------------------------------------------

export type DevicePlatform = 'IOS' | 'ANDROID' | 'WEB';

export interface RegisterDeviceInput {
  platform: DevicePlatform;
  token: string;
}
