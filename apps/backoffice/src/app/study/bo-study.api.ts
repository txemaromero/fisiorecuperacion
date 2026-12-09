import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { StudyGroup, StudySettings, StudyStatus } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { todayLocal } from '../plans/plan-labels';
import { filenameFromDisposition } from './study-helpers';

export type ExportFormat = 'csv' | 'json';

/** Mode estudi i exportació seudonimitzada (RF-BO-8, ADR-065). */
@Injectable({ providedIn: 'root' })
export class BoStudyApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  status(): Promise<StudyStatus> {
    return firstValueFrom(this.http.get<StudyStatus>(`${this.api}/bo/study`));
  }

  saveSettings(settings: StudySettings): Promise<StudySettings> {
    return firstValueFrom(this.http.put<StudySettings>(`${this.api}/bo/study/settings`, settings));
  }

  /** Inscriu els pacients i en retorna el grup assignat (per id). */
  enroll(patientIds: readonly string[]): Promise<Record<string, StudyGroup>> {
    return firstValueFrom(
      this.http.post<Record<string, StudyGroup>>(`${this.api}/bo/study/participants`, {
        patientIds,
      }),
    );
  }

  withdraw(patientId: string): Promise<void> {
    return firstValueFrom(
      this.http.delete<void>(`${this.api}/bo/study/participants/${encodeURIComponent(patientId)}`),
    );
  }

  /** Fitxer de l'exportació amb el nom que proposa l'API (o `fisiorecuperacion-estudi-<data>.<ext>`). */
  async export(format: ExportFormat): Promise<{ blob: Blob; filename: string }> {
    try {
      const response = await firstValueFrom(
        this.http.get(`${this.api}/bo/exports/study`, {
          params: { format },
          observe: 'response',
          responseType: 'blob',
        }),
      );
      return {
        blob: response.body ?? new Blob([]),
        filename: filenameFromDisposition(
          response.headers.get('Content-Disposition'),
          `fisiorecuperacion-estudi-${todayLocal()}.${format}`,
        ),
      };
    } catch (error) {
      throw await withJsonError(error);
    }
  }
}

/** Amb `responseType: 'blob'`, el cos de l'error també és un Blob: el llegim per tenir-ne el codi. */
async function withJsonError(error: unknown): Promise<unknown> {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return error;
  try {
    return new HttpErrorResponse({
      error: JSON.parse(await error.error.text()) as unknown,
      headers: error.headers,
      status: error.status,
      statusText: error.statusText,
      url: error.url ?? undefined,
    });
  } catch {
    return error;
  }
}
