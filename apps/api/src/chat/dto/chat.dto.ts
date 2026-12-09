import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsISO8601,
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
  MESSAGE_MAX_LENGTH,
  QUICK_REPLY_BODY_MAX,
  QUICK_REPLY_TITLE_MAX,
  type SendableKind,
} from '@e-rehab/shared';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CLOSE_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

export class SendMessageDto {
  /** Generat al client: reenviar-lo no el duplica. */
  @IsUUID()
  id: string;

  @IsIn(['TEXT', 'ATTACHMENT', 'EXERCISE_CARD', 'LINK'])
  kind: SendableKind;

  @IsOptional()
  @IsString()
  @MaxLength(MESSAGE_MAX_LENGTH)
  body?: string;

  @IsOptional()
  @IsUUID()
  attachmentId?: string;

  @IsOptional()
  @IsUUID()
  exerciseId?: string;

  /** Només https (ADR-040). */
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2000)
  linkUrl?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  linkTitle?: string;

  /** Sessió del pla de la qual es parla («Observacions», RF-08). */
  @IsOptional()
  @IsUUID()
  sessionId?: string;
}

export class MessagesQueryDto {
  /** Missatges anteriors a aquest instant (paginació cap enrere). */
  @IsOptional()
  @IsISO8601()
  before?: string;
}

export class ChatSettingsDto {
  /** Dies ISO (1 = dilluns … 7 = diumenge). Buit = sempre tancat. */
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  openDays: number[];

  @Matches(TIME, { message: 'openTime ha de tenir el format HH:mm' })
  openTime: string;

  @Matches(CLOSE_TIME, { message: 'closeTime ha de tenir el format HH:mm (o 24:00)' })
  closeTime: string;

  @IsInt()
  @Min(1)
  @Max(336)
  slaHours: number;
}

/** Resposta pròpia: un sol text (es desa com a `{ ca }`, ADR-084). */
export class QuickReplyDto {
  @IsString()
  @Length(1, QUICK_REPLY_TITLE_MAX)
  title: string;

  @IsString()
  @Length(1, QUICK_REPLY_BODY_MAX)
  body: string;
}

/** Títol traduïble d'una resposta compartida: el català és obligatori. */
export class QuickReplyTitleDto {
  @IsString()
  @Length(1, QUICK_REPLY_TITLE_MAX)
  ca: string;

  @IsOptional()
  @IsString()
  @MaxLength(QUICK_REPLY_TITLE_MAX)
  es?: string;

  @IsOptional()
  @IsString()
  @MaxLength(QUICK_REPLY_TITLE_MAX)
  en?: string;
}

/** Text traduïble d'una resposta compartida: el català és obligatori. */
export class QuickReplyBodyDto {
  @IsString()
  @Length(1, QUICK_REPLY_BODY_MAX)
  ca: string;

  @IsOptional()
  @IsString()
  @MaxLength(QUICK_REPLY_BODY_MAX)
  es?: string;

  @IsOptional()
  @IsString()
  @MaxLength(QUICK_REPLY_BODY_MAX)
  en?: string;
}

/** Resposta compartida per tot l'equip, en català i, si es vol, en castellà i anglès (ADR-084). */
export class SharedQuickReplyDto {
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => QuickReplyTitleDto)
  title: QuickReplyTitleDto;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => QuickReplyBodyDto)
  body: QuickReplyBodyDto;
}
