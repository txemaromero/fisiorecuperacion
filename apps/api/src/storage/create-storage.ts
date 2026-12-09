import { resolve } from 'node:path';
import type { Env } from '../config/env';
import { LocalStorage } from './local-storage';
import type { ObjectStorage } from './object-storage';
import { S3Storage } from './s3-storage';
import { UrlSigner } from './url-signer';

/** Lector de la configuració validada (ConfigService a Nest, l'objecte d'entorn al seed). */
export type EnvReader = <K extends keyof Env>(key: K) => Env[K];

/** Adaptador d'emmagatzematge segons `STORAGE_DRIVER` (ADR-027). */
export function createObjectStorage(env: EnvReader): ObjectStorage {
  if (env('STORAGE_DRIVER') === 's3') {
    const endpoint = env('S3_ENDPOINT') ?? '';
    const sse = env('S3_SSE');
    const kmsKeyId = env('S3_SSE_KMS_KEY_ID');
    return new S3Storage({
      endpoint,
      publicEndpoint: env('S3_PUBLIC_ENDPOINT') ?? endpoint,
      region: env('S3_REGION'),
      bucket: env('S3_BUCKET'),
      accessKeyId: env('S3_ACCESS_KEY') ?? '',
      secretAccessKey: env('S3_SECRET_KEY') ?? '',
      forcePathStyle: env('S3_FORCE_PATH_STYLE'),
      ...(sse !== 'none' && {
        sse: { algorithm: sse, ...(sse === 'aws:kms' && kmsKeyId && { kmsKeyId }) },
      }),
      corsOrigins: env('S3_CONFIGURE_CORS') ? env('CORS_ORIGINS') : [],
    });
  }
  return new LocalStorage(
    resolve(process.cwd(), env('STORAGE_LOCAL_DIR')),
    env('MEDIA_PUBLIC_BASE_URL'),
    new UrlSigner(env('JWT_ACCESS_SECRET')),
  );
}
