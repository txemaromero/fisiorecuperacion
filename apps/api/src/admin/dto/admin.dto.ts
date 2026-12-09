import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsObject,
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
  type AppLinks,
  type I18nText,
  type Locale,
  PROFESSIONAL_ROLE_OPTIONS,
  type ProfessionalRole,
  type QuestionTemplate,
  ROLES,
  type Role,
  type Sponsor,
  SUPPORTED_LOCALES,
  type UploadLimits,
  UserStatus,
} from '@e-rehab/shared';

const URL_OPTIONS = { protocols: ['https', 'http'], require_protocol: true };

export class UsersQueryDto {
  @IsOptional()
  @IsIn(ROLES)
  role?: Role;

  @IsOptional()
  @IsIn(Object.values(UserStatus))
  status?: UserStatus;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class CreateProfessionalDto {
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @Length(2, 120)
  fullName: string;

  @IsIn(PROFESSIONAL_ROLE_OPTIONS)
  role: ProfessionalRole;

  @IsOptional()
  @IsIn(SUPPORTED_LOCALES)
  locale?: Locale;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  collegiateNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialty?: string | null;
}

export class RoleDto {
  @IsIn(PROFESSIONAL_ROLE_OPTIONS)
  role: ProfessionalRole;
}

class SocialLinkDto {
  @IsString()
  @Length(1, 40)
  network: string;

  @IsUrl(URL_OPTIONS)
  url: string;
}

export class AppLinksDto implements AppLinks {
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SocialLinkDto)
  social: SocialLinkDto[];

  @IsOptional()
  @IsUrl(URL_OPTIONS)
  appStore: string | null;

  @IsOptional()
  @IsUrl(URL_OPTIONS)
  googlePlay: string | null;

  @IsOptional()
  @IsEmail()
  supportEmail: string | null;

  @IsOptional()
  @IsUrl(URL_OPTIONS)
  website: string | null;
}

export class SponsorDto implements Sponsor {
  @IsString()
  @Length(1, 40)
  id: string;

  @IsString()
  @Length(1, 80)
  name: string;

  @IsOptional()
  @IsUrl(URL_OPTIONS)
  url: string | null;

  @IsUUID()
  logoAssetId: string;

  @IsBoolean()
  visible: boolean;
}

export class UploadLimitsDto implements UploadLimits {
  @IsNumber()
  @Min(1)
  @Max(2000)
  catalogVideoMb: number;

  @IsNumber()
  @Min(0.1)
  @Max(100)
  catalogImageMb: number;

  @IsNumber()
  @Min(1)
  @Max(2000)
  chatVideoMb: number;

  @IsNumber()
  @Min(0.1)
  @Max(100)
  chatImageMb: number;
}

/** Només es desa el que s'envia; `limits: null` torna als valors de l'entorn. */
export class AppSettingsDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => AppLinksDto)
  links?: AppLinksDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => SponsorDto)
  sponsors?: SponsorDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => UploadLimitsDto)
  limits?: UploadLimitsDto | null;
}

export class RightsQueryDto {
  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED'])
  status?: 'OPEN' | 'RESOLVED';
}

export class ResolveRightsDto {
  @IsString()
  @Length(1, 4000)
  resolution: string;
}

/** Les preguntes es validen al servei (`validateQuestions`). */
export class QuestionnaireVersionDto {
  @Matches(/^\d+\.\d+(\.\d+)?$/, { message: 'version ha de tenir el format 1.0 o 1.0.1' })
  version: string;

  @IsObject()
  title: I18nText;

  @IsArray()
  @ArrayMaxSize(40)
  questions: QuestionTemplate[];
}
