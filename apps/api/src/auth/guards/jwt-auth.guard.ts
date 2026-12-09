import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiErrorCode } from '@e-rehab/shared';
import type { Request } from 'express';
import { ApiException } from '../../common/api-exception';
import type { AuthPrincipal } from '../auth.types';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { RevokedAccessService } from '../revoked-access.service';
import { TokenService } from '../token.service';

/**
 * Guard global: tota ruta requereix un access token vàlid (`Authorization: Bearer …`), excepte les
 * marcades amb `@Public()`. A les rutes públiques, si arriba un token vàlid, també s'identifica l'usuari
 * (p. ex., el tutor que ja té compte i accepta una invitació).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly revoked: RevokedAccessService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    // El xat en temps real s'autentica en connectar-se (ChatGateway): aquí només les peticions HTTP.
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request & { user?: AuthPrincipal }>();
    const [scheme, token] = (request.get('authorization') ?? '').split(' ');
    const bearer = scheme?.toLowerCase() === 'bearer' && token ? token : null;

    if (isPublic) {
      if (bearer) {
        try {
          request.user = this.tokens.verifyAccess(bearer);
        } catch {
          // A les rutes públiques, un token caducat no impedeix l'accés.
        }
      }
      return true;
    }

    if (!bearer) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.SESSION_EXPIRED, {
        ca: 'Cal iniciar sessió',
        es: 'Tienes que iniciar sesión',
        en: 'You need to sign in',
      });
    }
    const principal = this.tokens.verifyAccess(bearer);
    // Compte suprimit o bloquejat: el token encara no ha caducat, però ja no val (ADR-055, ADR-062).
    if (this.revoked.isRevoked(principal.id, principal.issuedAt)) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, ApiErrorCode.SESSION_EXPIRED, {
        ca: 'La sessió ja no és vàlida',
        es: 'La sesión ya no es válida',
        en: 'The session is no longer valid',
      });
    }
    request.user = principal;
    return true;
  }
}
