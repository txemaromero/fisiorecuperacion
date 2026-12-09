import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  CONSENT_DOCUMENT,
  type ConsentDecision,
  type ConsentsResponse,
  type ConsentType,
  isRequiredConsent,
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentType,
  type Locale,
  REQUIRED_CONSENTS,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Prisma } from '../generated/prisma/client';
import { LegalService } from '../legal/legal.service';
import { PrismaService } from '../prisma/prisma.service';
import { computeConsentStatus, type LatestConsent } from './consent-status';

/** Decisió validada, a punt per desar. */
export interface ResolvedConsent {
  type: ConsentType;
  granted: boolean;
  documentId: string;
}

@Injectable()
export class ConsentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legal: LegalService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Valida les decisions de l'usuari. Els consentiments obligatoris que es donen han de referir-se a la
   * versió vigent del text; amb `requireAll` (registre), a més, s'han de donar tots.
   */
  async resolve(
    decisions: readonly ConsentDecision[],
    locale: Locale,
    { requireAll }: { requireAll: boolean },
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<ResolvedConsent[]> {
    const types = decisions.map((decision) => decision.type);
    if (new Set(types).size !== types.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: 'Consentiment duplicat',
        es: 'Consentimiento duplicado',
        en: 'Duplicate consent',
      });
    }

    if (requireAll) {
      const missing = REQUIRED_CONSENTS.filter(
        (type) => !decisions.some((decision) => decision.type === type && decision.granted),
      );
      if (missing.length > 0) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ApiErrorCode.CONSENT_REQUIRED,
          {
            ca: 'Cal acceptar els consentiments obligatoris',
            es: 'Tienes que aceptar los consentimientos obligatorios',
            en: 'You need to accept the required consents',
          },
          { missing },
        );
      }
    }

    const current = new Map<LegalDocumentType, { id: string; version: string }>();
    for (const docType of LEGAL_DOCUMENT_TYPES) {
      const doc = await this.legal.findCurrent(docType, locale, tx);
      if (doc) current.set(docType, doc);
    }

    const resolved: ResolvedConsent[] = [];
    for (const decision of decisions) {
      const docType = CONSENT_DOCUMENT[decision.type];
      const currentDoc = current.get(docType);
      if (!currentDoc) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONSENT_OUTDATED, {
          ca: `No hi ha cap versió publicada de ${docType}`,
          es: `No hay ninguna versión publicada de ${docType}`,
          en: `There is no published version of ${docType}`,
        });
      }

      // Per donar un consentiment obligatori cal haver vist (i enviar) la versió vigent del text.
      if (isRequiredConsent(decision.type) && decision.granted) {
        const accepted = decision.documentId
          ? await tx.legalDocument.findUnique({ where: { id: decision.documentId } })
          : null;
        if (!accepted || accepted.type !== docType || accepted.version !== currentDoc.version) {
          throw new ApiException(
            HttpStatus.CONFLICT,
            ApiErrorCode.CONSENT_OUTDATED,
            {
              ca: 'El text acceptat no és la versió vigent',
              es: 'El texto aceptado no es la versión vigente',
              en: 'The accepted text is not the current version',
            },
            { type: decision.type, currentVersion: currentDoc.version },
          );
        }
        resolved.push({ type: decision.type, granted: true, documentId: accepted.id });
      } else {
        resolved.push({
          type: decision.type,
          granted: decision.granted,
          documentId: currentDoc.id,
        });
      }
    }
    return resolved;
  }

  /** Desa les decisions (registre de només inserció). `grantedById` és el tutor si actua en nom d'un menor. */
  async record(
    userId: string,
    grantedById: string,
    consents: readonly ResolvedConsent[],
    ctx: RequestContext,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    if (consents.length === 0) return;
    await tx.consent.createMany({
      data: consents.map((consent) => ({
        userId,
        grantedById,
        type: consent.type,
        granted: consent.granted,
        documentId: consent.documentId,
        ip: ctx.ip,
        deviceId: ctx.deviceId,
        userAgent: ctx.userAgent,
      })),
    });
  }

  async latest(
    userId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<LatestConsent[]> {
    const rows = await tx.consent.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { document: { select: { version: true } } },
    });
    const seen = new Set<ConsentType>();
    const latest: LatestConsent[] = [];
    for (const row of rows) {
      if (seen.has(row.type)) continue;
      seen.add(row.type);
      latest.push({
        type: row.type,
        granted: row.granted,
        createdAt: row.createdAt,
        documentId: row.documentId,
        documentVersion: row.document?.version ?? null,
      });
    }
    return latest;
  }

  async status(
    userId: string,
    locale: Locale,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<ConsentsResponse> {
    const currentVersions: Partial<Record<LegalDocumentType, string>> = {};
    for (const docType of LEGAL_DOCUMENT_TYPES) {
      const doc = await this.legal.findCurrent(docType, locale, tx);
      if (doc) currentVersions[docType] = doc.version;
    }
    return computeConsentStatus(await this.latest(userId, tx), currentVersions);
  }

  /** Accepta, torna a acceptar o revoca consentiments des de l'app (RF-02, RF-13). */
  async update(
    userId: string,
    actorId: string,
    locale: Locale,
    decisions: readonly ConsentDecision[],
    ctx: RequestContext,
  ): Promise<ConsentsResponse> {
    return this.prisma.$transaction(async (tx) => {
      const resolved = await this.resolve(decisions, locale, { requireAll: false }, tx);
      await this.record(userId, actorId, resolved, ctx, tx);
      // Sense el consentiment de l'analítica, se n'esborren les dades recollides (ADR-073).
      if (resolved.some(({ type, granted }) => type === 'ANALYTICS' && !granted)) {
        await tx.screenVisit.deleteMany({ where: { userId } });
      }
      await this.audit.record(
        {
          actorId,
          action: 'consent.update',
          entity: 'Consent',
          subjectUserId: userId,
          ip: ctx.ip,
          metadata: resolved.map(({ type, granted }) => ({ type, granted })),
        },
        tx,
      );
      return this.status(userId, locale, tx);
    });
  }
}
