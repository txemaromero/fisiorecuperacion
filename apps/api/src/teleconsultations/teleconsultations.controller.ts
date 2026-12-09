import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HealthConsentGuard } from '../consents/health-consent.guard';
import type { TeleconsultationView } from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReqContext, type RequestContext } from '../common/request-context';
import {
  CancelTeleconsultationDto,
  ProposeTeleconsultationDto,
  RequestTeleconsultationDto,
  ScheduleTeleconsultationDto,
  TeleconsultationOutcomeDto,
  TeleconsultationsQueryDto,
} from './dto/teleconsultations.dto';
import { TeleconsultationsService } from './teleconsultations.service';

/** Tele-consultes del pacient (RF-11). */
@ApiTags('teleconsultations')
@ApiBearerAuth()
@UseGuards(HealthConsentGuard)
@Roles('PATIENT')
@Controller('teleconsultations')
export class TeleconsultationsController {
  constructor(private readonly teleconsultations: TeleconsultationsService) {}

  @Get()
  list(@CurrentUser() user: AuthPrincipal): Promise<TeleconsultationView[]> {
    return this.teleconsultations.listForPatient(user.id);
  }

  @Post()
  request(
    @Body() dto: RequestTeleconsultationDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.request(user, dto);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelTeleconsultationDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.cancelByPatient(user, id, dto);
  }
}

/** Agenda de tele-consultes al backoffice (RF-BO-4). Tot passa per PatientAccessService. */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo')
export class BoTeleconsultationsController {
  constructor(private readonly teleconsultations: TeleconsultationsService) {}

  @Get('teleconsultations')
  list(
    @Query() query: TeleconsultationsQueryDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    return this.teleconsultations.staffList(actor, query.status, ctx);
  }

  @Get('patients/:id/teleconsultations')
  forPatient(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    return this.teleconsultations.forPatient(actor, id, ctx);
  }

  @Post('teleconsultations')
  propose(
    @Body() dto: ProposeTeleconsultationDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.propose(actor, dto, ctx);
  }

  @Post('teleconsultations/:id/schedule')
  @HttpCode(HttpStatus.OK)
  schedule(
    @Param('id') id: string,
    @Body() dto: ScheduleTeleconsultationDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.schedule(actor, id, dto, ctx);
  }

  @Post('teleconsultations/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id') id: string,
    @Body() dto: CancelTeleconsultationDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.cancelByStaff(actor, id, dto, ctx);
  }

  @Post('teleconsultations/:id/outcome')
  @HttpCode(HttpStatus.OK)
  outcome(
    @Param('id') id: string,
    @Body() dto: TeleconsultationOutcomeDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    return this.teleconsultations.outcome(actor, id, dto, ctx);
  }
}
