import type { AppUsageMetrics } from './analytics.js';
import type { AppLinks, DataRightsRequestType } from './account.js';
import type { UserStatus } from './auth.js';
import type { I18nText } from './catalog.js';
import type { SlaLevel } from './chat.js';
import type { Locale } from './locale.js';
import type { AlertType, QuestionTemplate } from './plans.js';
import type { Role } from './roles.js';
import type { TeleconsultationStatus } from './teleconsultations.js';

/** Professional assignat a un pacient. */
export interface PhysioRef {
  id: string;
  fullName: string;
}

/** Fila de la llista de pacients del backoffice (`GET /bo/patients`). */
export interface BoPatientSummary {
  id: string;
  fullName: string;
  email: string;
  age: number;
  status: UserStatus;
  physio: PhysioRef | null;
}

/** Fitxa del pacient (`GET /bo/patients/:id`). Cada lectura queda auditada. */
export interface BoPatientDetail extends BoPatientSummary {
  birthDate: string;
  heightCm: number | null;
  weightKg: number | null;
  usualSport: string | null;
  /** Foto de perfil (URL signada, RF-12). */
  photoUrl: string | null;
  guardian: { fullName: string; email: string } | null;
  createdAt: string;
}

/** Entrada del registre d'auditoria (`GET /bo/audit`). */
export interface AuditEntryView {
  id: string;
  at: string;
  action: string;
  entity: string;
  entityId: string | null;
  actor: { id: string; fullName: string; role: Role | null } | null;
  subjectUserId: string | null;
  ip: string | null;
  metadata: unknown;
}

// ---------------------------------------------------------------------------
// Safata de treball (`GET /bo/inbox`, RF-BO-1, ADR-060)
// ---------------------------------------------------------------------------

export interface PatientRef {
  id: string;
  fullName: string;
}

export interface InboxConversation {
  conversationId: string;
  patient: PatientRef;
  /** Primer missatge del pacient sense resposta (ISO). */
  waitingSince: string;
  hoursWaiting: number;
  level: SlaLevel;
}

export interface InboxAlert {
  id: string;
  type: AlertType;
  createdAt: string;
  patient: PatientRef;
}

export interface InboxTeleconsultation {
  id: string;
  status: TeleconsultationStatus;
  createdAt: string;
  patient: PatientRef;
}

/** Pla amb el qüestionari final respost i pendent de la decisió del fisioterapeuta. */
export interface InboxDecision {
  planId: string;
  patient: PatientRef;
  treatmentName: string;
  submittedAt: string;
}

export interface BoInbox {
  /** Converses sense respondre, de la més antiga a la més nova. */
  conversations: InboxConversation[];
  alerts: InboxAlert[];
  teleconsultations: InboxTeleconsultation[];
  decisions: InboxDecision[];
  slaHours: number;
}

// ---------------------------------------------------------------------------
// Mètriques (`GET /bo/metrics`, RF-BO-8, ADR-064)
// ---------------------------------------------------------------------------

export interface BoMetrics {
  /** Període (AAAA-MM-DD, hora local, inclusiu). */
  from: string;
  to: string;
  /** `ALL` per a l'administració; `OWN` per als pacients assignats al fisioterapeuta. */
  scope: 'ALL' | 'OWN';
  patients: { total: number; active: number };
  sessions: {
    scheduled: number;
    completed: number;
    missed: number;
    /** Fetes / (fetes + perdudes), de 0 a 1; null si no n'hi ha cap. */
    adherence: number | null;
  };
  ratings: { count: number; average: number | null };
  chat: {
    /** Esperes del pacient que han tingut resposta de l'equip dins del període. */
    answered: number;
    /** Esperes sense resposta encara. */
    waiting: number;
    meanFirstResponseMinutes: number | null;
    /** Percentatge (0–100) de respostes dins del SLA. */
    withinSlaPercent: number | null;
    slaHours: number;
  };
  teleconsultations: Record<TeleconsultationStatus, number>;
  alerts: Record<AlertType, number>;
  /** Alertes resoltes amb derivació a visita presencial. */
  escalations: number;
  /** Sessions fetes i perdudes per dia (gràfica). */
  daily: { date: string; completed: number; missed: number }[];
  /** Ús de l'app (analítica pròpia, només de qui ha donat el consentiment; ADR-073). */
  usage: AppUsageMetrics;
}

// ---------------------------------------------------------------------------
// Mode estudi i exportació (RF-BO-8, ADR-065)
// ---------------------------------------------------------------------------

export const StudyGroup = { INTERVENTION: 'INTERVENTION', CONTROL: 'CONTROL' } as const;
export type StudyGroup = (typeof StudyGroup)[keyof typeof StudyGroup];

export interface StudySettings {
  enabled: boolean;
  /** Llavor de l'assignació aleatòria (la mateixa llavor dona els mateixos grups). */
  seed: string;
  /** Dies fins a la valoració final (3 mesos per defecte). */
  followUpDays: number;
}

export type StudyAssessmentState = 'DONE' | 'PENDING' | 'NOT_DUE';

export interface StudyParticipantView {
  patient: PatientRef;
  group: StudyGroup;
  enrolledAt: string;
  /** Ús de Fisiorecuperación (sobretot del grup intervenció). */
  usage: { sessionsCompleted: number; activeDays: number; messages: number };
  initialAssessment: StudyAssessmentState;
  finalAssessment: StudyAssessmentState;
  /** Dia en què toca la valoració final (AAAA-MM-DD). */
  finalDueOn: string;
}

export interface StudyStatus {
  settings: StudySettings;
  groups: Record<StudyGroup, number>;
  participants: StudyParticipantView[];
  /** Pacients que encara no hi participen. */
  candidates: PatientRef[];
}

// ---------------------------------------------------------------------------
// Administració (RF-BO-7, ADR-062)
// ---------------------------------------------------------------------------

export interface BoUserView {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  status: UserStatus;
  locale: Locale;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  professional: { collegiateNumber: string | null; specialty: string | null } | null;
}

export type ProfessionalRole = 'PHYSIO' | 'CONTENT_EDITOR' | 'ADMIN';
export const PROFESSIONAL_ROLE_OPTIONS: readonly ProfessionalRole[] = [
  'PHYSIO',
  'CONTENT_EDITOR',
  'ADMIN',
];

export interface CreateProfessionalInput {
  email: string;
  fullName: string;
  role: ProfessionalRole;
  locale?: Locale;
  collegiateNumber?: string | null;
  specialty?: string | null;
}

export interface Sponsor {
  id: string;
  name: string;
  url: string | null;
  /** Logotip pujat amb l'àmbit `BRANDING`. */
  logoAssetId: string;
  visible: boolean;
}

export interface SponsorView extends Sponsor {
  logoUrl: string | null;
}

/** Patrocinador visible a la pantalla d'inici de la app (RF-01). */
export interface PublicSponsor {
  name: string;
  url: string | null;
  logoUrl: string;
}

/** Límits dels fitxers en MB (guanyen a les variables d'entorn). */
export interface UploadLimits {
  catalogVideoMb: number;
  catalogImageMb: number;
  chatVideoMb: number;
  chatImageMb: number;
}

export interface BoAppSettings {
  links: AppLinks;
  sponsors: SponsorView[];
  limits: UploadLimits;
  /** Els de l'entorn, per poder-hi tornar. */
  limitDefaults: UploadLimits;
  /** Si els límits són els de l'entorn (no s'han canviat des del backoffice). */
  limitsFromEnv: boolean;
}

export interface BoAppSettingsInput {
  links?: AppLinks;
  sponsors?: Sponsor[];
  /** null torna als valors de l'entorn. */
  limits?: UploadLimits | null;
}

export interface BoRightsRequestView {
  id: string;
  type: DataRightsRequestType;
  status: 'OPEN' | 'RESOLVED';
  message: string | null;
  createdAt: string;
  user: { id: string; fullName: string; email: string; role: Role };
  resolvedAt: string | null;
  resolvedBy: PhysioRef | null;
  resolution: string | null;
}

/** Versió d'una plantilla de qüestionari (`/bo/questionnaires`, ADR-034, ADR-063). */
export interface BoQuestionnaireVersion {
  id: string;
  kind: 'POST_SESSION' | 'FINAL' | 'CUSTOM';
  version: string;
  title: I18nText;
  questions: QuestionTemplate[];
  active: boolean;
  createdAt: string;
  responses: number;
}

export interface QuestionnaireVersionInput {
  version: string;
  title: I18nText;
  questions: QuestionTemplate[];
}
