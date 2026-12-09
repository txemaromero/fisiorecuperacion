import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDefined,
  IsIn,
  IsISO8601,
  IsObject,
  IsOptional,
  IsUUID,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  type Answers,
  FEEDBACK_MAX_ATTACHMENTS,
  SYNC_MAX_OPERATIONS,
  SyncOperationType,
} from '@e-rehab/shared';
import { CompleteSessionDto, FeedbackDto } from '../plans/dto/plans.dto';

const isSessionOperation = (op: SyncOperationDto) =>
  op.type !== SyncOperationType.QUESTIONNAIRE_RESPONSE;

export class SyncCompleteDto extends CompleteSessionDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  startedAt?: string;
}

/** Respostes del qüestionari final des de la cua (ADR-086). Les valida `QuestionnairesService`. */
export class SyncQuestionnaireResponseDto {
  @IsUUID()
  questionnaireId: string;

  @IsUUID()
  planId: string;

  @IsObject()
  answers: Answers;
}

/** Adjunts ja confirmats que s'afegeixen a una valoració enviada (ADR-087). */
export class SyncFeedbackAttachmentsDto {
  @IsUUID()
  feedbackId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(FEEDBACK_MAX_ATTACHMENTS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  attachmentIds: string[];
}

/** Una operació de la cua sense connexió (ADR-046). */
export class SyncOperationDto {
  @IsUUID()
  id: string;

  @IsIn(Object.values(SyncOperationType))
  type: SyncOperationType;

  /** Només en les operacions d'una sessió. */
  @ValidateIf(isSessionOperation)
  @IsUUID()
  sessionId?: string;

  @IsISO8601({ strict: true })
  occurredAt: string;

  @ValidateIf((op: SyncOperationDto) => op.type === SyncOperationType.SESSION_COMPLETE)
  @IsDefined()
  @ValidateNested()
  @Type(() => SyncCompleteDto)
  complete?: SyncCompleteDto;

  @ValidateIf((op: SyncOperationDto) => op.type === SyncOperationType.SESSION_FEEDBACK)
  @IsDefined()
  @ValidateNested()
  @Type(() => FeedbackDto)
  feedback?: FeedbackDto;

  @ValidateIf((op: SyncOperationDto) => op.type === SyncOperationType.QUESTIONNAIRE_RESPONSE)
  @IsDefined()
  @ValidateNested()
  @Type(() => SyncQuestionnaireResponseDto)
  response?: SyncQuestionnaireResponseDto;

  @ValidateIf((op: SyncOperationDto) => op.type === SyncOperationType.FEEDBACK_ATTACHMENTS)
  @IsDefined()
  @ValidateNested()
  @Type(() => SyncFeedbackAttachmentsDto)
  attach?: SyncFeedbackAttachmentsDto;
}

export class SyncRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(SYNC_MAX_OPERATIONS)
  @ValidateNested({ each: true })
  @Type(() => SyncOperationDto)
  operations: SyncOperationDto[];
}
