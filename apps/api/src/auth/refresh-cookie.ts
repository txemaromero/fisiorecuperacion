import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type SessionResponse,
} from '@e-rehab/shared';
import type { Request, Response } from 'express';
import { ApiException } from '../common/api-exception';
import type { Env } from '../config/env';
import { NATIVE_CLIENT_HEADER, REFRESH_COOKIE } from './auth.types';
import type { StartedSession } from './auth.service';

/**
 * Transport del refresh token (ADR-016): als clients web, cookie httpOnly + SameSite=Strict restringida
 * a les rutes d'autenticació; a l'app nativa (`X-Client: native`, Fase 9), al cos de la resposta.
 */
@Injectable()
export class RefreshCookie {
  private readonly secure: boolean;
  private readonly path: string;

  constructor(config: ConfigService<Env, true>) {
    this.secure =
      config.get('COOKIE_SECURE', { infer: true }) ??
      config.get('NODE_ENV', { infer: true }) === 'production';
    this.path = config.get('REFRESH_COOKIE_PATH', { infer: true });
  }

  isNative(req: Request): boolean {
    return req.get(NATIVE_CLIENT_HEADER) === 'native';
  }

  /** Lliura la sessió: posa la cookie (web) o afegeix el refresh token a la resposta (nativa). */
  deliver(req: Request, res: Response, { session, refresh }: StartedSession): SessionResponse {
    if (this.isNative(req)) {
      return { ...session, refreshToken: refresh.token };
    }
    res.cookie(REFRESH_COOKIE, refresh.token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.secure,
      path: this.path,
      expires: refresh.expiresAt,
    });
    return session;
  }

  /**
   * Llegeix el refresh token de la petició. Amb cookie, exigeix la capçalera anti-CSRF: un formulari
   * d'un altre lloc no la pot afegir i, a més, la cookie és SameSite=Strict.
   */
  read(req: Request, bodyToken?: string): string | undefined {
    if (this.isNative(req)) return bodyToken;
    if (req.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.CSRF_HEADER_MISSING, {
        ca: `Falta la capçalera ${CSRF_HEADER}`,
        es: `Falta la cabecera ${CSRF_HEADER}`,
        en: `The ${CSRF_HEADER} header is missing`,
      });
    }
    const cookies = req.cookies as Record<string, string> | undefined;
    return cookies?.[REFRESH_COOKIE];
  }

  clear(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.secure,
      path: this.path,
    });
  }
}
