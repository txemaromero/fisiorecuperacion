import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Logger } from '@nestjs/common';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { UploadTarget } from '@e-rehab/shared';
import type { Readable } from 'node:stream';
import { ObjectStorage } from './object-storage';

export interface S3Options {
  endpoint: string;
  /** Endpoint que veu el navegador (p. ex., `localhost:9000` quan l'API parla amb `minio:9000`). */
  publicEndpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  /** Xifratge al costat del servidor (ADR-068). Sense, el del bucket (si en té). */
  sse?: { algorithm: 'AES256' | 'aws:kms'; kmsKeyId?: string };
  /** Orígens que poden llegir i pujar des del navegador (CORS del bucket). Buit = no es toca. */
  corsOrigins?: readonly string[];
}

const secondsUntil = (date: Date): number =>
  Math.max(1, Math.round((date.getTime() - Date.now()) / 1000));

/** S3 compatible (MinIO en local i a la CI; qualsevol S3 en producció). ADR-027. */
export class S3Storage extends ObjectStorage {
  private readonly logger = new Logger(S3Storage.name);
  private readonly client: S3Client;
  /** Client per signar URLs amb l'endpoint públic. */
  private readonly presigner: S3Client;

  constructor(private readonly options: S3Options) {
    super();
    const base = {
      region: options.region,
      forcePathStyle: options.forcePathStyle,
      credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    };
    this.client = new S3Client({ ...base, endpoint: options.endpoint });
    this.presigner = new S3Client({ ...base, endpoint: options.publicEndpoint });
  }

  async ensureReady(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.options.bucket }));
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata
        ?.httpStatusCode;
      if (status !== 404) throw error;
      await this.client.send(new CreateBucketCommand({ Bucket: this.options.bucket }));
    }
    await this.configureCors();
  }

  /**
   * CORS del bucket: l'app i el backoffice hi pugen directament (POST prefirmat) i l'app hi descarrega
   * els vídeos per veure'ls sense connexió (ADR-047, ADR-068). Alguns S3 compatibles no ho admeten: avís.
   */
  private async configureCors(): Promise<void> {
    const origins = this.options.corsOrigins ?? [];
    if (origins.length === 0) return;
    try {
      await this.client.send(
        new PutBucketCorsCommand({
          Bucket: this.options.bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: [...origins],
                AllowedMethods: ['GET', 'HEAD', 'POST'],
                AllowedHeaders: ['*'],
                ExposeHeaders: ['ETag', 'Content-Length', 'Content-Range', 'Accept-Ranges'],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      );
    } catch (error) {
      this.logger.warn(
        `No s'ha pogut configurar el CORS del bucket (${(error as Error).name}): cal fer-ho a mà`,
      );
    }
  }

  /** Camps i condicions del xifratge per a les pujades prefirmades. */
  private sseFields(): Record<string, string> {
    const sse = this.options.sse;
    if (!sse) return {};
    return {
      'x-amz-server-side-encryption': sse.algorithm,
      ...(sse.algorithm === 'aws:kms' &&
        sse.kmsKeyId && { 'x-amz-server-side-encryption-aws-kms-key-id': sse.kmsKeyId }),
    };
  }

  async createUpload(
    key: string,
    mimeType: string,
    maxBytes: number,
    expiresAt: Date,
  ): Promise<UploadTarget> {
    // La política del POST limita la mida i el tipus declarat; el tipus real es comprova en confirmar.
    // Els camps del xifratge també hi són (si el client no els envia, S3 rebutja la pujada).
    const sse = this.sseFields();
    const { url, fields } = await createPresignedPost(this.presigner, {
      Bucket: this.options.bucket,
      Key: key,
      Conditions: [
        ['content-length-range', 1, maxBytes],
        ['eq', '$Content-Type', mimeType],
        ...Object.entries(sse).map(([name, value]) => ({ [name]: value })),
      ],
      Fields: { 'Content-Type': mimeType, ...sse },
      Expires: secondsUntil(expiresAt),
    });
    return { method: 'POST', url, fields, maxBytes, expiresAt: expiresAt.toISOString() };
  }

  async size(key: string): Promise<number | null> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.options.bucket, Key: key }),
      );
      return head.ContentLength ?? null;
    } catch {
      return null;
    }
  }

  async readStart(key: string, bytes: number): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
        Range: `bytes=0-${bytes - 1}`,
      }),
    );
    return Buffer.from((await res.Body?.transformToByteArray()) ?? []);
  }

  readUrl(key: string, expiresAt: Date): Promise<string> {
    return getSignedUrl(
      this.presigner,
      new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
      { expiresIn: secondsUntil(expiresAt) },
    );
  }

  async put(
    key: string,
    body: Buffer | Readable,
    mimeType: string,
    length?: number,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
        Body: body,
        ContentType: mimeType,
        ...(length !== undefined && { ContentLength: length }),
        ...(this.options.sse && {
          ServerSideEncryption: this.options.sse.algorithm,
          ...(this.options.sse.kmsKeyId && { SSEKMSKeyId: this.options.sse.kmsKeyId }),
        }),
      }),
    );
  }

  async read(key: string): Promise<Readable> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
    );
    if (!res.Body) throw new Error(`Objecte buit: ${key}`);
    return res.Body as Readable;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.options.bucket, Key: key }));
  }
}
