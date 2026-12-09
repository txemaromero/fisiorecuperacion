/*
 * Compte, perfil i drets de les persones (RF-12, RF-13, RGPD; ADR-053 a ADR-058).
 */
import type { ConsentType } from './legal.js';
import type { Locale } from './locale.js';
import type { PlanDecision, PlanStatus } from './plans.js';

/** Límits del perfil (RF-12): estatura en cm i pes en kg amb rangs raonables. */
export const PROFILE_LIMITS = {
  heightCm: { min: 50, max: 250 },
  weightKg: { min: 20, max: 300 },
  fullName: { max: 120 },
  usualSport: { max: 80 },
} as const;

/** `PATCH /me`: només es canvien els camps que arriben (`null` esborra els opcionals). */
export interface ProfileUpdateInput {
  fullName?: string;
  locale?: Locale;
  birthDate?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  usualSport?: string | null;
}

/** `POST /me/email`: es confirma amb un enllaç a l'email nou. */
export interface EmailChangeInput {
  email: string;
}

/** Historial de lesions (RF-13): un pla de tractament, actiu o tancat. */
export interface InjuryHistoryItem {
  planId: string;
  status: PlanStatus;
  /** Zones del cos de les fases (sense repetir). */
  zones: string[];
  /** Tractaments de les fases, en ordre. */
  treatments: string[];
  startDate: string;
  endDate: string;
  sessionsDone: number;
  sessionsTotal: number;
  decision: PlanDecision | null;
  decidedAt: string | null;
  finalQuestionnaireAnswered: boolean;
}

/** Drets que es demanen al delegat de protecció de dades (ADR-056). */
export const DataRightsRequestType = {
  OBJECTION: 'OBJECTION',
  RESTRICTION: 'RESTRICTION',
  RECTIFICATION: 'RECTIFICATION',
  OTHER: 'OTHER',
} as const;
export type DataRightsRequestType =
  (typeof DataRightsRequestType)[keyof typeof DataRightsRequestType];

export interface DataRightsRequestInput {
  type: DataRightsRequestType;
  message?: string;
}

export interface DataRightsRequestView {
  id: string;
  type: DataRightsRequestType;
  message: string | null;
  status: 'OPEN' | 'RESOLVED';
  createdAt: string;
  resolvedAt: string | null;
  /** Resposta del DPD (ADR-062). */
  resolution: string | null;
}

/** `DELETE /me`: contrasenya o, si el compte no en té (Google), la paraula de confirmació. */
export interface DeleteAccountInput {
  password?: string;
  confirmation?: string;
}

/** Paraula que cal escriure per suprimir un compte sense contrasenya. */
export const DELETE_CONFIRMATION_WORD = 'ELIMINAR';

/** Format de l'exportació de dades (`GET /me/export?format=`). */
export type DataExportFormat = 'json' | 'pdf';

/** Enllaços de la pantalla Configuració (RF-13), configurables a `AppSetting` (ADR-057). */
export interface AppLinks {
  social: { network: string; url: string }[];
  appStore: string | null;
  googlePlay: string | null;
  supportEmail: string | null;
  website: string | null;
}

/** Resum d'un menor per al tutor (RF-LEG-2, ADR-058). */
export interface WardConsentsInput {
  consents: { type: ConsentType; granted: boolean; documentId?: string }[];
}
