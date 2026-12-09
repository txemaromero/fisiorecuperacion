import {
  BODY_REGION_IDS,
  BodyView,
  CocreationGroup,
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentType,
  type Locale,
  QUICK_REPLY_BODY_MAX,
  QUICK_REPLY_TITLE_MAX,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { z } from 'zod';

/**
 * Paquet de contingut (ADR-079): el catàleg publicat, els textos legals, el qüestionari final i les
 * respostes ràpides compartides d'un entorn, per carregar-los en un altre (preproducció → producció).
 * És una carpeta amb `manifest.json` i els fitxers a `media/<clau>`. Els límits són els dels DTO del
 * backoffice: un paquet no pot dur res que el CMS no acceptaria.
 */
export const CONTENT_FORMAT = 'e-rehab-content';
export const CONTENT_FORMAT_VERSION = 1;
export const MANIFEST_FILE = 'manifest.json';
export const MEDIA_DIR = 'media';

const text = (max: number) =>
  z.object({
    ca: z.string().trim().min(1).max(max),
    es: z.string().max(max).optional(),
    en: z.string().max(max).optional(),
  });
const shortText = text(200);
const longText = z.object({
  ca: z.string().max(10_000),
  es: z.string().max(10_000).optional(),
  en: z.string().max(10_000).optional(),
});
const tags = z.array(z.string().trim().min(1).max(40)).max(20);
/**
 * Text d'una resposta ràpida compartida (ADR-084): `{ ca, es?, en? }` amb els límits del DTO. Els
 * paquets anteriors hi porten un text pla, que és el català: es continuen acceptant.
 */
const quickReplyText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? { ca: value } : value),
    z.object({
      ca: z.string().trim().min(1).max(max),
      es: z.string().trim().max(max).optional(),
      en: z.string().trim().max(max).optional(),
    }),
  );
/** Les mateixes claus que accepta l'emmagatzematge local (`local-storage.ts`). */
const mediaKey = z.string().regex(/^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]+$/);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const locale = z.enum(SUPPORTED_LOCALES as unknown as [Locale, ...Locale[]]);

export const contentManifestSchema = z.object({
  format: z.literal(CONTENT_FORMAT),
  version: z.literal(CONTENT_FORMAT_VERSION),
  exportedAt: z.iso.datetime(),
  zones: z.array(
    z.object({
      slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
      name: shortText,
      svgRegionIds: z.array(z.enum(BODY_REGION_IDS)).max(20),
      view: z.enum(Object.values(BodyView) as [BodyView, ...BodyView[]]),
      cocreationGroup: z.enum(
        Object.values(CocreationGroup) as [CocreationGroup, ...CocreationGroup[]],
      ),
      order: int(0, 10_000),
    }),
  ),
  exercises: z.array(
    z.object({
      id: z.uuid(),
      title: shortText,
      description: longText,
      precautions: longText,
      defaultLoad: z.object({
        sets: int(1, 20).optional(),
        reps: int(1, 200).optional(),
        durationSec: int(1, 3600).optional(),
        restSec: int(0, 600).optional(),
        perWeek: int(1, 7).optional(),
      }),
      tags,
      video: mediaKey.nullable(),
      thumbnail: mediaKey.nullable(),
      videoUrl: z.url({ protocol: /^https$/ }).nullable(),
      videoLicense: z.string().max(500).nullable(),
      /** Subtítols per idioma (ADR-083). Els paquets d'abans no en porten. */
      subtitles: z
        .array(z.object({ locale, file: mediaKey }))
        .max(SUPPORTED_LOCALES.length)
        .default([]),
    }),
  ),
  treatments: z.array(
    z.object({
      id: z.uuid(),
      zone: z.string(),
      pathology: shortText,
      name: shortText,
      description: longText,
      phase: int(1, 10).nullable(),
      order: int(0, 10_000),
      sources: z.string().max(20_000).nullable(),
      tags,
      /** Ids dels exercicis, en ordre (com a molt 50, com al CMS). */
      exercises: z.array(z.uuid()).min(1).max(50),
    }),
  ),
  media: z.array(
    z.object({
      key: mediaKey,
      kind: z.enum(['VIDEO', 'IMAGE', 'SUBTITLE']),
      mimeType: z.string().min(3).max(100),
      sizeBytes: z.number().int().positive(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    }),
  ),
  legal: z.array(
    z.object({
      type: z.enum(LEGAL_DOCUMENT_TYPES as [LegalDocumentType, ...LegalDocumentType[]]),
      version: z.string().regex(/^\d+\.\d+(\.\d+)?$/),
      locale,
      title: z.string().trim().min(1).max(200),
      body: z.string().min(1).max(200_000),
    }),
  ),
  questionnaire: z
    .object({
      version: z.string().min(1).max(20),
      title: shortText,
      questions: z.array(z.record(z.string(), z.unknown())).min(1).max(40),
    })
    .nullable(),
  quickReplies: z.array(
    z.object({
      title: quickReplyText(QUICK_REPLY_TITLE_MAX),
      body: quickReplyText(QUICK_REPLY_BODY_MAX),
    }),
  ),
});

export type ContentManifest = z.infer<typeof contentManifestSchema>;
export type ManifestExercise = ContentManifest['exercises'][number];
export type ManifestTreatment = ContentManifest['treatments'][number];
export type ManifestMedia = ContentManifest['media'][number];
