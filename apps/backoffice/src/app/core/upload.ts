import { type HttpClient } from '@angular/common/http';
import {
  ALLOWED_MEDIA_TYPES,
  type MediaAssetView,
  type MediaKind,
  type MediaUploadResponse,
  type UploadTarget,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { tr } from '../i18n/i18n.service';

/** Puja el fitxer directament a l'emmagatzematge (ADR-027): PUT (local) o POST prefirmat (S3). */
export async function uploadFile(target: UploadTarget, file: File): Promise<void> {
  let response: Response;
  if (target.method === 'PUT') {
    response = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file });
  } else {
    const form = new FormData();
    for (const [key, value] of Object.entries(target.fields ?? {})) form.append(key, value);
    form.append('file', file);
    response = await fetch(target.url, { method: 'POST', body: form });
  }
  if (!response.ok) throw new Error(tr('common.errors.upload'));
}

/** Mena del fitxer segons el tipus MIME (null si no és un dels admesos). */
export function mediaKindOf(mimeType: string): MediaKind | null {
  for (const [kind, types] of Object.entries(ALLOWED_MEDIA_TYPES)) {
    if ((types as readonly string[]).includes(mimeType)) return kind as MediaKind;
  }
  return null;
}

/**
 * Pujada completa d'un fitxer del catàleg o d'un logotip (`/bo/media`, ADR-027): demanar-la, pujar el
 * fitxer i confirmar-la (l'API en comprova el tipus real i la mida). Retorna el fitxer confirmat.
 * `mimeType`: el tipus, si el navegador no el sap (Windows sol donar un tipus buit als `.vtt`).
 */
export async function uploadMedia(
  http: HttpClient,
  api: string,
  file: File,
  scope: 'CATALOG' | 'BRANDING' = 'CATALOG',
  mimeType: string = file.type,
): Promise<MediaAssetView> {
  const kind = mediaKindOf(mimeType);
  if (!kind) throw new Error(tr('common.errors.fileType'));
  const requested = await firstValueFrom(
    http.post<MediaUploadResponse>(`${api}/bo/media/uploads`, {
      kind,
      mimeType,
      sizeBytes: file.size,
      ...(scope === 'BRANDING' && { scope }),
    }),
  );
  await uploadFile(requested.upload, file);
  const asset = await firstValueFrom(
    http.post<MediaAssetView>(`${api}/bo/media/${requested.asset.id}/complete`, {}),
  );
  if (asset.status !== 'READY') throw new Error(tr('common.errors.fileRejected'));
  return asset;
}
