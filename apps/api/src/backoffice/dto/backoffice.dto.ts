import { Type } from 'class-transformer';
import {
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentType,
  type Locale,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';

export class AssignPhysioDto {
  @IsUUID()
  physioId: string;
}

/** Versió nova d'un text legal (RF-BO-7). En publicar-la, els usuaris l'hauran de tornar a acceptar. */
export class PublishLegalDto {
  @IsIn(LEGAL_DOCUMENT_TYPES)
  type: LegalDocumentType;

  @Matches(/^\d+\.\d+(\.\d+)?$/, { message: 'version ha de tenir el format 1.0 o 1.0.1' })
  version: string;

  @IsIn(SUPPORTED_LOCALES)
  locale: Locale;

  @IsString()
  @Length(1, 200)
  title: string;

  /** Markdown amb els placeholders {{ENTITAT}}, {{ADREÇA}} i {{EMAIL_DPD}}. */
  @IsString()
  @Length(1, 200_000)
  body: string;

  /** Data d'entrada en vigor (per defecte, ara). Fins aleshores continua vigent l'anterior. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  publishedAt?: Date;
}

export class AuditQueryDto {
  @IsOptional()
  @IsUUID()
  subjectUserId?: string;

  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  /** Entrades anteriors a aquesta data (paginació cap enrere). */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  before?: Date;

  /** Entrades d'aquesta data en endavant. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  after?: Date;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
