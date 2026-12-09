import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type {
  AppLinks,
  ConsentDecision,
  ConsentsResponse,
  DataExportFormat,
  DataRightsRequestInput,
  DataRightsRequestView,
  DeleteAccountInput,
  InjuryHistoryItem,
  MediaUploadResponse,
  MeResponse,
  MeSummary,
  ProfileUpdateInput,
  PublicConfig,
  TeleconsultationView,
  WardSummary,
} from '@e-rehab/shared';
import { firstValueFrom, tap } from 'rxjs';
import { AnalyticsConsent } from '../analytics/analytics-consent';
import { API_BASE_URL } from '../core/api';
import { uploadFile } from '../core/upload';

/** Compte, perfil, drets i menors a càrrec (RF-12, RF-13, RGPD; ADR-053 a ADR-058). */
@Injectable({ providedIn: 'root' })
export class AccountApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly analytics = inject(AnalyticsConsent);
  private readonly linksSignal = signal<AppLinks | null>(null);
  /** Enllaços de la app (`/config`): xarxes, botigues, suport i web. */
  readonly links = this.linksSignal.asReadonly();

  async loadLinks(): Promise<void> {
    try {
      const config = await firstValueFrom(this.http.get<PublicConfig>(`${this.api}/config`));
      this.linksSignal.set(config.links);
    } catch {
      // Sense connexió: sense enllaços.
    }
  }

  update(input: ProfileUpdateInput): Promise<MeResponse> {
    return firstValueFrom(this.http.patch<MeResponse>(`${this.api}/me`, input));
  }

  changeEmail(email: string): Promise<MeResponse> {
    return firstValueFrom(this.http.post<MeResponse>(`${this.api}/me/email`, { email }));
  }

  cancelEmailChange(): Promise<MeResponse> {
    return firstValueFrom(this.http.delete<MeResponse>(`${this.api}/me/email`));
  }

  confirmEmailChange(token: string): Promise<{ email: string }> {
    return firstValueFrom(
      this.http.post<{ email: string }>(`${this.api}/auth/email-change/confirm`, { token }),
    );
  }

  /** Foto de perfil: es demana la pujada, es puja el fitxer i es confirma (ADR-027). */
  async uploadPhoto(file: File): Promise<MeResponse> {
    const requested = await firstValueFrom(
      this.http.post<MediaUploadResponse>(`${this.api}/me/photo`, {
        kind: 'IMAGE',
        mimeType: file.type,
        sizeBytes: file.size,
      }),
    );
    await uploadFile(requested.upload, file);
    return firstValueFrom(
      this.http.post<MeResponse>(`${this.api}/me/photo/${requested.asset.id}/complete`, {}),
    );
  }

  deletePhoto(): Promise<MeResponse> {
    return firstValueFrom(this.http.delete<MeResponse>(`${this.api}/me/photo`));
  }

  history(): Promise<InjuryHistoryItem[]> {
    return firstValueFrom(this.http.get<InjuryHistoryItem[]>(`${this.api}/me/history`));
  }

  exportData(format: DataExportFormat, wardId?: string): Promise<Blob> {
    const base = wardId ? `${this.api}/me/wards/${wardId}/export` : `${this.api}/me/export`;
    return firstValueFrom(this.http.get(`${base}?format=${format}`, { responseType: 'blob' }));
  }

  deleteAccount(input: DeleteAccountInput): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.api}/me`, { body: input }));
  }

  // Els consentiments propis informen l'analítica (ADR-073): si es revoca `ANALYTICS`, deixa de comptar.
  consents(): Promise<ConsentsResponse> {
    return firstValueFrom(
      this.http
        .get<ConsentsResponse>(`${this.api}/me/consents`)
        .pipe(tap((response) => this.analytics.report(response))),
    );
  }

  updateConsents(consents: ConsentDecision[]): Promise<ConsentsResponse> {
    return firstValueFrom(
      this.http
        .post<ConsentsResponse>(`${this.api}/me/consents`, { consents })
        .pipe(tap((response) => this.analytics.report(response))),
    );
  }

  rightsRequests(): Promise<DataRightsRequestView[]> {
    return firstValueFrom(this.http.get<DataRightsRequestView[]>(`${this.api}/me/rights-requests`));
  }

  createRightsRequest(input: DataRightsRequestInput): Promise<DataRightsRequestView> {
    return firstValueFrom(
      this.http.post<DataRightsRequestView>(`${this.api}/me/rights-requests`, input),
    );
  }

  wards(): Promise<WardSummary[]> {
    return firstValueFrom(this.http.get<WardSummary[]>(`${this.api}/me/wards`));
  }

  wardConsents(id: string): Promise<ConsentsResponse> {
    return firstValueFrom(this.http.get<ConsentsResponse>(`${this.api}/me/wards/${id}/consents`));
  }

  updateWardConsents(id: string, consents: ConsentDecision[]): Promise<ConsentsResponse> {
    return firstValueFrom(
      this.http.post<ConsentsResponse>(`${this.api}/me/wards/${id}/consents`, { consents }),
    );
  }

  wardSummary(id: string): Promise<MeSummary> {
    return firstValueFrom(this.http.get<MeSummary>(`${this.api}/me/wards/${id}/summary`));
  }

  wardTeleconsultations(id: string): Promise<TeleconsultationView[]> {
    return firstValueFrom(
      this.http.get<TeleconsultationView[]>(`${this.api}/me/wards/${id}/teleconsultations`),
    );
  }

  deleteWard(id: string, input: DeleteAccountInput): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.api}/me/wards/${id}`, { body: input }));
  }
}
