import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Secret, TOTP } from 'otpauth';
import { toDataURL } from 'qrcode';
import { randomInt } from 'node:crypto';
import type { Env } from '../config/env';

const PERIOD = 30;
const DIGITS = 6;
/** Codis de recuperació: 10 de 10 caràcters (sense caràcters ambigus), en format `xxxxx-xxxxx`. */
const RECOVERY_CODES = 10;
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** TOTP (RFC 6238) per als professionals (ADR-018): SHA-1, 6 dígits, 30 s, finestra de ±1 pas. */
@Injectable()
export class TotpService {
  private readonly issuer: string;

  constructor(config: ConfigService<Env, true>) {
    this.issuer = config.get('TOTP_ISSUER', { infer: true });
  }

  generateSecret(): string {
    return new Secret({ size: 20 }).base32;
  }

  private totp(secret: string, label = 'Fisiorecuperación'): TOTP {
    return new TOTP({
      issuer: this.issuer,
      label,
      algorithm: 'SHA1',
      digits: DIGITS,
      period: PERIOD,
      secret: Secret.fromBase32(secret),
    });
  }

  /** URI `otpauth://` i el codi QR corresponent (data URL PNG generada al servidor). */
  async provisioning(secret: string, email: string): Promise<{ uri: string; qrDataUrl: string }> {
    const uri = this.totp(secret, email).toString();
    return { uri, qrDataUrl: await toDataURL(uri, { margin: 1, width: 240 }) };
  }

  /**
   * Valida un codi. Retorna el pas de temps acceptat (per desar-lo) o null. Rebutja els codis d'un pas
   * igual o anterior a `lastStep`, de manera que un codi interceptat no es pot tornar a fer servir.
   */
  verify(secret: string, code: string, lastStep: number | null, now = Date.now()): number | null {
    const token = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) return null;
    const delta = this.totp(secret).validate({
      token,
      timestamp: now,
      window: 1,
      afterCounter: lastStep ?? undefined,
    });
    return delta === null ? null : Math.floor(now / 1000 / PERIOD) + delta;
  }

  /** Codi vàlid en un instant (per als tests i el seed). */
  generate(secret: string, now = Date.now()): string {
    return this.totp(secret).generate({ timestamp: now });
  }

  generateRecoveryCodes(): string[] {
    const part = () =>
      Array.from({ length: 5 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join(
        '',
      );
    return Array.from({ length: RECOVERY_CODES }, () => `${part()}-${part()}`);
  }

  static normalizeRecoveryCode(code: string): string {
    return code.trim().toLowerCase().replace(/\s/g, '');
  }
}
