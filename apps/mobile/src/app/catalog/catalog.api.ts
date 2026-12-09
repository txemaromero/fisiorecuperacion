import { httpResource } from '@angular/common/http';
import { inject, Injectable, type Signal } from '@angular/core';
import {
  type CatalogSearchResponse,
  type CatalogTreatmentDetail,
  type CatalogZone,
  normalizeForSearch,
  SEARCH_MIN_LENGTH,
  type ZoneTreatmentsResponse,
} from '@e-rehab/shared';
import { API_BASE_URL } from '../core/api';
import { I18n } from '../i18n/i18n.service';

/**
 * Catàleg públic (RF-04 a RF-07). L'API respon en l'idioma de la capçalera `Accept-Language`, que hi
 * posa l'interceptor (ADR-052). Cada recurs llegeix l'idioma: si canvia, es torna a demanar.
 */
@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);

  zones() {
    return httpResource<CatalogZone[]>(() => {
      this.i18n.lang();
      return `${this.api}/catalog/zones`;
    });
  }

  zoneTreatments(slug: Signal<string>) {
    return httpResource<ZoneTreatmentsResponse>(() => {
      this.i18n.lang();
      return `${this.api}/catalog/zones/${encodeURIComponent(slug())}/treatments`;
    });
  }

  treatment(id: Signal<string>) {
    return httpResource<CatalogTreatmentDetail>(() => {
      this.i18n.lang();
      return `${this.api}/catalog/treatments/${encodeURIComponent(id())}`;
    });
  }

  /** No fa cap petició fins que hi ha prou caràcters. */
  search(query: Signal<string>) {
    return httpResource<CatalogSearchResponse>(() => {
      this.i18n.lang();
      const q = query().trim();
      return normalizeForSearch(q).length >= SEARCH_MIN_LENGTH
        ? `${this.api}/catalog/search?q=${encodeURIComponent(q)}`
        : undefined;
    });
  }
}
