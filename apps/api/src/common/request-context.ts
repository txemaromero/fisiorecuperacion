import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** Dades de la petició que es desen amb els consentiments, les sessions i l'auditoria. */
export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
  /** Identificador del dispositiu que envia l'app (`X-Device-Id`), si n'hi ha. */
  deviceId: string | null;
}

export function requestContextOf(req: Request): RequestContext {
  return {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 300) ?? null,
    deviceId: req.get('x-device-id')?.slice(0, 200) ?? null,
  };
}

export const ReqContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestContext =>
    requestContextOf(ctx.switchToHttp().getRequest<Request>()),
);
