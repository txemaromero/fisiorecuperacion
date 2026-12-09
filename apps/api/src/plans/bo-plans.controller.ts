import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type AlertView,
  type BoPlanDetail,
  type Locale,
  type PlanView,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { AlertsService } from './alerts.service';
import {
  AlertsQueryDto,
  CreatePlanDto,
  PlanDecisionDto,
  ResolveAlertDto,
  UpdatePlanDto,
  UpdatePlanPhaseDto,
} from './dto/plans.dto';
import { PlansService } from './plans.service';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    }),
});

/** Plans i alertes al backoffice (RF-BO-2). Tot passa per PatientAccessService. */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo')
export class BoPlansController {
  constructor(
    private readonly plans: PlansService,
    private readonly alerts: AlertsService,
  ) {}

  @Post('plans')
  create(
    @Body() dto: CreatePlanDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.plans.create(actor, dto, ctx, locale);
  }

  @Get('patients/:id/plans')
  listForPatient(
    @Param('id', uuid) id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView[]> {
    return this.plans.listForPatient(actor, id, ctx, locale);
  }

  @Get('plans/:id')
  detail(
    @Param('id', uuid) id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<BoPlanDetail> {
    return this.plans.detail(actor, id, ctx, locale);
  }

  @Patch('plans/:id')
  update(
    @Param('id', uuid) id: string,
    @Body() dto: UpdatePlanDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.plans.update(actor, id, dto, ctx, locale);
  }

  @Patch('plans/:id/phases/:phaseId')
  updatePhase(
    @Param('id', uuid) id: string,
    @Param('phaseId', uuid) phaseId: string,
    @Body() dto: UpdatePlanPhaseDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.plans.updatePhase(actor, id, phaseId, dto, ctx, locale);
  }

  @Post('plans/:id/advance')
  @HttpCode(HttpStatus.OK)
  advance(
    @Param('id', uuid) id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.plans.advance(actor, id, ctx, locale);
  }

  @Post('plans/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @Param('id', uuid) id: string,
    @Body() dto: PlanDecisionDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.plans.decide(actor, id, dto, ctx, locale);
  }

  @Get('alerts')
  listAlerts(
    @Query() query: AlertsQueryDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<AlertView[]> {
    return this.alerts.list(actor, query.status, ctx, locale);
  }

  @Post('alerts/:id/resolve')
  @HttpCode(HttpStatus.OK)
  resolve(
    @Param('id', uuid) id: string,
    @Body() dto: ResolveAlertDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<AlertView> {
    return this.alerts.resolve(actor, id, dto, ctx, locale);
  }
}
