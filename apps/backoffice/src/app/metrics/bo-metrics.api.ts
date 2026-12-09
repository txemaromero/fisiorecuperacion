import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { BoMetrics } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import type { Period } from './metrics-format';

/** Mètriques del backoffice (RF-BO-8, ADR-064). Sense període, l'API fa servir els últims 30 dies. */
@Injectable({ providedIn: 'root' })
export class BoMetricsApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  get(period?: Period): Promise<BoMetrics> {
    const params = period ? new HttpParams({ fromObject: { ...period } }) : undefined;
    return firstValueFrom(this.http.get<BoMetrics>(`${this.api}/bo/metrics`, { params }));
  }
}
