import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  CONSENT_TYPES,
  type ConsentType,
  type Locale,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';

const normalizeEmail = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class ConsentDecisionDto {
  @IsIn(CONSENT_TYPES)
  type: ConsentType;

  @IsBoolean()
  granted: boolean;

  /** Text legal que l'usuari ha vist (obligatori per donar un consentiment obligatori). */
  @IsOptional()
  @IsUUID()
  documentId?: string;
}

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  password: string;

  @Transform(trim)
  @IsString()
  @Length(1, 120)
  fullName: string;

  /** Data de naixement (AAAA-MM-DD). Amb menys de 16 anys cal un tutor (RF-LEG-2). */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'birthDate ha de tenir el format AAAA-MM-DD' })
  birthDate: string;

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: Locale;

  /** Decisions sobre els 6 consentiments (els 4 obligatoris s'han d'acceptar, excepte els menors). */
  @IsArray()
  @ArrayMaxSize(CONSENT_TYPES.length)
  @ValidateNested({ each: true })
  @Type(() => ConsentDecisionDto)
  consents: ConsentDecisionDto[];

  /** Email de la mare, el pare o el tutor legal (obligatori per als menors de 16 anys). */
  @IsOptional()
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  guardianEmail?: string;
}

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class EmailDto {
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email: string;
}

export class TokenDto {
  @IsString()
  @Length(20, 200)
  token: string;
}

export class ResetPasswordDto extends TokenDto {
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  password: string;
}

/** Només l'app nativa envia el refresh token al cos; els clients web el porten en una cookie. */
export class RefreshDto {
  @IsOptional()
  @IsString()
  @Length(20, 200)
  refreshToken?: string;
}

export class UpdateConsentsDto {
  @IsArray()
  @ArrayMaxSize(CONSENT_TYPES.length)
  @ValidateNested({ each: true })
  @Type(() => ConsentDecisionDto)
  consents: ConsentDecisionDto[];
}

export class GoogleDto {
  /** ID token que retorna Google Identity Services (web) o el connector natiu (Fase 9). */
  @IsString()
  @Length(20, 4096)
  idToken: string;
}

export class GoogleCompleteDto {
  @IsString()
  @Length(20, 200)
  signupToken: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'birthDate ha de tenir el format AAAA-MM-DD' })
  birthDate: string;

  /** Opcional: si no s'envia, es fa servir el nom del compte de Google. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  fullName?: string;

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: Locale;

  @IsArray()
  @ArrayMaxSize(CONSENT_TYPES.length)
  @ValidateNested({ each: true })
  @Type(() => ConsentDecisionDto)
  consents: ConsentDecisionDto[];

  @IsOptional()
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  guardianEmail?: string;
}

/** Token del pas intermedi entre la contrasenya i el segon factor. */
export class MfaTokenDto {
  @IsString()
  @Length(20, 2048)
  mfaToken: string;
}

export class TotpEnableDto extends MfaTokenDto {
  @IsString()
  @Matches(/^\s*\d{3}\s?\d{3}\s*$/, { message: 'code ha de tenir 6 xifres' })
  code: string;
}

/** Cal enviar el codi de l'app autenticadora o un dels codis de recuperació. */
export class TotpVerifyDto extends MfaTokenDto {
  @IsOptional()
  @IsString()
  @Matches(/^\s*\d{3}\s?\d{3}\s*$/, { message: 'code ha de tenir 6 xifres' })
  code?: string;

  @IsOptional()
  @IsString()
  @Length(10, 20)
  recoveryCode?: string;
}
