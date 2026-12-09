import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ApiErrorCode, type Role } from '@e-rehab/shared';
import { ApiException } from '../common/api-exception';
import type { Env } from '../config/env';
import type { AuthPrincipal } from './auth.types';

const ISSUER = 'e-rehab-api';
const MFA_TOKEN_TTL_SECONDS = 5 * 60;

interface AccessClaims {
  sub: string;
  role: Role;
  typ: 'access';
  /** Segons des de l'època (l'afegeix el JWT en signar). */
  iat?: number;
}

interface MfaClaims {
  sub: string;
  typ: 'mfa';
}

/** Access tokens (JWT HS256, 15 min) i tokens del segon factor (5 min). */
@Injectable()
export class TokenService {
  private readonly accessTtl: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<Env, true>,
  ) {
    this.accessTtl = config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  signAccess(user: AuthPrincipal): { token: string; expiresAt: Date } {
    const claims: AccessClaims = { sub: user.id, role: user.role, typ: 'access' };
    return {
      token: this.jwt.sign(claims, { expiresIn: this.accessTtl, issuer: ISSUER }),
      expiresAt: new Date(Date.now() + this.accessTtl * 1000),
    };
  }

  verifyAccess(token: string): AuthPrincipal {
    const claims = this.verify<AccessClaims>(token);
    if (claims.typ !== 'access') throw this.invalidSession();
    return { id: claims.sub, role: claims.role, issuedAt: claims.iat };
  }

  /** Token intermedi entre la contrasenya i el codi TOTP (només serveix als endpoints `/auth/totp/*`). */
  signMfa(userId: string): string {
    const claims: MfaClaims = { sub: userId, typ: 'mfa' };
    return this.jwt.sign(claims, { expiresIn: MFA_TOKEN_TTL_SECONDS, issuer: ISSUER });
  }

  verifyMfa(token: string): string {
    const claims = this.verify<MfaClaims>(token);
    if (claims.typ !== 'mfa') throw this.invalidSession();
    return claims.sub;
  }

  private verify<T extends object>(token: string): T {
    try {
      return this.jwt.verify<T>(token, { issuer: ISSUER, algorithms: ['HS256'] });
    } catch {
      throw this.invalidSession();
    }
  }

  private invalidSession(): ApiException {
    return new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.SESSION_EXPIRED, {
      ca: 'La sessió ha caducat o no és vàlida',
      es: 'La sesión ha caducado o no es válida',
      en: 'The session has expired or is not valid',
    });
  }
}
