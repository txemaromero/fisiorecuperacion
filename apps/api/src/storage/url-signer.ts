import { createHash, createHmac } from 'node:crypto';
import { safeEqual } from '../crypto/secure-token';

/**
 * Signatures HMAC-SHA256 de l'adaptador local d'emmagatzematge: URLs de lectura amb caducitat i tokens
 * de pujada. La clau es deriva del secret dels JWT amb un context propi (no es reutilitza tal qual).
 */
export class UrlSigner {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = createHash('sha256').update(`e-rehab:media:${secret}`).digest();
  }

  sign(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }

  verify(payload: string, signature: string): boolean {
    return safeEqual(this.sign(payload), signature);
  }

  /** Token opac amb dades + caducitat: `base64url(json).signatura`. */
  token(data: Record<string, unknown>, expiresAt: Date): string {
    const body = Buffer.from(JSON.stringify({ ...data, exp: expiresAt.getTime() })).toString(
      'base64url',
    );
    return `${body}.${this.sign(body)}`;
  }

  /** Dades del token si la signatura és bona i no ha caducat; si no, null. */
  readToken<T extends Record<string, unknown>>(token: string, now = Date.now()): T | null {
    const [body, signature] = token.split('.');
    if (!body || !signature || !this.verify(body, signature)) return null;
    try {
      const data = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { exp: number };
      return typeof data.exp === 'number' && data.exp > now ? data : null;
    } catch {
      return null;
    }
  }
}
