import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Injectable, type Signal } from '@angular/core';
import type {
  BoCatalogExercise,
  BoCatalogTreatment,
  BoCatalogZone,
  BodyView,
  CocreationGroup,
  ContentStatus,
  EditorialEventView,
  ExerciseLoad,
  I18nText,
  Locale,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Segment de la ruta de l'API per a cada entitat amb flux editorial. */
export type CatalogEntityPath = 'exercises' | 'treatments';

/** Cos de `POST /bo/catalog/zones` (i `PATCH`), com `CreateZoneDto`. */
export interface ZoneInput {
  slug: string;
  name: I18nText;
  svgRegionIds: string[];
  view: BodyView;
  cocreationGroup: CocreationGroup;
  order: number;
}

/** Cos de `POST /bo/catalog/exercises` (i `PATCH`), com `CreateExerciseDto`. */
export interface ExerciseInput {
  title: I18nText;
  description: I18nText;
  precautions: I18nText;
  defaultLoad: ExerciseLoad;
  videoAssetId: string | null;
  videoUrl: string | null;
  videoLicense: string | null;
  thumbnailAssetId: string | null;
  /** Subtítols per idioma (ADR-083): la llista sencera substitueix l'anterior. */
  subtitles: { locale: Locale; assetId: string }[];
  tags: string[];
}

/** Cos de `POST /bo/catalog/treatments` (i `PATCH`), com `CreateTreatmentDto`. */
export interface TreatmentInput {
  zoneId: string;
  pathology: I18nText;
  name: I18nText;
  description: I18nText;
  phase: number | null;
  order: number;
  sources: string | null;
  tags: string[];
}

const query = (status: ContentStatus | '') => (status ? `?status=${status}` : '');

/** Gestió del catàleg (RF-BO-6, ADR-026). L'API aplica els rols i les regles del flux. */
@Injectable({ providedIn: 'root' })
export class BoCatalogApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly base = `${this.api}/bo/catalog`;

  zones() {
    return httpResource<BoCatalogZone[]>(() => `${this.base}/zones`);
  }

  exercises(status: Signal<ContentStatus | ''>) {
    return httpResource<BoCatalogExercise[]>(() => `${this.base}/exercises${query(status())}`);
  }

  treatments(status: Signal<ContentStatus | ''>) {
    return httpResource<BoCatalogTreatment[]>(() => `${this.base}/treatments${query(status())}`);
  }

  /** Un exercici (sense petició mentre l'id és `undefined`, p. ex. per a un de nou). */
  exercise(id: Signal<string | undefined>) {
    return httpResource<BoCatalogExercise>(() => {
      const value = id();
      return value ? `${this.base}/exercises/${encodeURIComponent(value)}` : undefined;
    });
  }

  treatment(id: Signal<string | undefined>) {
    return httpResource<BoCatalogTreatment>(() => {
      const value = id();
      return value ? `${this.base}/treatments/${encodeURIComponent(value)}` : undefined;
    });
  }

  history(entity: Signal<CatalogEntityPath>, id: Signal<string>) {
    return httpResource<EditorialEventView[]>(
      () => `${this.base}/${entity()}/${encodeURIComponent(id())}/history`,
    );
  }

  createZone(input: ZoneInput): Promise<BoCatalogZone> {
    return firstValueFrom(this.http.post<BoCatalogZone>(`${this.base}/zones`, input));
  }

  updateZone(id: string, input: ZoneInput): Promise<BoCatalogZone> {
    return firstValueFrom(this.http.patch<BoCatalogZone>(`${this.base}/zones/${id}`, input));
  }

  deleteZone(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.base}/zones/${id}`));
  }

  createExercise(input: ExerciseInput): Promise<BoCatalogExercise> {
    return firstValueFrom(this.http.post<BoCatalogExercise>(`${this.base}/exercises`, input));
  }

  updateExercise(id: string, input: ExerciseInput): Promise<BoCatalogExercise> {
    return firstValueFrom(
      this.http.patch<BoCatalogExercise>(`${this.base}/exercises/${id}`, input),
    );
  }

  createTreatment(input: TreatmentInput): Promise<BoCatalogTreatment> {
    return firstValueFrom(this.http.post<BoCatalogTreatment>(`${this.base}/treatments`, input));
  }

  updateTreatment(id: string, input: TreatmentInput): Promise<BoCatalogTreatment> {
    return firstValueFrom(
      this.http.patch<BoCatalogTreatment>(`${this.base}/treatments/${id}`, input),
    );
  }

  /** Exercicis del tractament, en ordre. */
  setTreatmentExercises(id: string, exerciseIds: string[]): Promise<BoCatalogTreatment> {
    return firstValueFrom(
      this.http.put<BoCatalogTreatment>(`${this.base}/treatments/${id}/exercises`, {
        exerciseIds,
      }),
    );
  }

  transition<T extends BoCatalogExercise | BoCatalogTreatment>(
    entity: CatalogEntityPath,
    id: string,
    to: ContentStatus,
    comment?: string,
  ): Promise<T> {
    return firstValueFrom(
      this.http.post<T>(`${this.base}/${entity}/${id}/transition`, {
        to,
        ...(comment && { comment }),
      }),
    );
  }
}
