import { HttpException, HttpStatus } from '@nestjs/common';
import { type ApiErrorBody, ApiErrorCode, type Locale } from '@e-rehab/shared';

/** Missatge d'error en cada idioma (ADR-089): el compilador obliga a donar-los tots tres. */
export type ErrorText = Readonly<Record<Locale, string>>;

/**
 * Excepció amb un codi d'error estable (`ApiErrorCode`) que els clients poden interpretar. El cos per
 * defecte (`getResponse()`, `message`) és en català, que és el que surt als registres i a la CLI; el
 * filtre respon amb `bodyFor` en l'idioma de la petició.
 */
export class ApiException extends HttpException {
  constructor(
    status: HttpStatus,
    code: ApiErrorCode,
    readonly text: ErrorText,
    details?: Record<string, unknown>,
  ) {
    const body: ApiErrorBody = {
      statusCode: status,
      code,
      message: text.ca,
      ...(details && { details }),
    };
    super(body, status);
  }

  /** Cos de l'error en un idioma. */
  bodyFor(locale: Locale): ApiErrorBody {
    return { ...(this.getResponse() as ApiErrorBody), message: this.text[locale] };
  }
}

export const invalidToken = (): ApiException =>
  new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.INVALID_TOKEN, {
    ca: "L'enllaç no és vàlid o ha caducat",
    es: 'El enlace no es válido o ha caducado',
    en: 'The link is not valid or has expired',
  });
