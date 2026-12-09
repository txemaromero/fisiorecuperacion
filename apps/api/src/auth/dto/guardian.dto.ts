import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import { CONSENT_TYPES, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@e-rehab/shared';
import { ConsentDecisionDto } from './auth.dto';

export class AcceptGuardianInvitationDto {
  /** Consentiments que el tutor accepta en nom del menor (els 4 obligatoris). */
  @IsArray()
  @ArrayMaxSize(CONSENT_TYPES.length)
  @ValidateNested({ each: true })
  @Type(() => ConsentDecisionDto)
  consents: ConsentDecisionDto[];

  /** Només si el tutor encara no té compte: es crea amb l'email de la invitació. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH)
  password?: string;
}
