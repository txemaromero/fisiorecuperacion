import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ASSESSMENT_KINDS,
  ASSESSMENT_LIMITS,
  type AssessmentComparison,
  type AssessmentData,
  type AssessmentKind,
  type AssessmentView,
} from '@e-rehab/shared';
import { IsIn, IsObject, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReqContext, type RequestContext } from '../common/request-context';
import { AssessmentsService } from './assessments.service';

/** Valoració clínica: el contingut (`data`) es valida amb l'esquema compartit (`validateAssessment`). */
export class AssessmentDto {
  @IsIn(ASSESSMENT_KINDS)
  kind: AssessmentKind;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  assessedOn: string;

  @IsOptional()
  @IsUUID()
  planId?: string | null;

  @IsObject()
  data: AssessmentData;

  @IsOptional()
  @IsString()
  @MaxLength(ASSESSMENT_LIMITS.notesMax)
  notes?: string | null;
}

@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo/patients/:patientId/assessments')
export class AssessmentsController {
  constructor(private readonly assessments: AssessmentsService) {}

  @Get()
  list(
    @Param('patientId') patientId: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<AssessmentView[]> {
    return this.assessments.list(principal, patientId, ctx);
  }

  @Get('compare')
  compare(
    @Param('patientId') patientId: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<AssessmentComparison> {
    return this.assessments.compare(principal, patientId, ctx);
  }

  @Post()
  create(
    @Param('patientId') patientId: string,
    @Body() dto: AssessmentDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<AssessmentView> {
    return this.assessments.create(principal, patientId, dto, ctx);
  }

  @Put(':id')
  update(
    @Param('patientId') patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssessmentDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<AssessmentView> {
    return this.assessments.update(principal, patientId, id, dto, ctx);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('patientId') patientId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.assessments.remove(principal, patientId, id, ctx);
  }
}
