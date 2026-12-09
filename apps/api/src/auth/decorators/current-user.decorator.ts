import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthPrincipal } from '../auth.types';

/** Usuari autenticat de la petició. A les rutes públiques pot ser `undefined`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal | undefined =>
    ctx.switchToHttp().getRequest<Request & { user?: AuthPrincipal }>().user,
);
