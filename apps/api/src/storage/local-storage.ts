import type { UploadTarget } from '@e-rehab/shared';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ObjectStorage } from './object-storage';
import type { UrlSigner } from './url-signer';

/** Claus vàlides: rutes relatives simples (sense `..`, sense barres inicials). */
const KEY_PATTERN = /^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]+$/;

export function isValidKey(key: string): boolean {
  return KEY_PATTERN.test(key) && !key.split('/').includes('..');
}

/**
 * Adaptador en disc per al desenvolupament sense Docker i els tests (ADR-027). Les pujades i les
 * lectures passen per l'API (`PUT /media/uploads/:token`, `GET /media/:key`) amb URLs signades HMAC.
 */
export class LocalStorage extends ObjectStorage {
  constructor(
    readonly root: string,
    private readonly publicBaseUrl: string,
    readonly urlSigner: UrlSigner,
  ) {
    super();
  }

  /** Ruta absoluta d'una clau, sense sortir mai del directori arrel. */
  path(key: string): string {
    if (!isValidKey(key)) throw new Error(`Clau no vàlida: ${key}`);
    const full = resolve(this.root, key);
    if (!full.startsWith(resolve(this.root) + sep)) throw new Error(`Clau no vàlida: ${key}`);
    return full;
  }

  async ensureReady(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const probe = resolve(this.root, '.ready');
    await writeFile(probe, String(Date.now()));
  }

  async createUpload(
    key: string,
    mimeType: string,
    maxBytes: number,
    expiresAt: Date,
  ): Promise<UploadTarget> {
    const token = this.urlSigner.token({ key, mimeType, maxBytes }, expiresAt);
    return {
      method: 'PUT',
      url: `${this.publicBaseUrl}/media/uploads/${token}`,
      headers: { 'Content-Type': mimeType },
      maxBytes,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async size(key: string): Promise<number | null> {
    try {
      return (await stat(this.path(key))).size;
    } catch {
      return null;
    }
  }

  async readStart(key: string, bytes: number): Promise<Buffer> {
    const file = await open(this.path(key), 'r');
    try {
      const buffer = Buffer.alloc(bytes);
      const { bytesRead } = await file.read(buffer, 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }

  async readUrl(key: string, expiresAt: Date): Promise<string> {
    const exp = expiresAt.getTime();
    const sig = this.urlSigner.sign(`${key}:${exp}`);
    // La clau va en base64url: sense barres, que alguns proxys (el del dev-server) descodifiquen.
    return `${this.publicBaseUrl}/media/${Buffer.from(key).toString('base64url')}?exp=${exp}&sig=${sig}`;
  }

  /** Comprova la signatura d'una URL de lectura. */
  verifyRead(key: string, exp: string, sig: string): boolean {
    const expiry = Number(exp);
    return (
      Number.isFinite(expiry) &&
      expiry > Date.now() &&
      this.urlSigner.verify(`${key}:${expiry}`, sig)
    );
  }

  async put(
    key: string,
    body: Buffer | Readable,
    _mimeType: string,
    _length?: number,
  ): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true });
    await pipeline(Buffer.isBuffer(body) ? Readable.from(body) : body, createWriteStream(target));
  }

  createReadStream(key: string): ReturnType<typeof createReadStream> {
    return createReadStream(this.path(key));
  }

  async read(key: string): Promise<Readable> {
    const path = this.path(key);
    // Que falli ara (i no en llegir el flux) si l'objecte no hi és.
    await stat(path);
    return createReadStream(path);
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}
