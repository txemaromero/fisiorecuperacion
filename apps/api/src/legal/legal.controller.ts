import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentResponse,
  type LegalDocumentSummary,
  type LegalDocumentType,
  type Locale,
} from '@e-rehab/shared';
import { Public } from '../auth/decorators/public.decorator';
import { ApiException } from '../common/api-exception';
import { ReqLocale } from '../common/locale';
import { LegalService } from './legal.service';

/** Accepta `TERMS`, `terms` o `informed-consent` (URLs llegibles). */
export function parseLegalType(value: string): LegalDocumentType | null {
  const normalized = value.toUpperCase().replaceAll('-', '_');
  return (LEGAL_DOCUMENT_TYPES as readonly string[]).includes(normalized)
    ? (normalized as LegalDocumentType)
    : null;
}

@ApiTags('legal')
@Public()
@Controller('legal')
export class LegalController {
  constructor(private readonly legal: LegalService) {}

  /** Textos legals vigents (sense el cos), per mostrar-los al registre. */
  @Get()
  @ApiOkResponse({ description: 'Versió vigent de cada text legal.' })
  list(@ReqLocale() locale: Locale): Promise<LegalDocumentSummary[]> {
    return this.legal.listCurrent(locale);
  }

  @Get(':type/latest')
  @ApiOkResponse({ description: 'Text legal vigent, en Markdown.' })
  async latest(
    @Param('type') rawType: string,
    @ReqLocale() locale: Locale,
  ): Promise<LegalDocumentResponse> {
    const type = parseLegalType(rawType);
    const doc = type && (await this.legal.getCurrent(type, locale));
    if (!doc) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Text legal no trobat',
        es: 'Texto legal no encontrado',
        en: 'Legal text not found',
      });
    }
    return doc;
  }
}
