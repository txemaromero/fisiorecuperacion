import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  ALLOWED_MEDIA_TYPES,
  FEEDBACK_UPLOAD_DEFAULTS,
  type FeedbackUploadLimits,
  type MediaAssetView,
  type MediaUploadResponse,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { UploadError, uploadFile } from '../core/upload';
import { LocalDb } from './local-db';
import { OfflineStore } from './offline-store';

/** Un adjunt de la valoració desat al dispositiu que encara s'ha de pujar (ADR-087). */
export interface PendingUpload {
  /** Clau del fitxer a `LocalDb` (magatzem `attachments`). */
  localId: string;
  kind: 'IMAGE' | 'VIDEO';
  mimeType: string;
  name: string;
  sizeBytes: number;
  /** Ja demanat al servidor: en reprendre la pujada, primer es confirma. */
  assetId?: string;
}

export type SaveOutcome =
  | { ok: true; upload: PendingUpload }
  | { ok: false; reason: 'type' | 'size' | 'space' | 'storage'; maxBytes?: number };

/** El fitxer no hi és o el servidor no l'accepta: tornar-ho a provar no canviarà res. */
export class DiscardedUpload extends Error {}

/**
 * Error que no es resoldrà tornant-ho a provar: el fitxer es descarta i s'avisa el pacient. Els errors
 * de xarxa, del servidor (5xx), de sessió (401) i de límit de peticions (408/429) es reintenten.
 */
export function isPermanentUploadError(error: unknown): boolean {
  if (error instanceof DiscardedUpload) return true;
  const status =
    error instanceof HttpErrorResponse
      ? error.status
      : error instanceof UploadError
        ? error.httpStatus
        : 0;
  return status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

/** Fotos o vídeos que es poden adjuntar a la valoració. */
export function attachmentKind(mimeType: string): PendingUpload['kind'] | null {
  if (ALLOWED_MEDIA_TYPES.IMAGE.includes(mimeType)) return 'IMAGE';
  if (ALLOWED_MEDIA_TYPES.VIDEO.includes(mimeType)) return 'VIDEO';
  return null;
}

/**
 * Adjunts de la valoració sense connexió (ADR-087). En triar-los es desen al dispositiu (xifrats a la
 * app nativa, `LocalDb.putFile`) i la cua (`SyncQueue`) els puja quan hi ha connexió, en tres passos:
 * demanar la pujada, pujar el fitxer i confirmar-la. Es comprova abans que no superin els límits del
 * servidor (els del paquet sense connexió) i que hi càpiguen.
 */
@Injectable({ providedIn: 'root' })
export class OfflineAttachments {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly db = inject(LocalDb);
  private readonly store = inject(OfflineStore);

  /** Els límits d'ara: els del paquet sense connexió o, si encara no n'hi ha, els per defecte. */
  limits(): FeedbackUploadLimits {
    return this.store.bundle()?.uploadLimits ?? FEEDBACK_UPLOAD_DEFAULTS;
  }

  async save(file: File): Promise<SaveOutcome> {
    const kind = attachmentKind(file.type);
    if (!kind) return { ok: false, reason: 'type' };
    const limits = this.limits();
    const maxBytes = kind === 'VIDEO' ? limits.videoBytes : limits.imageBytes;
    if (file.size > maxBytes) return { ok: false, reason: 'size', maxBytes };
    if (!(await this.hasRoom(file.size))) return { ok: false, reason: 'space' };
    const localId = crypto.randomUUID();
    if (!(await this.db.putFile(localId, file))) return { ok: false, reason: 'storage' };
    return {
      ok: true,
      upload: { localId, kind, mimeType: file.type, name: file.name, sizeBytes: file.size },
    };
  }

  remove(localId: string): Promise<void> {
    return this.db.delete('attachments', localId);
  }

  /**
   * Puja el fitxer i en torna l'id ja confirmat. `requested` desa l'id que dona el servidor abans de
   * pujar-lo: si es talla a mig camí, en reprendre es confirma primer (potser ja s'havia pujat) i, si
   * l'objecte no hi és o l'enllaç ha caducat, se'n demana un altre.
   */
  async upload(
    sessionId: string,
    pending: PendingUpload,
    requested: (assetId: string) => Promise<void>,
  ): Promise<string> {
    const base = `${this.api}/sessions/${sessionId}/feedback/attachments`;
    if (pending.assetId) {
      try {
        return await this.complete(base, pending.assetId);
      } catch (error) {
        const missing =
          error instanceof HttpErrorResponse && (error.status === 404 || error.status === 409);
        if (!missing) throw error;
      }
    }
    const file = await this.db.getFile(pending.localId);
    if (!file) throw new DiscardedUpload('El fitxer ja no és al dispositiu');
    const response = await firstValueFrom(
      this.http.post<MediaUploadResponse>(base, {
        kind: pending.kind,
        mimeType: pending.mimeType,
        sizeBytes: pending.sizeBytes,
      }),
    );
    await requested(response.asset.id);
    await uploadFile(response.upload, file, pending.name);
    return this.complete(base, response.asset.id);
  }

  /** Confirma la pujada. Si el servidor ja l'havia rebutjat (tipus real), no s'hi pot fer res. */
  private async complete(base: string, assetId: string): Promise<string> {
    const view = await firstValueFrom(
      this.http.post<MediaAssetView>(`${base}/${assetId}/complete`, {}),
    );
    if (view.status !== 'READY') throw new DiscardedUpload('El servidor no ha acceptat el fitxer');
    return assetId;
  }

  /** Hi ha prou espai (si el navegador ho sap dir). */
  private async hasRoom(bytes: number): Promise<boolean> {
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (!estimate?.quota || estimate.usage === undefined) return true;
      return estimate.quota - estimate.usage > bytes * 1.1;
    } catch {
      return true;
    }
  }
}
