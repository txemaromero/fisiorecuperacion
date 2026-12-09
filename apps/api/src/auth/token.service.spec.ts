import type { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import { ApiException } from '../common/api-exception';
import type { Env } from '../config/env';
import { TokenService } from './token.service';

const SECRET = 'secret-de-prova-amb-prou-longitud-0123456789';

describe('TokenService', () => {
  const jwt = new JwtService({ secret: SECRET });
  const config = { get: () => 900 } as unknown as ConfigService<Env, true>;
  const tokens = new TokenService(jwt, config);
  const user = { id: '0193f0a4-0000-7000-8000-000000000001', role: 'PATIENT' as const };

  /** El client només veu «sessió caducada» (401), sigui quin sigui el motiu. */
  const expectSessionExpired = (fn: () => unknown) => {
    let error: unknown;
    try {
      fn();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(ApiException);
    expect((error as ApiException).getResponse()).toMatchObject({
      statusCode: 401,
      code: 'SESSION_EXPIRED',
    });
  };

  it('signs access tokens with their lifetime and reads them back', () => {
    const now = Date.now();
    const { token, expiresAt } = tokens.signAccess(user);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(now + 900_000);
    expect(tokens.verifyAccess(token)).toEqual({
      id: user.id,
      role: 'PATIENT',
      issuedAt: expect.any(Number),
    });
  });

  it('keeps the second-factor tokens and the access tokens apart', () => {
    const mfa = tokens.signMfa(user.id);
    expect(tokens.verifyMfa(mfa)).toBe(user.id);
    expectSessionExpired(() => tokens.verifyAccess(mfa));
    expectSessionExpired(() => tokens.verifyMfa(tokens.signAccess(user).token));
  });

  it('rejects tampered tokens, other issuers and other algorithms', () => {
    const { token } = tokens.signAccess(user);
    expectSessionExpired(() => tokens.verifyAccess(`${token.slice(0, -2)}xx`));
    const foreign = jwt.sign({ sub: user.id, role: 'ADMIN', typ: 'access' }, { issuer: 'altre' });
    expectSessionExpired(() => tokens.verifyAccess(foreign));
    const otherKey = new JwtService({ secret: `${SECRET}-diferent` }).sign(
      { sub: user.id, role: 'ADMIN', typ: 'access' },
      { issuer: 'e-rehab-api' },
    );
    expectSessionExpired(() => tokens.verifyAccess(otherKey));
    const hs512 = jwt.sign(
      { sub: user.id, role: 'ADMIN', typ: 'access' },
      { issuer: 'e-rehab-api', algorithm: 'HS512' },
    );
    expectSessionExpired(() => tokens.verifyAccess(hs512));
  });

  it('rejects expired tokens', () => {
    const expired = jwt.sign(
      { sub: user.id, role: 'PATIENT', typ: 'access', iat: Math.floor(Date.now() / 1000) - 120 },
      { issuer: 'e-rehab-api', expiresIn: 60 },
    );
    expectSessionExpired(() => tokens.verifyAccess(expired));
  });
});
