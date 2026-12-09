import {
  type CustomDecorator,
  type ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import {
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';

const STRICT_RATE_LIMIT = 'erehab:strict-rate-limit';

/**
 * Límit estricte per IP (`AUTH_RATE_LIMIT_PER_MINUTE`, el limitador `auth`): autenticació i rutes
 * públiques on algú podria provar credencials o codis (ADR-017, ADR-067).
 */
export const StrictRateLimit = (): CustomDecorator<string> => SetMetadata(STRICT_RATE_LIMIT, true);

function isStrict(context: ExecutionContext): boolean {
  const onHandler = Reflect.getMetadata(STRICT_RATE_LIMIT, context.getHandler()) as unknown;
  const onClass = Reflect.getMetadata(STRICT_RATE_LIMIT, context.getClass()) as unknown;
  return Boolean(onHandler ?? onClass);
}

/**
 * Dos limitadors per IP en finestres d'un minut: `global`, per a tota l'API, i `auth`, només a les
 * rutes amb `@StrictRateLimit()`. Es poden desactivar en una ruta amb `@SkipThrottle({ auth: true })`.
 * Els comptadors van a `storage`: a l'API, `PgThrottlerStorage`, compartit entre instàncies (ADR-085).
 */
export function throttlerOptions(
  perMinute: number,
  strictPerMinute: number,
  storage?: ThrottlerStorage,
): ThrottlerModuleOptions {
  return {
    ...(storage && { storage }),
    throttlers: [
      { name: 'global', ttl: 60_000, limit: perMinute },
      {
        name: 'auth',
        ttl: 60_000,
        limit: strictPerMinute,
        skipIf: (context) => !isStrict(context),
      },
    ],
  };
}

/** El limitador de Nest, només per a les peticions HTTP (el xat en temps real té els seus límits). */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  override canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return Promise.resolve(true);
    return super.canActivate(context);
  }
}
