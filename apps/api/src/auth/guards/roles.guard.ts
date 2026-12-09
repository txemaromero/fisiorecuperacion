import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiErrorCode, type Role } from '@e-rehab/shared';
import type { Request } from 'express';
import { ApiException } from '../../common/api-exception';
import type { AuthPrincipal } from '../auth.types';
import { ROLES_KEY } from '../decorators/roles.decorator';

/** Guard global de rols (`@Roles(...)`). S'executa després de `JwtAuthGuard`. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    // El xat en temps real s'autentica en connectar-se (ChatGateway): aquí només les peticions HTTP.
    if (context.getType() !== 'http') return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;

    const user = context.switchToHttp().getRequest<Request & { user?: AuthPrincipal }>().user;
    if (!user || !roles.includes(user.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: 'No tens permís per fer aquesta acció',
        es: 'No tienes permiso para hacer esta acción',
        en: 'You don’t have permission to do this',
      });
    }
    return true;
  }
}
