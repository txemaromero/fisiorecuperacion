import { applyDecorators } from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BODY_REGION_IDS,
  BodyView,
  CocreationGroup,
  CONTENT_STATUSES,
  type ContentStatus,
  type Locale,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';

/** Text curt traduïble (noms, títols). El català és obligatori (ADR-024). */
export class I18nShortTextDto {
  @IsString()
  @Length(1, 200)
  ca: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  es?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  en?: string;
}

/** Text llarg traduïble (descripcions, precaucions). Pot ser buit. */
export class I18nLongTextDto {
  @IsString()
  @MaxLength(10_000)
  ca: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  es?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  en?: string;
}

/** Etiquetes de cerca: fins a 20, de 40 caràcters com a màxim. */
const IsTags = (): PropertyDecorator =>
  applyDecorators(
    IsArray(),
    ArrayMaxSize(20),
    IsString({ each: true }),
    MaxLength(40, { each: true }),
  );

export class CreateZoneDto {
  @Matches(/^[a-z0-9-]{2,40}$/, { message: 'slug: minúscules, xifres i guions' })
  slug: string;

  @ValidateNested()
  @Type(() => I18nShortTextDto)
  name: I18nShortTextDto;

  @IsArray()
  @ArrayMaxSize(20)
  @IsIn(BODY_REGION_IDS, {
    each: true,
    message: 'svgRegionIds: regions del mapa corporal (BODY_REGION_IDS)',
  })
  svgRegionIds: string[];

  @IsIn(Object.values(BodyView))
  view: BodyView;

  @IsIn(Object.values(CocreationGroup))
  cocreationGroup: CocreationGroup;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;
}

export class UpdateZoneDto extends PartialType(CreateZoneDto) {}

export class CreateTreatmentDto {
  @IsUUID()
  zoneId: string;

  @ValidateNested()
  @Type(() => I18nShortTextDto)
  pathology: I18nShortTextDto;

  @ValidateNested()
  @Type(() => I18nShortTextDto)
  name: I18nShortTextDto;

  @ValidateNested()
  @Type(() => I18nLongTextDto)
  description: I18nLongTextDto;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  phase?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  order?: number;

  /** Fonts i evidència (Markdown). */
  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  sources?: string | null;

  @IsOptional()
  @IsTags()
  tags?: string[];
}

export class UpdateTreatmentDto extends PartialType(CreateTreatmentDto) {}

export class ExerciseLoadDto {
  @IsOptional() @IsInt() @Min(1) @Max(20) sets?: number;
  @IsOptional() @IsInt() @Min(1) @Max(200) reps?: number;
  @IsOptional() @IsInt() @Min(1) @Max(3600) durationSec?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) restSec?: number;
  @IsOptional() @IsInt() @Min(1) @Max(7) perWeek?: number;
}

/** Subtítols d'un idioma: un fitxer SUBTITLE ja pujat i confirmat (ADR-083). */
export class ExerciseSubtitleDto {
  @IsIn(SUPPORTED_LOCALES)
  locale: Locale;

  @IsUUID()
  assetId: string;
}

export class CreateExerciseDto {
  @ValidateNested()
  @Type(() => I18nShortTextDto)
  title: I18nShortTextDto;

  @ValidateNested()
  @Type(() => I18nLongTextDto)
  description: I18nLongTextDto;

  @ValidateNested()
  @Type(() => I18nLongTextDto)
  precautions: I18nLongTextDto;

  @ValidateNested()
  @Type(() => ExerciseLoadDto)
  defaultLoad: ExerciseLoadDto;

  /** Vídeo pujat (MediaAsset READY de tipus VIDEO). */
  @IsOptional()
  @IsUUID()
  videoAssetId?: string | null;

  /** Alternativa: vídeo extern amb llicència (HTTPS). */
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  videoUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  videoLicense?: string | null;

  @IsOptional()
  @IsUUID()
  thumbnailAssetId?: string | null;

  /** Subtítols per idioma (com a molt un per idioma). Si s'envien, substitueixen els anteriors. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SUPPORTED_LOCALES.length)
  @ArrayUnique((subtitle: ExerciseSubtitleDto) => subtitle.locale)
  @ValidateNested({ each: true })
  @Type(() => ExerciseSubtitleDto)
  subtitles?: ExerciseSubtitleDto[];

  @IsOptional()
  @IsTags()
  tags?: string[];
}

export class UpdateExerciseDto extends PartialType(CreateExerciseDto) {}

export class SetTreatmentExercisesDto {
  /** Exercicis del tractament, en l'ordre en què es fan. */
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  exerciseIds: string[];
}

export class TransitionDto {
  @IsIn(CONTENT_STATUSES)
  to: ContentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

export class CatalogListQueryDto {
  @IsOptional()
  @IsIn(CONTENT_STATUSES)
  status?: ContentStatus;

  @IsOptional()
  @IsUUID()
  zoneId?: string;
}
