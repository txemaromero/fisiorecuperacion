import type { Locale } from './locale.js';

/** Textos legals versionats (RF-14). Mateixos valors que l'enum `LegalDocumentType` de Prisma. */
export const LegalDocumentType = {
  INFORMED_CONSENT: 'INFORMED_CONSENT',
  TERMS: 'TERMS',
  PRIVACY: 'PRIVACY',
  HEALTH_DATA: 'HEALTH_DATA',
} as const;
export type LegalDocumentType = (typeof LegalDocumentType)[keyof typeof LegalDocumentType];

export const LEGAL_DOCUMENT_TYPES: readonly LegalDocumentType[] = Object.values(LegalDocumentType);

/** Consentiments del registre (RF-02). Mateixos valors que l'enum `ConsentType` de Prisma. */
export const ConsentType = {
  INFORMED: 'INFORMED',
  TERMS: 'TERMS',
  PRIVACY: 'PRIVACY',
  HEALTH_DATA: 'HEALTH_DATA',
  ANALYTICS: 'ANALYTICS',
  MARKETING: 'MARKETING',
} as const;
export type ConsentType = (typeof ConsentType)[keyof typeof ConsentType];

export const CONSENT_TYPES: readonly ConsentType[] = Object.values(ConsentType);

/** Sense aquests quatre no es pot crear el compte. */
export const REQUIRED_CONSENTS: readonly ConsentType[] = [
  ConsentType.INFORMED,
  ConsentType.TERMS,
  ConsentType.PRIVACY,
  ConsentType.HEALTH_DATA,
];

export const OPTIONAL_CONSENTS: readonly ConsentType[] = [
  ConsentType.ANALYTICS,
  ConsentType.MARKETING,
];

/** Document que l'usuari accepta amb cada consentiment (els opcionals es regeixen per la política de privacitat). */
export const CONSENT_DOCUMENT: Readonly<Record<ConsentType, LegalDocumentType>> = {
  INFORMED: LegalDocumentType.INFORMED_CONSENT,
  TERMS: LegalDocumentType.TERMS,
  PRIVACY: LegalDocumentType.PRIVACY,
  HEALTH_DATA: LegalDocumentType.HEALTH_DATA,
  ANALYTICS: LegalDocumentType.PRIVACY,
  MARKETING: LegalDocumentType.PRIVACY,
};

export function isRequiredConsent(type: ConsentType): boolean {
  return REQUIRED_CONSENTS.includes(type);
}

/** Resum d'un text legal vigent (sense el cos), per al formulari de registre. */
export interface LegalDocumentSummary {
  id: string;
  type: LegalDocumentType;
  version: string;
  locale: Locale;
  title: string;
  publishedAt: string;
}

export interface LegalDocumentResponse extends LegalDocumentSummary {
  /** Markdown amb les dades del responsable ja substituïdes. */
  body: string;
}

/** Decisió de l'usuari sobre un consentiment. */
export interface ConsentDecision {
  type: ConsentType;
  granted: boolean;
  /** Text que l'usuari ha vist (obligatori per als consentiments obligatoris). */
  documentId?: string;
}

/** Estat vigent d'un consentiment a `GET /me/consents`. */
export interface ConsentStatus {
  type: ConsentType;
  required: boolean;
  granted: boolean;
  /** Versió acceptada (o null si mai no s'ha donat). */
  version: string | null;
  updatedAt: string | null;
  /** Cert si hi ha una versió nova del text que encara no s'ha acceptat. */
  outdated: boolean;
}

export interface ConsentsResponse {
  consents: ConsentStatus[];
  /** Consentiments obligatoris que cal (tornar a) acceptar abans de continuar. */
  pending: ConsentType[];
}
