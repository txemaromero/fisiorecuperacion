import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CALENDAR_COLORS,
  FEEDBACK_MAX_ATTACHMENTS,
  NOTIFICATION_ADVANCES,
  NOTIFICATION_SOUNDS,
  type NotificationAdvance,
  type NotificationSound,
  PlanDecision,
  RATING_MAX,
  RATING_MIN,
  ResolutionAction,
} from '@e-rehab/shared';
import { ExerciseLoadDto } from '../../catalog/dto/catalog.dto';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ExerciseOverrideDto {
  @IsUUID()
  exerciseId: string;

  @ValidateNested()
  @Type(() => ExerciseLoadDto)
  load: ExerciseLoadDto;
}

export class PlanPhaseDto {
  @IsUUID()
  treatmentId: string;

  @IsInt()
  @Min(1)
  @Max(365)
  durationDays: number;

  /** Dies ISO (1 = dilluns … 7 = diumenge). */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays: number[];

  @Matches(TIME, { message: 'suggestedTime ha de tenir el format HH:mm' })
  suggestedTime: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxSessions?: number | null;

  /** Passa a la fase següent en fer aquest nombre de sessions. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  advanceAfterSessions?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ExerciseOverrideDto)
  overrides?: ExerciseOverrideDto[];
}

export class CreatePlanDto {
  @IsUUID()
  patientId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  goal?: string;

  /** Primer dia (AAAA-MM-DD, hora local). No pot ser anterior a avui. */
  @Matches(DATE, { message: 'startDate ha de tenir el format AAAA-MM-DD' })
  startDate: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PlanPhaseDto)
  phases: PlanPhaseDto[];
}

export class UpdatePlanDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  goal?: string;

  /** Pausar o reprendre el pla. */
  @IsOptional()
  @IsIn(['ACTIVE', 'PAUSED'])
  status?: 'ACTIVE' | 'PAUSED';
}

/** Canvis d'una fase: es regeneren només les sessions futures pendents (RF-BO-2). */
export class UpdatePlanPhaseDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @IsOptional()
  @Matches(TIME, { message: 'suggestedTime ha de tenir el format HH:mm' })
  suggestedTime?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  maxSessions?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  advanceAfterSessions?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ExerciseOverrideDto)
  overrides?: ExerciseOverrideDto[];
}

export class PlanDecisionDto {
  @IsIn(Object.values(PlanDecision))
  decision: PlanDecision;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class CompleteSessionDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ExerciseDoneDto)
  exercises: ExerciseDoneDto[];
}

export class ExerciseDoneDto {
  @IsUUID()
  id: string;

  @IsBoolean()
  done: boolean;
}

export class FeedbackDto {
  /** Generat al client: permet reenviar-lo sense duplicar-lo (cua sense connexió, Fase 6). */
  @IsUUID()
  id: string;

  @IsInt()
  @Min(RATING_MIN)
  @Max(RATING_MAX)
  rating: number;

  @IsBoolean()
  hasDoubt: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  /** Fotos o vídeos ja pujats a aquesta sessió (ADR-044). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(FEEDBACK_MAX_ATTACHMENTS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  attachmentIds?: string[];
}

export class ResolveAlertDto {
  @IsIn(Object.values(ResolutionAction))
  action: ResolutionAction;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class AlertsQueryDto {
  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED'])
  status?: 'OPEN' | 'RESOLVED';
}

export class SessionsQueryDto {
  @Matches(DATE)
  from: string;

  @Matches(DATE)
  to: string;
}

export class QuestionnaireResponseDto {
  @IsUUID()
  planId: string;

  /** { idPregunta: valor } (es validen contra la plantilla). */
  @IsObject()
  answers: Record<string, number | boolean | string>;
}

export class PreferencesDto {
  @IsOptional()
  @IsIn(CALENDAR_COLORS)
  calendarColor?: string;

  @IsOptional()
  @IsIn(['NORMAL', 'LARGE'])
  calendarSize?: 'NORMAL' | 'LARGE';

  @IsOptional()
  @IsBoolean()
  notificationsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  soundEnabled?: boolean;

  @IsOptional()
  @IsIn(NOTIFICATION_SOUNDS)
  soundName?: NotificationSound;

  @IsOptional()
  @IsIn(NOTIFICATION_ADVANCES)
  advanceMinutes?: NotificationAdvance;
}
