import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type { RequestTeleconsultationInput, TeleconsultationView } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Tele-consultes del pacient (RF-11). */
@Injectable({ providedIn: 'root' })
export class TeleApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly version = signal(0);
  /** Canvia en demanar-ne o cancel·lar-ne una (p. ex., per reprogramar els recordatoris). */
  readonly changes = this.version.asReadonly();

  list(): Promise<TeleconsultationView[]> {
    return firstValueFrom(this.http.get<TeleconsultationView[]>(`${this.api}/teleconsultations`));
  }

  async request(input: RequestTeleconsultationInput): Promise<TeleconsultationView> {
    const created = await firstValueFrom(
      this.http.post<TeleconsultationView>(`${this.api}/teleconsultations`, input),
    );
    this.version.update((v) => v + 1);
    return created;
  }

  async cancel(id: string, reason?: string): Promise<TeleconsultationView> {
    const cancelled = await firstValueFrom(
      this.http.post<TeleconsultationView>(`${this.api}/teleconsultations/${id}/cancel`, {
        reason,
      }),
    );
    this.version.update((v) => v + 1);
    return cancelled;
  }
}
