import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Token aleatori de 256 bits en base64url (refresh tokens, enllaços dels correus). */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Hash SHA-256 d'un token. Els tokens tenen prou entropia per no necessitar sal ni un hash lent:
 * a la BD només se'n desa el hash, de manera que una filtració no permet fer-los servir.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
