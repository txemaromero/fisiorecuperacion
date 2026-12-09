import type { UploadTarget } from '@e-rehab/shared';
import { tr } from '../i18n/i18n.service';

/**
 * L'emmagatzematge ha respost amb un error (p. ex., 403 si el fitxer no compleix la política de S3).
 * Un error de xarxa, en canvi, és el `TypeError` de `fetch`.
 */
export class UploadError extends Error {
  constructor(readonly httpStatus: number) {
    super(tr('common.errors.upload'));
  }
}

/** Puja el fitxer directament a l'emmagatzematge (ADR-027): PUT (local) o POST prefirmat (S3). */
export async function uploadFile(target: UploadTarget, file: Blob, name?: string): Promise<void> {
  let response: Response;
  if (target.method === 'PUT') {
    response = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file });
  } else {
    const form = new FormData();
    for (const [key, value] of Object.entries(target.fields ?? {})) form.append(key, value);
    form.append('file', file, name ?? (file instanceof File ? file.name : 'file'));
    response = await fetch(target.url, { method: 'POST', body: form });
  }
  if (!response.ok) throw new UploadError(response.status);
}
