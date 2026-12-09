import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  CONSENT_DOCUMENT,
  type ConsentDecision,
  type ConsentType,
  type LegalDocumentResponse,
  type LegalDocumentSummary,
  type LegalDocumentType,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Ruta llegible de cada text legal a l'app (`/legal/terms`…). */
export const LEGAL_SLUG: Record<LegalDocumentType, string> = {
  INFORMED_CONSENT: 'informed-consent',
  TERMS: 'terms',
  PRIVACY: 'privacy',
  HEALTH_DATA: 'health-data',
};

/**
 * Textos legals vigents. L'idioma no va a la URL: l'API fa servir la capçalera `Accept-Language` que
 * l'interceptor posa amb l'idioma de la app (i, si el text no hi és, el dona en català; ADR-052).
 */
@Injectable({ providedIn: 'root' })
export class LegalService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  current(): Promise<LegalDocumentSummary[]> {
    return firstValueFrom(this.http.get<LegalDocumentSummary[]>(`${this.api}/legal`));
  }

  document(slug: string): Promise<LegalDocumentResponse> {
    return firstValueFrom(this.http.get<LegalDocumentResponse>(`${this.api}/legal/${slug}/latest`));
  }

  /** Decisions per enviar a l'API, amb el text vigent que l'usuari ha vist per a cada consentiment. */
  decisions(
    accepted: Partial<Record<ConsentType, boolean>>,
    docs: readonly LegalDocumentSummary[],
  ): ConsentDecision[] {
    return (Object.keys(accepted) as ConsentType[]).map((type) => ({
      type,
      granted: accepted[type] === true,
      documentId: docs.find((doc) => doc.type === CONSENT_DOCUMENT[type])?.id,
    }));
  }
}
