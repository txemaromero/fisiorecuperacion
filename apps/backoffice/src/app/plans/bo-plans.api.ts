import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Injectable, type Signal } from '@angular/core';
import type {
  AlertView,
  BoCatalogExercise,
  BoCatalogTreatment,
  BoPlanDetail,
  CreatePlanInput,
  PlanDecision,
  PlanPhaseInput,
  PlanView,
  ResolutionAction,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Canvis d'un pla (`PATCH /bo/plans/:id`): objectiu i pausar o reprendre. */
export interface PlanUpdate {
  goal?: string;
  status?: 'ACTIVE' | 'PAUSED';
}

/** Canvis d'una fase (`PATCH /bo/plans/:id/phases/:phaseId`): el tractament no es pot canviar. */
export type PlanPhaseUpdate = Partial<Omit<PlanPhaseInput, 'treatmentId'>>;

/** Plans i alertes al backoffice (Fase 3, ADR-035). L'API aplica l'autorització per relació. */
@Injectable({ providedIn: 'root' })
export class BoPlansApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  patientPlans(patientId: Signal<string>) {
    return httpResource<PlanView[]>(
      () => `${this.api}/bo/patients/${encodeURIComponent(patientId())}/plans`,
    );
  }

  plan(id: Signal<string>) {
    return httpResource<BoPlanDetail>(() => `${this.api}/bo/plans/${encodeURIComponent(id())}`);
  }

  /** Tractaments publicats: les fases d'un pla. */
  publishedTreatments() {
    return httpResource<BoCatalogTreatment[]>(
      () => `${this.api}/bo/catalog/treatments?status=PUBLISHED`,
    );
  }

  create(input: CreatePlanInput): Promise<PlanView> {
    return firstValueFrom(this.http.post<PlanView>(`${this.api}/bo/plans`, input));
  }

  setStatus(id: string, status: 'ACTIVE' | 'PAUSED'): Promise<PlanView> {
    return firstValueFrom(this.http.patch<PlanView>(`${this.api}/bo/plans/${id}`, { status }));
  }

  /** Objectiu i estat del pla (pausar o reprendre regenera les sessions futures pendents). */
  update(id: string, input: PlanUpdate): Promise<PlanView> {
    return firstValueFrom(
      this.http.patch<PlanView>(`${this.api}/bo/plans/${encodeURIComponent(id)}`, input),
    );
  }

  /** Cronograma i càrrega d'una fase: només es regeneren les sessions futures pendents (ADR-030). */
  updatePhase(id: string, phaseId: string, input: PlanPhaseUpdate): Promise<PlanView> {
    return firstValueFrom(
      this.http.patch<PlanView>(
        `${this.api}/bo/plans/${encodeURIComponent(id)}/phases/${encodeURIComponent(phaseId)}`,
        input,
      ),
    );
  }

  /** Tractament del catàleg (amb els ids dels exercicis, en ordre). */
  treatment(id: string): Promise<BoCatalogTreatment> {
    return firstValueFrom(
      this.http.get<BoCatalogTreatment>(
        `${this.api}/bo/catalog/treatments/${encodeURIComponent(id)}`,
      ),
    );
  }

  /**
   * Exercicis d'un tractament (de qualsevol estat), en ordre, amb la càrrega per defecte del catàleg.
   * El pacient només veu els publicats (PatientSessionsService): la resta els filtra qui els fa servir.
   */
  async treatmentExercises(treatmentId: string): Promise<BoCatalogExercise[]> {
    const treatment = await this.treatment(treatmentId);
    const exercises = await Promise.all(
      treatment.exerciseIds.map((exerciseId) =>
        firstValueFrom(
          this.http.get<BoCatalogExercise>(
            `${this.api}/bo/catalog/exercises/${encodeURIComponent(exerciseId)}`,
          ),
        ),
      ),
    );
    return exercises;
  }

  advance(id: string): Promise<PlanView> {
    return firstValueFrom(this.http.post<PlanView>(`${this.api}/bo/plans/${id}/advance`, {}));
  }

  decide(id: string, decision: PlanDecision, note?: string): Promise<PlanView> {
    return firstValueFrom(
      this.http.post<PlanView>(`${this.api}/bo/plans/${id}/decision`, { decision, note }),
    );
  }

  alerts(status: Signal<'OPEN' | 'RESOLVED'>) {
    return httpResource<AlertView[]>(() => `${this.api}/bo/alerts?status=${status()}`);
  }

  resolve(id: string, action: ResolutionAction, note?: string): Promise<AlertView> {
    return firstValueFrom(
      this.http.post<AlertView>(`${this.api}/bo/alerts/${id}/resolve`, { action, note }),
    );
  }
}
