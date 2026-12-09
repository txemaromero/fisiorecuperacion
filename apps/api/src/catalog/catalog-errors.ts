import { HttpStatus } from '@nestjs/common';
import { ApiErrorCode } from '@e-rehab/shared';
import { ApiException, type ErrorText } from '../common/api-exception';

const NOT_FOUND_TEXT = {
  zone: { ca: 'Zona no trobada', es: 'Zona no encontrada', en: 'Area not found' },
  treatment: {
    ca: 'Tractament no trobat',
    es: 'Tratamiento no encontrado',
    en: 'Treatment not found',
  },
  exercise: { ca: 'Exercici no trobat', es: 'Ejercicio no encontrado', en: 'Exercise not found' },
} as const satisfies Record<string, ErrorText>;

/** 404 d'una entitat del catàleg, en cada idioma (ADR-089). */
export const catalogNotFound = (what: keyof typeof NOT_FOUND_TEXT): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, NOT_FOUND_TEXT[what]);
