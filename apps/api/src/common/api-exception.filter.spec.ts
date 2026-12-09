import { type ArgumentsHost, HttpStatus, NotFoundException } from '@nestjs/common';
import { ApiErrorCode } from '@e-rehab/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiException } from './api-exception';
import { ApiExceptionFilter } from './api-exception.filter';

const planNotFound = () =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Pla no trobat',
    es: 'Plan no encontrado',
    en: 'Plan not found',
  });

/** Passa l'excepció pel filtre amb aquesta petició i torna el que respon. */
function respond(
  exception: Parameters<ApiExceptionFilter['catch']>[0],
  req: { headers?: Record<string, string>; query?: Record<string, string> } = {},
) {
  const json = vi.fn();
  const res = { status: vi.fn((_status: number) => ({ json })) };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ headers: req.headers ?? {}, query: req.query ?? {} }),
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
  new ApiExceptionFilter().catch(exception, host);
  return { status: res.status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] };
}

describe('ApiExceptionFilter (ADR-089)', () => {
  it('answers in the language of the request', () => {
    expect(respond(planNotFound(), { headers: { 'accept-language': 'es-ES,es;q=0.9' } })).toEqual({
      status: 404,
      body: { statusCode: 404, code: 'NOT_FOUND', message: 'Plan no encontrado' },
    });
    expect(respond(planNotFound(), { query: { locale: 'en' } }).body.message).toBe(
      'Plan not found',
    );
  });

  it('answers in Catalan by default and keeps the details', () => {
    const exception = new ApiException(
      HttpStatus.BAD_REQUEST,
      ApiErrorCode.VALIDATION_FAILED,
      { ca: 'Data no vàlida', es: 'Fecha no válida', en: 'Invalid date' },
      { field: 'date' },
    );
    expect(respond(exception, { headers: { 'accept-language': 'fr' } }).body).toEqual({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: 'Data no vàlida',
      details: { field: 'date' },
    });
    // El cos per defecte (registres, CLI) també és en català.
    expect(exception.message).toBe('Data no vàlida');
  });

  it('gives the other HTTP errors the generic text of their code', () => {
    const notFound = respond(new NotFoundException('Cannot GET /nowhere'), {
      headers: { 'accept-language': 'en' },
    });
    expect(notFound.body).toEqual({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'We couldn’t find what you are looking for.',
    });
    const bare = respond(new NotFoundException(), { headers: { 'accept-language': 'es' } });
    expect(bare.body.message).toBe('No se ha encontrado lo que buscas.');
  });
});
