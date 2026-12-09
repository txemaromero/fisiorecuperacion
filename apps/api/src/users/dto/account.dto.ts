import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  DataRightsRequestType,
  type Locale,
  PROFILE_LIMITS,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** `PATCH /me` (RF-12). `null` esborra els camps opcionals del perfil. */
export class UpdateProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(PROFILE_LIMITS.fullName.max)
  fullName?: string;

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: Locale;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(PROFILE_LIMITS.heightCm.min)
  @Max(PROFILE_LIMITS.heightCm.max)
  heightCm?: number | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(PROFILE_LIMITS.weightKg.min)
  @Max(PROFILE_LIMITS.weightKg.max)
  weightKg?: number | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(PROFILE_LIMITS.usualSport.max)
  usualSport?: string | null;
}

export class EmailChangeDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class TokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token: string;
}

/** `DELETE /me`: la contrasenya o, en un compte sense contrasenya, la paraula de confirmació. */
export class DeleteAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  confirmation?: string;
}

export class DataRightsRequestDto {
  @IsIn(Object.values(DataRightsRequestType))
  type: DataRightsRequestType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  message?: string;
}

export class ExportQueryDto {
  @IsOptional()
  @IsIn(['json', 'pdf'])
  format?: 'json' | 'pdf';
}
