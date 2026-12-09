import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { StudyGroup, StudySettings, StudyStatus } from '@e-rehab/shared';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import type { Response } from 'express';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReqContext, type RequestContext } from '../common/request-context';
import { StudyExportService } from './study-export.service';
import { StudyService } from './study.service';

export class StudySettingsDto implements StudySettings {
  @IsBoolean()
  enabled: boolean;

  @IsString()
  @Length(4, 100)
  seed: string;

  @IsInt()
  @Min(7)
  @Max(730)
  followUpDays: number;
}

export class EnrollDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  patientIds: string[];
}

export class ExportQueryDto {
  @IsOptional()
  @IsIn(['csv', 'json'])
  format?: 'csv' | 'json';
}

/** Mode estudi i exportació seudonimitzada (RF-BO-8, ADR-065): només l'administració. */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('bo')
export class StudyController {
  constructor(
    private readonly study: StudyService,
    private readonly exports: StudyExportService,
  ) {}

  @Get('study')
  status(
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<StudyStatus> {
    return this.study.status(principal, ctx);
  }

  @Put('study/settings')
  settings(
    @Body() dto: StudySettingsDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<StudySettings> {
    return this.study.updateSettings(principal, dto, ctx);
  }

  @Post('study/participants')
  @HttpCode(HttpStatus.OK)
  enroll(
    @Body() dto: EnrollDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<Record<string, StudyGroup>> {
    return this.study.enroll(principal, dto.patientIds, ctx);
  }

  @Delete('study/participants/:patientId')
  @HttpCode(HttpStatus.NO_CONTENT)
  withdraw(
    @Param('patientId', ParseUUIDPipe) patientId: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.study.withdraw(principal, patientId, ctx);
  }

  /** CSV o JSON sense identificadors directes (seudònim estable, edat per franges, dies relatius). */
  @Get('exports/study')
  async export(
    @Query() query: ExportQueryDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.exports.export(principal, query.format ?? 'csv', ctx);
    res
      .status(HttpStatus.OK)
      .setHeader('Content-Type', file.contentType)
      .setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
      .setHeader('Cache-Control', 'no-store')
      .send(file.body);
  }
}

@Module({
  controllers: [StudyController],
  providers: [StudyService, StudyExportService],
})
export class StudyModule {}
