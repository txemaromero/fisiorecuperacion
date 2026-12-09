import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Injectable, type Signal } from '@angular/core';
import type { AssessmentComparison, AssessmentInput, AssessmentView } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Valor de la ruta per a una valoració nova (`/pacients/:id/valoracions/nova`). */
export const NEW_ASSESSMENT = 'nova';

/** Valoracions clíniques d'un pacient (ADR-061). L'API aplica l'autorització i audita cada accés. */
@Injectable({ providedIn: 'root' })
export class BoAssessmentsApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  private base(patientId: string): string {
    return `${this.api}/bo/patients/${encodeURIComponent(patientId)}/assessments`;
  }

  /** Totes les valoracions, de la més antiga a la més recent. Sense id, no fa cap petició. */
  list(patientId: Signal<string | undefined>) {
    return httpResource<AssessmentView[]>(() => {
      const id = patientId();
      return id ? this.base(id) : undefined;
    });
  }

  /** La inicial amb l'última final (o, si no n'hi ha, l'última de seguiment). */
  comparison(patientId: Signal<string>) {
    return httpResource<AssessmentComparison>(() => `${this.base(patientId())}/compare`);
  }

  create(patientId: string, input: AssessmentInput): Promise<AssessmentView> {
    return firstValueFrom(this.http.post<AssessmentView>(this.base(patientId), input));
  }

  update(patientId: string, id: string, input: AssessmentInput): Promise<AssessmentView> {
    return firstValueFrom(
      this.http.put<AssessmentView>(`${this.base(patientId)}/${encodeURIComponent(id)}`, input),
    );
  }

  /** Només l'autor o l'administració (l'API retorna 403 si no). */
  remove(patientId: string, id: string): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>(`${this.base(patientId)}/${encodeURIComponent(id)}`),
    );
  }
}
