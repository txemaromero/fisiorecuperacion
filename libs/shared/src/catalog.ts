import type { Locale } from './locale.js';

/** Text traduïble (ADR-024). El català és obligatori; la resta, opcionals. */
export type I18nText = { ca: string } & Partial<Record<Exclude<Locale, 'ca'>, string>>;

/**
 * Regions clicables del mapa corporal de l'app (`ErBodyMap`): les úniques vàlides a `svgRegionIds`.
 * `-r`/`-l`: costat dret/esquerre de la persona.
 */
export const BODY_REGION_IDS = [
  'neck',
  'shoulder-r',
  'shoulder-l',
  'elbow-r',
  'elbow-l',
  'wrist-r',
  'wrist-l',
  'lower-back',
  'hip-r',
  'hip-l',
  'knee-r',
  'knee-l',
  'ankle-r',
  'ankle-l',
  'foot-r',
  'foot-l',
] as const;
export type BodyRegionId = (typeof BODY_REGION_IDS)[number];

export const BodyView = { FRONT: 'FRONT', BACK: 'BACK', BOTH: 'BOTH' } as const;
export type BodyView = (typeof BodyView)[keyof typeof BodyView];

/** Àmbits de cocreació (RF-BO-6): extremitats inferiors i superiors, tronc i cervicals/crani. */
export const CocreationGroup = {
  EEII: 'EEII',
  EESS: 'EESS',
  TRONC: 'TRONC',
  CERVICAL_CRANI: 'CERVICAL_CRANI',
} as const;
export type CocreationGroup = (typeof CocreationGroup)[keyof typeof CocreationGroup];

/** Flux editorial (ADR-026). */
export const ContentStatus = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  VALIDATED: 'VALIDATED',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ContentStatus = (typeof ContentStatus)[keyof typeof ContentStatus];
export const CONTENT_STATUSES: readonly ContentStatus[] = Object.values(ContentStatus);

/** Transicions permeses des de cada estat. Les regles de rol i d'autoria s'apliquen a l'API. */
export const EDITORIAL_TRANSITIONS: Readonly<Record<ContentStatus, readonly ContentStatus[]>> = {
  DRAFT: ['IN_REVIEW'],
  IN_REVIEW: ['VALIDATED', 'DRAFT'],
  VALIDATED: ['PUBLISHED', 'DRAFT'],
  PUBLISHED: ['ARCHIVED', 'DRAFT'],
  ARCHIVED: ['DRAFT'],
};

/**
 * Normalitza un text per a la cerca (ADR-025): minúscules, sense diacrítics, sense el punt volat de
 * l'ela geminada (col·lateral = collateral = col.lateral) i sense comodins de LIKE.
 */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/l[·.]l/g, 'll')
    .replace(/[%_\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Càrrega d'un exercici (RF-07). Tots els camps són opcionals. */
export interface ExerciseLoad {
  sets?: number;
  reps?: number;
  durationSec?: number;
  restSec?: number;
  /** Dies per setmana. */
  perWeek?: number;
}

export interface CatalogZone {
  id: string;
  slug: string;
  name: string;
  view: BodyView;
  svgRegionIds: string[];
  cocreationGroup: CocreationGroup;
  order: number;
  /** Tractaments publicats. */
  treatmentCount: number;
}

export interface CatalogTreatmentSummary {
  id: string;
  name: string;
  pathology: string;
  phase: number | null;
  /** Exercicis publicats. */
  exerciseCount: number;
}

/** Tractaments d'una patologia, ordenats per fase (RF-06). */
export interface CatalogTreatmentGroup {
  pathology: string;
  treatments: CatalogTreatmentSummary[];
}

export interface ZoneTreatmentsResponse {
  zone: CatalogZone;
  groups: CatalogTreatmentGroup[];
}

export interface CatalogMedia {
  /** URL de durada curta (signada). */
  url: string;
  mimeType: string;
  /** Fitxer propi (no un enllaç extern): permet desar-lo per fer servir sense connexió (ADR-047). */
  assetId?: string;
  sizeBytes?: number;
}

/** Subtítols WebVTT d'un vídeo en un idioma (ADR-083). */
export interface CatalogSubtitle extends CatalogMedia {
  locale: Locale;
}

export interface CatalogExercise {
  id: string;
  title: string;
  description: string;
  precautions: string;
  load: ExerciseLoad;
  video: CatalogMedia | null;
  /** Llicència del vídeo extern, si n'hi ha. */
  videoLicense: string | null;
  thumbnailUrl: string | null;
  /** La miniatura com a fitxer propi, per desar-la sense connexió (ADR-047). */
  thumbnail?: CatalogMedia | null;
  /** Subtítols del vídeo pujat, de tots els idiomes que en tenen (ADR-083). */
  subtitles: CatalogSubtitle[];
  tags: string[];
}

export interface CatalogTreatmentDetail {
  id: string;
  name: string;
  pathology: string;
  phase: number | null;
  description: string;
  /** Fonts i evidència (Markdown). */
  sources: string | null;
  zone: { slug: string; name: string };
  exercises: CatalogExercise[];
}

export interface CatalogSearchResponse {
  query: string;
  zones: CatalogZone[];
  treatments: (CatalogTreatmentSummary & { zone: { slug: string; name: string } })[];
  exercises: { id: string; title: string; treatments: { id: string; name: string }[] }[];
}

/** Longitud mínima d'una cerca. */
export const SEARCH_MIN_LENGTH = 2;

// ---------------------------------------------------------------------------
// Fitxers del catàleg (ADR-027)
// ---------------------------------------------------------------------------

export const MediaKind = { VIDEO: 'VIDEO', IMAGE: 'IMAGE', SUBTITLE: 'SUBTITLE' } as const;
export type MediaKind = (typeof MediaKind)[keyof typeof MediaKind];

/** Tipus admesos per a cada mena de fitxer (es comprova el tipus real pels primers bytes). */
export const ALLOWED_MEDIA_TYPES: Readonly<Record<MediaKind, readonly string[]>> = {
  VIDEO: ['video/mp4', 'video/webm'],
  IMAGE: ['image/jpeg', 'image/png', 'image/webp'],
  // Subtítols WebVTT (ADR-083): només al catàleg, mai als adjunts del xat o de la valoració.
  SUBTITLE: ['text/vtt'],
};

/** Mida màxima d'un fitxer de subtítols (fixa: un VTT de 10 minuts fa uns 20 kB). */
export const SUBTITLE_MAX_BYTES = 512 * 1024;

/** WebM no es reprodueix als iPhone amb iOS anterior al 17.4 (ADR-083): el CMS i `check` n'avisen. */
export const IOS_UNSUPPORTED_VIDEO_TYPES: readonly string[] = ['video/webm'];

/** Com s'ha de pujar el fitxer: POST multipart (S3) o PUT del cos (adaptador local). */
export interface UploadTarget {
  method: 'POST' | 'PUT';
  url: string;
  /** Camps del formulari (POST prefirmat de S3); el fitxer va l'últim, al camp `file`. */
  fields?: Record<string, string>;
  headers?: Record<string, string>;
  maxBytes: number;
  expiresAt: string;
}

export interface MediaAssetView {
  id: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  status: 'PENDING' | 'READY' | 'REJECTED';
}

export interface MediaUploadResponse {
  asset: MediaAssetView;
  upload: UploadTarget;
}

// ---------------------------------------------------------------------------
// Gestió del catàleg (backoffice, RF-BO-6): textos en tots els idiomes i estat editorial
// ---------------------------------------------------------------------------

export interface PersonRef {
  id: string;
  fullName: string;
}

export interface BoCatalogZone {
  id: string;
  slug: string;
  name: I18nText;
  svgRegionIds: string[];
  view: BodyView;
  cocreationGroup: CocreationGroup;
  order: number;
}

interface EditorialFields {
  status: ContentStatus;
  author: PersonRef;
  validatedBy: PersonRef | null;
  validatedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface BoCatalogTreatment extends EditorialFields {
  id: string;
  zoneId: string;
  pathology: I18nText;
  name: I18nText;
  description: I18nText;
  phase: number | null;
  order: number;
  sources: string | null;
  tags: string[];
  exerciseIds: string[];
}

export interface BoCatalogExercise extends EditorialFields {
  id: string;
  title: I18nText;
  description: I18nText;
  precautions: I18nText;
  defaultLoad: ExerciseLoad;
  videoAssetId: string | null;
  videoUrl: string | null;
  videoLicense: string | null;
  thumbnailAssetId: string | null;
  /** Fitxers de subtítols per idioma (ADR-083). */
  subtitles: { locale: Locale; assetId: string }[];
  tags: string[];
  /**
   * URLs signades per previsualitzar el vídeo, la miniatura i els subtítols pujats (només al detall
   * i en desar; a la llista no hi són). Null si no n'hi ha o encara no són a punt.
   */
  preview?: {
    videoUrl: string | null;
    videoMimeType: string | null;
    thumbnailUrl: string | null;
    subtitles: { locale: Locale; url: string }[];
  };
}

export interface EditorialEventView {
  id: string;
  from: ContentStatus;
  to: ContentStatus;
  actor: PersonRef;
  comment: string | null;
  at: string;
}
