import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env';
import { TotpService } from './totp.service';

const totp = new TotpService({ get: () => 'Fisiorecuperación' } as unknown as ConfigService<
  Env,
  true
>);
const now = Date.UTC(2026, 10, 19, 10, 0, 15);
const step = Math.floor(now / 1000 / 30);

describe('TotpService', () => {
  const secret = totp.generateSecret();

  it('generates base32 secrets and a provisioning URI with a QR code', async () => {
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const { uri, qrDataUrl } = await totp.provisioning(secret, 'fisio@example.test');
    expect(uri).toMatch(/^otpauth:\/\/totp\/Fisiorecuperaci%C3%B3n:fisio%40example\.test\?/);
    expect(uri).toContain(`secret=${secret}`);
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('accepts the current code and the adjacent time steps', () => {
    expect(totp.verify(secret, totp.generate(secret, now), null, now)).toBe(step);
    expect(totp.verify(secret, totp.generate(secret, now - 30_000), null, now)).toBe(step - 1);
    expect(totp.verify(secret, totp.generate(secret, now + 30_000), null, now)).toBe(step + 1);
    expect(totp.verify(secret, totp.generate(secret, now - 90_000), null, now)).toBeNull();
  });

  it('rejects a code that was already used (replay) and malformed input', () => {
    const code = totp.generate(secret, now);
    expect(totp.verify(secret, code, step, now)).toBeNull();
    expect(totp.verify(secret, code, step - 1, now)).toBe(step);
    expect(totp.verify(secret, '12345', null, now)).toBeNull();
    expect(totp.verify(secret, 'abcdef', null, now)).toBeNull();
    expect(totp.verify(secret, ` ${code.slice(0, 3)} ${code.slice(3)} `, null, now)).toBe(step);
  });

  it('generates ten distinct readable recovery codes', () => {
    const codes = totp.generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-hj-km-np-z2-9]{5}-[a-hj-km-np-z2-9]{5}$/);
    expect(TotpService.normalizeRecoveryCode(' ABCDE-FGHJK ')).toBe('abcde-fghjk');
  });
});
