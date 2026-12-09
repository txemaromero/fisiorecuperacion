import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { LocalStorage } from './local-storage';
import { detectMediaType, isAllowedMediaType, isValidWebVtt } from './media-type';
import { UrlSigner } from './url-signer';

const bytes = (...values: number[]) => Buffer.from(values);
const ascii = (text: string) => Buffer.from(text, 'latin1');

describe('detectMediaType', () => {
  it('recognises the allowed types by their magic numbers', () => {
    expect(detectMediaType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('image/jpeg');
    expect(detectMediaType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(
      'image/png',
    );
    expect(detectMediaType(ascii('RIFF\x00\x00\x00\x00WEBPVP8 '))).toBe('image/webp');
    expect(detectMediaType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f))).toBe('video/webm');
    expect(detectMediaType(ascii('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00'))).toBe('video/mp4');
    expect(detectMediaType(ascii('\x00\x00\x00\x18ftypmp42'))).toBe('video/mp4');
  });

  it('rejects anything else, including disguised files', () => {
    expect(detectMediaType(ascii('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(detectMediaType(ascii('%PDF-1.7'))).toBeNull();
    expect(detectMediaType(ascii('MZ\x90\x00'))).toBeNull();
    expect(detectMediaType(ascii('\x00\x00\x00\x14ftypqt  '))).toBeNull();
    expect(detectMediaType(Buffer.alloc(0))).toBeNull();
  });

  it('recognises WebVTT subtitles by their header, with or without BOM', () => {
    expect(detectMediaType(ascii('WEBVTT\n\n00:00.000 --> 00:01.000'))).toBe('text/vtt');
    expect(detectMediaType(ascii('WEBVTT - Títol\r\n'))).toBe('text/vtt');
    expect(detectMediaType(ascii('WEBVTT\tx'))).toBe('text/vtt');
    expect(detectMediaType(ascii('WEBVTT'))).toBe('text/vtt');
    expect(detectMediaType(Buffer.concat([bytes(0xef, 0xbb, 0xbf), ascii('WEBVTT\n')]))).toBe(
      'text/vtt',
    );
    expect(detectMediaType(ascii('WEBVTTX\n'))).toBeNull();
    expect(detectMediaType(ascii('1\n00:00:00,000 --> 00:00:01,000\nSRT'))).toBeNull();
    expect(detectMediaType(ascii(' WEBVTT\n'))).toBeNull();
  });

  it('checks the declared type against each kind', () => {
    expect(isAllowedMediaType('VIDEO', 'video/webm')).toBe(true);
    expect(isAllowedMediaType('VIDEO', 'image/png')).toBe(false);
    expect(isAllowedMediaType('IMAGE', 'image/svg+xml')).toBe(false);
    expect(isAllowedMediaType('SUBTITLE', 'text/vtt')).toBe(true);
    expect(isAllowedMediaType('SUBTITLE', 'text/plain')).toBe(false);
    expect(isAllowedMediaType('VIDEO', 'text/vtt')).toBe(false);
  });
});

describe('isValidWebVtt', () => {
  const vtt = (body: string) => Buffer.from(`WEBVTT\n\n00:00.000 --> 00:02.000\n${body}\n`, 'utf8');

  it('accepts a whole UTF-8 WebVTT file', () => {
    expect(isValidWebVtt(vtt('Aixeca els talons · Levanta los talones · ¡Ánimo!'))).toBe(true);
  });

  it('rejects files that only look like WebVTT at the start', () => {
    // UTF-8 trencat (un byte de continuació solt) i un byte nul amagat més avall.
    expect(isValidWebVtt(Buffer.concat([vtt('text'), bytes(0x80)]))).toBe(false);
    expect(isValidWebVtt(Buffer.concat([vtt('text'), bytes(0x00), ascii('más')]))).toBe(false);
    expect(isValidWebVtt(ascii('WEBVTTX\n'))).toBe(false);
    expect(isValidWebVtt(Buffer.alloc(0))).toBe(false);
  });
});

describe('UrlSigner', () => {
  const signer = new UrlSigner('x'.repeat(40));

  it('signs and verifies payloads', () => {
    const signature = signer.sign('catalog/videos/a.webm:123');
    expect(signer.verify('catalog/videos/a.webm:123', signature)).toBe(true);
    expect(signer.verify('catalog/videos/b.webm:123', signature)).toBe(false);
    expect(new UrlSigner('y'.repeat(40)).verify('catalog/videos/a.webm:123', signature)).toBe(
      false,
    );
  });

  it('issues tokens that expire and cannot be tampered with', () => {
    const token = signer.token({ key: 'k', maxBytes: 10 }, new Date(Date.now() + 60_000));
    expect(signer.readToken(token)).toMatchObject({ key: 'k', maxBytes: 10 });
    expect(signer.readToken(token, Date.now() + 120_000)).toBeNull();

    const [body, signature] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ key: 'other', maxBytes: 1e9, exp: Date.now() + 60_000 }),
    ).toString('base64url');
    expect(signer.readToken(`${forged}.${signature}`)).toBeNull();
    expect(signer.readToken(`${body}.`)).toBeNull();
    expect(signer.readToken('garbage')).toBeNull();
  });
});

describe('LocalStorage', () => {
  it('writes from the server and reads whole objects back as a stream (ADR-079)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'erehab-storage-'));
    try {
      const storage = new LocalStorage(
        root,
        'http://localhost:3000',
        new UrlSigner('x'.repeat(32)),
      );
      const body = Buffer.from('contingut del vídeo');
      await storage.put('catalog/videos/a.webm', Readable.from([body]), 'video/webm', body.length);
      expect(await storage.size('catalog/videos/a.webm')).toBe(body.length);
      const chunks: Buffer[] = [];
      for await (const chunk of await storage.read('catalog/videos/a.webm')) chunks.push(chunk);
      expect(Buffer.concat(chunks).equals(body)).toBe(true);
      await expect(storage.read('catalog/videos/missing.webm')).rejects.toThrow();
      expect(() => storage.path('../fora.webm')).toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
