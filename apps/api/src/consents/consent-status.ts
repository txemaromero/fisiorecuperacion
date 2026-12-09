import {
  CONSENT_DOCUMENT,
  CONSENT_TYPES,
  type ConsentStatus,
  type ConsentsResponse,
  type ConsentType,
  isRequiredConsent,
  type LegalDocumentType,
} from '@e-rehab/shared';

/** Últim registre d'un consentiment, amb el document que es va acceptar. */
export interface LatestConsent {
  type: ConsentType;
  granted: boolean;
  createdAt: Date;
  documentId: string | null;
  documentVersion: string | null;
}

/**
 * Estat vigent dels consentiments (funció pura). Un consentiment obligatori està pendent si no s'ha donat
 * o si la versió acceptada ja no és la vigent (s'ha publicat una versió nova, RF-02). Es compara la versió
 * i no el document perquè el mateix text existeix en diversos idiomes.
 */
export function computeConsentStatus(
  latest: readonly LatestConsent[],
  currentVersions: Partial<Record<LegalDocumentType, string>>,
): ConsentsResponse {
  const byType = new Map(latest.map((consent) => [consent.type, consent]));

  const consents: ConsentStatus[] = CONSENT_TYPES.map((type) => {
    const record = byType.get(type);
    const required = isRequiredConsent(type);
    const granted = record?.granted ?? false;
    const currentVersion = currentVersions[CONSENT_DOCUMENT[type]];
    const outdated =
      required &&
      granted &&
      currentVersion !== undefined &&
      record?.documentVersion !== currentVersion;
    return {
      type,
      required,
      granted,
      version: granted ? (record?.documentVersion ?? null) : null,
      updatedAt: record?.createdAt.toISOString() ?? null,
      outdated,
    };
  });

  const pending = consents
    .filter((consent) => consent.required && (!consent.granted || consent.outdated))
    .map((consent) => consent.type);

  return { consents, pending };
}
