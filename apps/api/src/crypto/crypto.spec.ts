import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env';
import { DataCipher } from './data-cipher.service';
import { PasswordService } from './password.service';
import { generateToken, hashToken, safeEqual } from './secure-token';

const configWithKey = (key: Buffer) =>
  ({ get: () => key.toString('base64') }) as unknown as ConfigService<Env, true>;

describe('DataCipher (AES-256-GCM)', () => {
  const cipher = new DataCipher(configWithKey(Buffer.alloc(32, 3)));

  it('round-trips and uses a fresh IV every time', () => {
    const a = cipher.encrypt('JBSWY3DPEHPK3PXP');
    const b = cipher.encrypt('JBSWY3DPEHPK3PXP');
    expect(a).toMatch(/^v1\./);
    expect(a).not.toBe(b);
    expect(cipher.decrypt(a)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detects tampering and wrong keys', () => {
    const payload = cipher.encrypt('secret');
    const [v, iv, tag, data] = payload.split('.');
    const flipped = Buffer.from(data!, 'base64url');
    flipped[0]! ^= 1;
    expect(() => cipher.decrypt([v, iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
    expect(() => new DataCipher(configWithKey(Buffer.alloc(32, 4))).decrypt(payload)).toThrow();
    expect(() => cipher.decrypt('v0.a.b.c')).toThrow(/Unsupported/);
  });
});

describe('secure tokens', () => {
  it('generates 256-bit url-safe tokens and stable hashes', () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(token);
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('PasswordService', () => {
  const passwords = new PasswordService();

  it('hashes with argon2id and verifies', async () => {
    const hash = await passwords.hash('una contrasenya llarga');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await passwords.verify(hash, 'una contrasenya llarga')).toBe(true);
    expect(await passwords.verify(hash, 'una altra')).toBe(false);
    expect(await passwords.verify('not-a-hash', 'x')).toBe(false);
    expect(await passwords.verify(null, 'x')).toBe(false);
  });
});
