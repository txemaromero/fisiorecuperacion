import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { detectMediaType } from '../src/storage/media-type';
import { S3Storage } from '../src/storage/s3-storage';

const endpoint = process.env['TEST_S3_ENDPOINT'];
/** A la CI, MinIO té una clau KMS (`MINIO_KMS_SECRET_KEY`) i admet SSE-S3 (ADR-068). */
const sseAlgorithm = process.env['TEST_S3_SSE'] === 'AES256' ? 'AES256' : undefined;
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(1000, 7)]);
const expires = () => new Date(Date.now() + 5 * 60_000);

/**
 * Adaptador S3 contra un MinIO real (ADR-027). En local no hi ha Docker: només s'executa a la CI,
 * que arrenca MinIO i defineix TEST_S3_ENDPOINT.
 */
describe.runIf(endpoint)('S3Storage against MinIO (e2e)', () => {
  const storage = new S3Storage({
    endpoint: endpoint ?? '',
    publicEndpoint: endpoint ?? '',
    region: 'eu-south-2',
    bucket: `erehab-test-${randomUUID().slice(0, 8)}`,
    accessKeyId: process.env['TEST_S3_ACCESS_KEY'] ?? 'erehab',
    secretAccessKey: process.env['TEST_S3_SECRET_KEY'] ?? 'erehab_dev_secret',
    forcePathStyle: true,
  });

  it('creates the bucket on demand and is idempotent', async () => {
    await storage.ensureReady();
    await storage.ensureReady();
  });

  it('accepts a browser-style presigned POST within the policy and serves ranges', async () => {
    const key = `catalog/videos/${randomUUID()}.webm`;
    const target = await storage.createUpload(key, 'video/webm', 5000, expires());
    expect(target.method).toBe('POST');

    const form = new FormData();
    for (const [name, value] of Object.entries(target.fields ?? {})) form.append(name, value);
    form.append('file', new Blob([WEBM], { type: 'video/webm' }));
    const uploaded = await fetch(target.url, { method: 'POST', body: form });
    expect(uploaded.status).toBeLessThan(300);

    expect(await storage.size(key)).toBe(WEBM.length);
    expect(detectMediaType(await storage.readStart(key, 32))).toBe('video/webm');

    const url = await storage.readUrl(key, expires());
    const range = await fetch(url, { headers: { Range: 'bytes=0-3' } });
    expect(range.status).toBe(206);
    expect(Buffer.from(await range.arrayBuffer())).toEqual(WEBM.subarray(0, 4));

    await storage.delete(key);
    expect(await storage.size(key)).toBeNull();
  });

  it('refuses uploads over the size limit or with another content type', async () => {
    const key = `catalog/videos/${randomUUID()}.webm`;
    const target = await storage.createUpload(key, 'video/webm', 100, expires());
    const post = async (body: Buffer, type: string) => {
      const form = new FormData();
      for (const [name, value] of Object.entries(target.fields ?? {})) {
        form.append(name, name === 'Content-Type' ? type : value);
      }
      form.append('file', new Blob([body], { type }));
      return fetch(target.url, { method: 'POST', body: form });
    };
    expect((await post(WEBM, 'video/webm')).status).toBe(400);
    expect((await post(WEBM.subarray(0, 50), 'image/png')).status).toBe(403);
    expect(await storage.size(key)).toBeNull();
  });

  it('writes a stream from the server and reads the whole object back (ADR-079)', async () => {
    const key = `catalog/videos/${randomUUID()}.webm`;
    await storage.put(key, Readable.from([WEBM]), 'video/webm', WEBM.length);
    expect(await storage.size(key)).toBe(WEBM.length);
    const chunks: Buffer[] = [];
    for await (const chunk of await storage.read(key)) chunks.push(Buffer.from(chunk as Buffer));
    expect(Buffer.concat(chunks).equals(WEBM)).toBe(true);
    await expect(storage.read(`catalog/videos/${randomUUID()}.webm`)).rejects.toThrow();
  });
});

describe.runIf(endpoint && sseAlgorithm)('S3Storage with server-side encryption (e2e)', () => {
  const credentials = {
    accessKeyId: process.env['TEST_S3_ACCESS_KEY'] ?? 'erehab',
    secretAccessKey: process.env['TEST_S3_SECRET_KEY'] ?? 'erehab_dev_secret',
  };
  const bucket = `erehab-sse-${randomUUID().slice(0, 8)}`;
  const storage = new S3Storage({
    endpoint: endpoint ?? '',
    publicEndpoint: endpoint ?? '',
    region: 'eu-south-2',
    bucket,
    ...credentials,
    forcePathStyle: true,
    sse: { algorithm: 'AES256' },
    corsOrigins: ['http://localhost:8100'],
  });
  const client = new S3Client({
    endpoint: endpoint ?? '',
    region: 'eu-south-2',
    forcePathStyle: true,
    credentials,
  });
  const encryptionOf = async (key: string) =>
    (await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))).ServerSideEncryption;

  it('encrypts the objects uploaded by the browser and by the API', async () => {
    await storage.ensureReady();

    const uploadedKey = `chat/${randomUUID()}.webm`;
    const target = await storage.createUpload(uploadedKey, 'video/webm', 5000, expires());
    expect(target.fields?.['x-amz-server-side-encryption']).toBe('AES256');
    const form = new FormData();
    for (const [name, value] of Object.entries(target.fields ?? {})) form.append(name, value);
    form.append('file', new Blob([WEBM], { type: 'video/webm' }));
    expect((await fetch(target.url, { method: 'POST', body: form })).status).toBeLessThan(300);
    expect(await encryptionOf(uploadedKey)).toBe('AES256');

    // Sense el camp del xifratge, la política rebutja la pujada.
    const stripped = new FormData();
    for (const [name, value] of Object.entries(target.fields ?? {})) {
      if (name !== 'x-amz-server-side-encryption') stripped.append(name, value);
    }
    stripped.append('file', new Blob([WEBM], { type: 'video/webm' }));
    expect((await fetch(target.url, { method: 'POST', body: stripped })).status).toBe(403);

    const putKey = `branding/${randomUUID()}.png`;
    await storage.put(putKey, Buffer.from('png'), 'image/png');
    expect(await encryptionOf(putKey)).toBe('AES256');

    await storage.delete(uploadedKey);
    await storage.delete(putKey);
  });
});
