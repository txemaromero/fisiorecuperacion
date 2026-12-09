import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import {
  DEFAULT_LOCALE,
  type I18nText,
  isSupportedLocale,
  type Locale,
  localeFromHeader,
} from '@e-rehab/shared';
import type { Request } from 'express';

/** Idioma d'un paràmetre `?locale=` (català si no n'hi ha o no és suportat). */
export function parseLocale(value?: string): Locale {
  return value && isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * Text en l'idioma demanat amb alternativa en català (ADR-024). Accepta el valor tal com surt d'una
 * columna `Json` de Prisma.
 */
export function resolveText(value: unknown, locale: Locale): string {
  if (!value || typeof value !== 'object') return '';
  const text = value as Partial<I18nText>;
  return text[locale]?.trim() || text.ca || '';
}

/**
 * Idioma de la petició (ADR-052): `?locale=` si n'hi ha; si no, el primer suportat d'`Accept-Language`
 * (la app l'envia sempre amb l'idioma triat); si no, el català.
 */
export function requestLocale(req: Pick<Request, 'query' | 'headers'>): Locale {
  const query = req.query?.['locale'];
  if (typeof query === 'string' && isSupportedLocale(query)) return query;
  return localeFromHeader(req.headers['accept-language']) ?? DEFAULT_LOCALE;
}

export const ReqLocale = createParamDecorator((_: unknown, ctx: ExecutionContext): Locale =>
  requestLocale(ctx.switchToHttp().getRequest<Request>()),
);
