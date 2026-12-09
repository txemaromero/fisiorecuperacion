import { HttpClient } from '@angular/common/http';
import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import type {
  ProposeTeleconsultationInput,
  ScheduleTeleconsultationInput,
  TeleconsultationOutcomeInput,
  TeleconsultationStatus,
  TeleconsultationView,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';

/** Agenda de tele-consultes al backoffice (RF-BO-4). */
@Injectable({ providedIn: 'root' })
export class BoTeleApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  /** Peticions per confirmar (per a la navegació). */
  readonly pending = signal(0);

  constructor() {
    // En iniciar sessió un professional, es compten les peticions per confirmar.
    const auth = inject(AuthStore);
    effect(() => {
      const staff = auth.user() && auth.hasRole('PHYSIO', 'ADMIN');
      untracked(() => {
        if (staff) void this.list().catch(() => undefined);
        else this.pending.set(0);
      });
    });
  }

  async list(status?: TeleconsultationStatus): Promise<TeleconsultationView[]> {
    const query = status ? `?status=${status}` : '';
    const list = await firstValueFrom(
      this.http.get<TeleconsultationView[]>(`${this.api}/bo/teleconsultations${query}`),
    );
    if (!status) this.pending.set(list.filter((c) => c.status === 'REQUESTED').length);
    return list;
  }

  forPatient(patientId: string): Promise<TeleconsultationView[]> {
    return firstValueFrom(
      this.http.get<TeleconsultationView[]>(
        `${this.api}/bo/patients/${encodeURIComponent(patientId)}/teleconsultations`,
      ),
    );
  }

  propose(input: ProposeTeleconsultationInput): Promise<TeleconsultationView> {
    return firstValueFrom(
      this.http.post<TeleconsultationView>(`${this.api}/bo/teleconsultations`, input),
    );
  }

  schedule(id: string, input: ScheduleTeleconsultationInput): Promise<TeleconsultationView> {
    return firstValueFrom(
      this.http.post<TeleconsultationView>(
        `${this.api}/bo/teleconsultations/${id}/schedule`,
        input,
      ),
    );
  }

  cancel(id: string, reason?: string): Promise<TeleconsultationView> {
    return firstValueFrom(
      this.http.post<TeleconsultationView>(`${this.api}/bo/teleconsultations/${id}/cancel`, {
        reason,
      }),
    );
  }

  outcome(id: string, input: TeleconsultationOutcomeInput): Promise<TeleconsultationView> {
    return firstValueFrom(
      this.http.post<TeleconsultationView>(`${this.api}/bo/teleconsultations/${id}/outcome`, input),
    );
  }
}
