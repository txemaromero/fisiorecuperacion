import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  MAX_PREFERRED_SLOTS,
  MeetingProviderKind,
  SlotPeriod,
  TELECONSULTATION_DURATIONS,
  TELECONSULTATION_REASON_MAX,
} from '@e-rehab/shared';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class PreferredSlotDto {
  @Matches(DATE, { message: 'date ha de tenir el format AAAA-MM-DD' })
  date: string;

  @IsIn(Object.values(SlotPeriod))
  period: SlotPeriod;
}

export class RequestTeleconsultationDto {
  @IsString()
  @Length(1, TELECONSULTATION_REASON_MAX)
  reason: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PREFERRED_SLOTS)
  @ValidateNested({ each: true })
  @Type(() => PreferredSlotDto)
  preferredSlots: PreferredSlotDto[];
}

export class CancelTeleconsultationDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ScheduleTeleconsultationDto {
  /** Dia i hora de Madrid. */
  @Matches(DATE, { message: 'date ha de tenir el format AAAA-MM-DD' })
  date: string;

  @Matches(TIME, { message: 'time ha de tenir el format HH:mm' })
  time: string;

  @IsInt()
  @IsIn([...TELECONSULTATION_DURATIONS])
  durationMinutes: number;

  @IsIn(Object.values(MeetingProviderKind))
  provider: MeetingProviderKind;

  /** Obligatori mentre el proveïdor no creï els enllaços sol (ADR-042). */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  meetingUrl?: string;
}

export class ProposeTeleconsultationDto extends ScheduleTeleconsultationDto {
  @IsUUID()
  patientId: string;

  @IsString()
  @Length(1, TELECONSULTATION_REASON_MAX)
  reason: string;
}

export class TeleconsultationOutcomeDto {
  @IsIn(['COMPLETED', 'NO_SHOW'])
  status: 'COMPLETED' | 'NO_SHOW';

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class TeleconsultationsQueryDto {
  @IsOptional()
  @IsIn(['REQUESTED', 'SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'])
  status?: 'REQUESTED' | 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
}
