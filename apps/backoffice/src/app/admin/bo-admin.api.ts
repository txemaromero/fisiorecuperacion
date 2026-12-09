import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type {
  AuditEntryView,
  BoAppSettings,
  BoAppSettingsInput,
  BoPatientSummary,
  BoRightsRequestView,
  BoUserView,
  CreateProfessionalInput,
  I18nText,
  LegalDocumentResponse,
  LegalDocumentSummary,
  LegalDocumentType,
  Locale,
  ProfessionalRole,
  QuickReplyView,
  Role,
  UserStatus,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

export interface UsersFilter {
  role?: Role | null;
  status?: UserStatus | null;
  q?: string | null;
}

/** Cos de `POST /bo/legal` (`PublishLegalDto` de l'API). */
export interface LegalPublishInput {
  type: LegalDocumentType;
  version: string;
  locale: Locale;
  title: string;
  body: string;
  /** ISO; sense data, entra en vigor ara. */
  publishedAt?: string;
}

/** Cos de `POST/PUT /bo/quick-replies/shared` (`SharedQuickReplyDto`, ADR-084). */
export interface SharedQuickReplyInput {
  title: I18nText;
  body: I18nText;
}

/** Filtres de `GET /bo/audit` (dates en ISO). */
export interface AuditQuery {
  actorId?: string;
  subjectUserId?: string;
  action?: string;
  after?: string;
  before?: string;
  limit?: number;
}

/** Paràmetres de consulta sense els buits. */
function params(values: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => [key, String(value)]),
  );
}

/** Administració (RF-BO-7, ADR-062): usuaris, ajustos, textos legals, auditoria i drets. */
@Injectable({ providedIn: 'root' })
export class BoAdminApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  users(filter: UsersFilter = {}): Promise<BoUserView[]> {
    return firstValueFrom(
      this.http.get<BoUserView[]>(`${this.api}/bo/users`, { params: params(filter) }),
    );
  }

  createProfessional(input: CreateProfessionalInput): Promise<BoUserView> {
    return firstValueFrom(this.http.post<BoUserView>(`${this.api}/bo/users`, input));
  }

  changeRole(id: string, role: ProfessionalRole): Promise<BoUserView> {
    return firstValueFrom(this.http.put<BoUserView>(`${this.api}/bo/users/${id}/role`, { role }));
  }

  block(id: string): Promise<BoUserView> {
    return firstValueFrom(this.http.post<BoUserView>(`${this.api}/bo/users/${id}/block`, {}));
  }

  unblock(id: string): Promise<BoUserView> {
    return firstValueFrom(this.http.post<BoUserView>(`${this.api}/bo/users/${id}/unblock`, {}));
  }

  resetTotp(id: string): Promise<BoUserView> {
    return firstValueFrom(this.http.post<BoUserView>(`${this.api}/bo/users/${id}/reset-totp`, {}));
  }

  settings(): Promise<BoAppSettings> {
    return firstValueFrom(this.http.get<BoAppSettings>(`${this.api}/bo/settings/app`));
  }

  saveSettings(input: BoAppSettingsInput): Promise<BoAppSettings> {
    return firstValueFrom(this.http.put<BoAppSettings>(`${this.api}/bo/settings/app`, input));
  }

  legalVersions(): Promise<LegalDocumentSummary[]> {
    return firstValueFrom(this.http.get<LegalDocumentSummary[]>(`${this.api}/bo/legal`));
  }

  legalVersion(id: string): Promise<LegalDocumentResponse> {
    return firstValueFrom(this.http.get<LegalDocumentResponse>(`${this.api}/bo/legal/${id}`));
  }

  publishLegal(input: LegalPublishInput): Promise<LegalDocumentSummary> {
    return firstValueFrom(this.http.post<LegalDocumentSummary>(`${this.api}/bo/legal`, input));
  }

  audit(query: AuditQuery): Promise<AuditEntryView[]> {
    return firstValueFrom(
      this.http.get<AuditEntryView[]>(`${this.api}/bo/audit`, { params: params(query) }),
    );
  }

  patients(): Promise<BoPatientSummary[]> {
    return firstValueFrom(this.http.get<BoPatientSummary[]>(`${this.api}/bo/patients`));
  }

  /** Assigna (o canvia) el fisioterapeuta responsable d'un pacient: l'anterior en perd l'accés. */
  assignPhysio(patientId: string, physioId: string): Promise<BoPatientSummary> {
    return firstValueFrom(
      this.http.put<BoPatientSummary>(
        `${this.api}/bo/patients/${encodeURIComponent(patientId)}/physio`,
        { physioId },
      ),
    );
  }

  rightsRequests(status?: 'OPEN' | 'RESOLVED'): Promise<BoRightsRequestView[]> {
    return firstValueFrom(
      this.http.get<BoRightsRequestView[]>(`${this.api}/bo/rights-requests`, {
        params: params({ status }),
      }),
    );
  }

  resolveRights(id: string, resolution: string): Promise<void> {
    return firstValueFrom(
      this.http.post<void>(`${this.api}/bo/rights-requests/${id}/resolve`, { resolution }),
    );
  }

  /** Respostes ràpides compartides (ADR-084): l'API també torna les pròpies, que aquí no es mostren. */
  async sharedQuickReplies(): Promise<QuickReplyView[]> {
    const replies = await firstValueFrom(
      this.http.get<QuickReplyView[]>(`${this.api}/bo/quick-replies`),
    );
    return replies.filter((reply) => reply.shared);
  }

  createSharedQuickReply(input: SharedQuickReplyInput): Promise<QuickReplyView> {
    return firstValueFrom(
      this.http.post<QuickReplyView>(`${this.api}/bo/quick-replies/shared`, input),
    );
  }

  updateSharedQuickReply(id: string, input: SharedQuickReplyInput): Promise<QuickReplyView> {
    return firstValueFrom(
      this.http.put<QuickReplyView>(`${this.api}/bo/quick-replies/shared/${id}`, input),
    );
  }

  deleteQuickReply(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.api}/bo/quick-replies/${id}`));
  }
}
