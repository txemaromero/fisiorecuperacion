import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { type ApiErrorBody, ApiErrorCode, errorText } from '@e-rehab/shared';
import type { Request, Response } from 'express';
import { ApiException } from './api-exception';
import { requestLocale } from './locale';

const CODE_BY_STATUS: Partial<Record<number, ApiErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ApiErrorCode.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: ApiErrorCode.SESSION_EXPIRED,
  [HttpStatus.FORBIDDEN]: ApiErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ApiErrorCode.NOT_FOUND,
  [HttpStatus.TOO_MANY_REQUESTS]: ApiErrorCode.RATE_LIMITED,
};

/**
 * Normalitza totes les `HttpException` al format `ApiErrorBody` ({ statusCode, code, message }) en
 * l'idioma de la petició (ADR-089). Les que no són `ApiException` (una ruta que no existeix, el límit de
 * peticions) porten el text genèric del codi. Les excepcions no HTTP les gestiona Nest (500 sense detalls).
 */
@Catch(HttpException)
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): void {
    const status = exception.getStatus();
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const locale = requestLocale(http.getRequest<Request>());

    if (exception instanceof ApiException) {
      res.status(status).json(exception.bodyFor(locale));
      return;
    }

    const response = exception.getResponse();
    if (typeof response === 'object' && response !== null && 'code' in response) {
      res.status(status).json(response);
      return;
    }

    const code = CODE_BY_STATUS[status] ?? ApiErrorCode.INTERNAL_ERROR;
    const body: ApiErrorBody = { statusCode: status, code, message: errorText(code, locale) };
    res.status(status).json(body);
  }
}
