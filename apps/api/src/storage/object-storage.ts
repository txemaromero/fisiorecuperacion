import type { UploadTarget } from '@e-rehab/shared';
import type { Readable } from 'node:stream';

/** Emmagatzematge d'objectes (ADR-027). Implementacions: `LocalStorage` (disc) i `S3Storage`. */
export abstract class ObjectStorage {
  /** Prepara l'emmagatzematge (crea el directori o el bucket si no existeix). */
  abstract ensureReady(): Promise<void>;

  /** Destí perquè el client pugi un fitxer directament (sense passar pel codi de l'API amb S3). */
  abstract createUpload(
    key: string,
    mimeType: string,
    maxBytes: number,
    expiresAt: Date,
  ): Promise<UploadTarget>;

  /** Mida de l'objecte, o null si no existeix. */
  abstract size(key: string): Promise<number | null>;

  /** Primers `bytes` de l'objecte (per comprovar-ne el tipus real). */
  abstract readStart(key: string, bytes: number): Promise<Buffer>;

  /** URL de lectura signada, amb caducitat, que admet peticions Range (streaming progressiu). */
  abstract readUrl(key: string, expiresAt: Date): Promise<string>;

  /**
   * Desa un objecte des del servidor (seed, importació del contingut). Amb un flux, cal la mida
   * (`length`): S3 la demana per pujar-lo sense carregar-lo sencer a la memòria.
   */
  abstract put(
    key: string,
    body: Buffer | Readable,
    mimeType: string,
    length?: number,
  ): Promise<void>;

  /** L'objecte sencer com a flux (exportació del contingut, ADR-079). Falla si no existeix. */
  abstract read(key: string): Promise<Readable>;

  abstract delete(key: string): Promise<void>;
}
