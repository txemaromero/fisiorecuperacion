import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HealthConsentGuard } from '../consents/health-consent.guard';
import {
  ApiErrorCode,
  type CalendarFeedInfo,
  type FeedbackResult,
  type Locale,
  type MediaAssetView,
  type MediaUploadResponse,
  type MeSummary,
  type OfflineBundle,
  type PendingQuestionnaire,
  type PlanSessionDetail,
  type PlanSessionView,
  type PlanView,
  type UserPreferences,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { RequestUploadDto } from '../storage/media.controller';
import { CalendarService } from './calendar.service';
import {
  CompleteSessionDto,
  FeedbackDto,
  PreferencesDto,
  QuestionnaireResponseDto,
  SessionsQueryDto,
} from './dto/plans.dto';
import { PatientSessionsService } from './patient-sessions.service';
import { QuestionnairesService } from './questionnaires.service';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    }),
});

/** Plans, sessions, qüestionaris i calendari del pacient (RF-03, RF-07, RF-08, RF-10, RF-15). */
@ApiTags('plans')
@ApiBearerAuth()
@Roles('PATIENT')
@UseGuards(HealthConsentGuard)
@Controller()
export class PatientPlansController {
  constructor(
    private readonly sessions: PatientSessionsService,
    private readonly questionnaires: QuestionnairesService,
    private readonly calendar: CalendarService,
  ) {}

  @Get('me/summary')
  summary(@CurrentUser() user: AuthPrincipal, @ReqLocale() locale: Locale): Promise<MeSummary> {
    return this.sessions.summary(user.id, locale);
  }

  /** Tot el que la app necessita per funcionar sense connexió (ADR-045). */
  @Get('me/offline')
  offline(@CurrentUser() user: AuthPrincipal, @ReqLocale() locale: Locale): Promise<OfflineBundle> {
    return this.sessions.offlineBundle(user.id, locale);
  }

  @Get('plans/active')
  activePlans(
    @CurrentUser() user: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView[]> {
    return this.sessions.activePlans(user.id, locale);
  }

  @Get('plans/:id')
  plan(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<PlanView> {
    return this.sessions.plan(user.id, id, locale);
  }

  @Get('sessions')
  list(
    @Query() query: SessionsQueryDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<PlanSessionView[]> {
    return this.sessions.sessions(user.id, query.from, query.to, locale);
  }

  @Get('sessions/:id')
  detail(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<PlanSessionDetail> {
    return this.sessions.detail(user.id, id, locale);
  }

  @Post('sessions/:id/start')
  @HttpCode(HttpStatus.OK)
  start(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<PlanSessionView> {
    return this.sessions.start(user.id, id);
  }

  @Post('sessions/:id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @Param('id', uuid) id: string,
    @Body() dto: CompleteSessionDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<PlanSessionView> {
    return this.sessions.complete(user.id, id, dto, ctx);
  }

  @Post('sessions/:id/feedback')
  @HttpCode(HttpStatus.OK)
  feedback(
    @Param('id', uuid) id: string,
    @Body() dto: FeedbackDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<FeedbackResult> {
    return this.sessions.feedback(user.id, id, dto, ctx);
  }

  /** Fotos o vídeos per a la valoració (ADR-044): demanar la pujada i confirmar-la. */
  @Post('sessions/:id/feedback/attachments')
  requestAttachment(
    @Param('id', uuid) id: string,
    @Body() dto: RequestUploadDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<MediaUploadResponse> {
    return this.sessions.requestAttachment(user.id, id, dto);
  }

  @Post('sessions/:id/feedback/attachments/:assetId/complete')
  @HttpCode(HttpStatus.OK)
  completeAttachment(
    @Param('id', uuid) id: string,
    @Param('assetId', uuid) assetId: string,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<MediaAssetView> {
    return this.sessions.completeAttachment(user.id, id, assetId, ctx);
  }

  @Get('questionnaires/pending')
  pending(
    @CurrentUser() user: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<PendingQuestionnaire[]> {
    return this.questionnaires.pending(user.id, locale);
  }

  @Post('questionnaires/:id/responses')
  respond(
    @Param('id', uuid) id: string,
    @Body() dto: QuestionnaireResponseDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<{ id: string }> {
    return this.questionnaires.respond(user.id, id, dto.planId, dto.answers, ctx);
  }

  @Get('calendar/export.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="fisiorecuperacion.ics"')
  @Header('Cache-Control', 'no-store')
  exportIcs(@CurrentUser() user: AuthPrincipal): Promise<string> {
    return this.calendar.ics(user.id);
  }

  @Get('me/calendar-feed')
  feedInfo(@CurrentUser() user: AuthPrincipal): Promise<CalendarFeedInfo> {
    return this.calendar.feedInfo(user.id);
  }

  /** Crea (o renova) l'enllaç de subscripció; l'anterior deixa de funcionar. */
  @Post('me/calendar-feed')
  createFeed(@CurrentUser() user: AuthPrincipal): Promise<CalendarFeedInfo> {
    return this.calendar.createFeed(user.id);
  }

  @Delete('me/calendar-feed')
  revokeFeed(@CurrentUser() user: AuthPrincipal): Promise<CalendarFeedInfo> {
    return this.calendar.revokeFeed(user.id);
  }

  @Get('me/preferences')
  preferences(@CurrentUser() user: AuthPrincipal): Promise<UserPreferences> {
    return this.calendar.preferences(user.id);
  }

  @Put('me/preferences')
  updatePreferences(
    @Body() dto: PreferencesDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<UserPreferences> {
    return this.calendar.updatePreferences(user.id, dto);
  }
}

/** Feed de subscripció (ADR-033): els calendaris externs no envien cap sessió, només el token. */
@ApiTags('plans')
@Controller('calendar/feed')
export class CalendarFeedController {
  constructor(private readonly calendar: CalendarService) {}

  @Public()
  @Get(':file')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=300')
  feed(@Param('file') file: string): Promise<string> {
    const token = file.endsWith('.ics') ? file.slice(0, -4) : file;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Calendari no trobat',
        es: 'Calendario no encontrado',
        en: 'Calendar not found',
      });
    }
    return this.calendar.feed(token);
  }
}
