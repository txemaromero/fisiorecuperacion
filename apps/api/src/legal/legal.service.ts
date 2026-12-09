import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_LOCALE,
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentResponse,
  type LegalDocumentSummary,
  type LegalDocumentType,
  type Locale,
} from '@e-rehab/shared';
import type { Env } from '../config/env';
import type { LegalDocument, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Marcadors de les dades del responsable que encara no s'han configurat, en l'idioma del text (abans
 * sortien en català també en els textos en castellà i en anglès).
 */
export const UNSET_LEGAL_FIELDS: Readonly<Record<Locale, { ENTITAT: string; ADREÇA: string }>> = {
  ca: { ENTITAT: '[Entitat responsable]', ADREÇA: "[Adreça de l'entitat]" },
  es: { ENTITAT: '[Entidad responsable]', ADREÇA: '[Dirección de la entidad]' },
  en: { ENTITAT: '[Responsible entity]', ADREÇA: '[Address of the entity]' },
};

/** Substitueix els placeholders dels textos legals per les dades del responsable (RF-14). */
export function renderLegalBody(body: string, values: Record<string, string>): string {
  return body.replace(
    /\{\{\s*([A-ZÀ-Ú_Ç]+)\s*\}\}/gu,
    (match, key: string) => values[key] ?? match,
  );
}

export function toSummary(doc: LegalDocument): LegalDocumentSummary {
  return {
    id: doc.id,
    type: doc.type,
    version: doc.version,
    locale: doc.locale,
    title: doc.title,
    publishedAt: doc.publishedAt.toISOString(),
  };
}

@Injectable()
export class LegalService {
  private readonly entity: string | undefined;
  private readonly address: string | undefined;
  private readonly dpoEmail: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.entity = config.get('LEGAL_ENTITY', { infer: true });
    this.address = config.get('LEGAL_ADDRESS', { infer: true });
    this.dpoEmail = config.get('LEGAL_DPO_EMAIL', { infer: true });
  }

  /** Les dades del responsable o, si no s'han configurat, el marcador en l'idioma del text. */
  private placeholders(locale: Locale): Record<string, string> {
    return {
      ENTITAT: this.entity ?? UNSET_LEGAL_FIELDS[locale].ENTITAT,
      ADREÇA: this.address ?? UNSET_LEGAL_FIELDS[locale].ADREÇA,
      EMAIL_DPD: this.dpoEmail,
    };
  }

  /** Versió vigent d'un text: la publicada més recentment en l'idioma demanat o, si no n'hi ha, en català. */
  async findCurrent(
    type: LegalDocumentType,
    locale: Locale = DEFAULT_LOCALE,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<LegalDocument | null> {
    const where = { type, publishedAt: { lte: new Date() } };
    const orderBy = { publishedAt: 'desc' } as const;
    return (
      (await tx.legalDocument.findFirst({ where: { ...where, locale }, orderBy })) ??
      (locale === DEFAULT_LOCALE
        ? null
        : tx.legalDocument.findFirst({ where: { ...where, locale: DEFAULT_LOCALE }, orderBy }))
    );
  }

  /** Textos vigents de tots els tipus (sense el cos), per al formulari de registre. */
  async listCurrent(locale: Locale = DEFAULT_LOCALE): Promise<LegalDocumentSummary[]> {
    const docs = await Promise.all(
      LEGAL_DOCUMENT_TYPES.map((type) => this.findCurrent(type, locale)),
    );
    return docs.filter((doc): doc is LegalDocument => doc !== null).map(toSummary);
  }

  async getCurrent(
    type: LegalDocumentType,
    locale?: Locale,
  ): Promise<LegalDocumentResponse | null> {
    const doc = await this.findCurrent(type, locale);
    return (
      doc && {
        ...toSummary(doc),
        body: renderLegalBody(doc.body, this.placeholders(doc.locale)),
      }
    );
  }

  /** Publica una versió nova d'un text: els usuaris l'hauran de tornar a acceptar (RF-02). */
  publish(
    input: {
      type: LegalDocumentType;
      version: string;
      locale: Locale;
      title: string;
      body: string;
      publishedAt?: Date;
    },
    createdById: string,
  ): Promise<LegalDocument> {
    return this.prisma.legalDocument.create({ data: { ...input, createdById } });
  }
}
