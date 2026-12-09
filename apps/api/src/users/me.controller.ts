import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type ConsentsResponse,
  type DataRightsRequestView,
  type InjuryHistoryItem,
  type Locale,
  type MediaUploadResponse,
  type MeResponse,
  type MeSummary,
  requiresGuardian,
  type TeleconsultationView,
  type WardSummary,
} from '@e-rehab/shared';
import type { Response } from 'express';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { UpdateConsentsDto } from '../auth/dto/auth.dto';
import { ApiException } from '../common/api-exception';
import { StrictRateLimit } from '../common/rate-limit';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { ConsentsService } from '../consents/consents.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUploadDto } from '../storage/media.controller';
import { AccountDeletionService } from './account-deletion.service';
import { DataExportService } from './data-export.service';
import {
  DataRightsRequestDto,
  DeleteAccountDto,
  EmailChangeDto,
  ExportQueryDto,
  TokenDto,
  UpdateProfileDto,
} from './dto/account.dto';
import { HistoryService } from './history.service';
import { ProfileService } from './profile.service';
import { RightsService } from './rights.service';
import { WardsService } from './wards.service';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    }),
});

/** Compte, perfil i drets (RF-12, RF-13, RGPD; ADR-053 a ADR-058). */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consents: ConsentsService,
    private readonly profile: ProfileService,
    private readonly history: HistoryService,
    private readonly exports: DataExportService,
    private readonly deletion: AccountDeletionService,
    private readonly rights: RightsService,
    private readonly wardsService: WardsService,
  ) {}

  @Get()
  me(@CurrentUser() principal: AuthPrincipal): Promise<MeResponse> {
    return this.profile.me(principal.id);
  }

  @Patch()
  update(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: UpdateProfileDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<MeResponse> {
    return this.profile.update(principal, dto, ctx);
  }

  /** L'email nou es confirma amb l'enllaç que hi arriba (ADR-053). */
  @Post('email')
  @HttpCode(HttpStatus.OK)
  changeEmail(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: EmailChangeDto,
  ): Promise<MeResponse> {
    return this.profile.requestEmailChange(principal.id, dto.email);
  }

  @Delete('email')
  cancelEmailChange(@CurrentUser() principal: AuthPrincipal): Promise<MeResponse> {
    return this.profile.cancelEmailChange(principal.id);
  }

  @Post('photo')
  @Roles('PATIENT')
  requestPhoto(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: RequestUploadDto,
  ): Promise<MediaUploadResponse> {
    return this.profile.requestPhoto(principal, dto);
  }

  @Post('photo/:assetId/complete')
  @Roles('PATIENT')
  @HttpCode(HttpStatus.OK)
  completePhoto(
    @CurrentUser() principal: AuthPrincipal,
    @Param('assetId', uuid) assetId: string,
    @ReqContext() ctx: RequestContext,
  ): Promise<MeResponse> {
    return this.profile.completePhoto(principal, assetId, ctx);
  }

  @Delete('photo')
  @Roles('PATIENT')
  deletePhoto(@CurrentUser() principal: AuthPrincipal): Promise<MeResponse> {
    return this.profile.deletePhoto(principal);
  }

  @Get('consents')
  async getConsents(@CurrentUser() principal: AuthPrincipal): Promise<ConsentsResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: principal.id } });
    return this.consents.status(user.id, user.locale);
  }

  /** Accepta, torna a acceptar o revoca consentiments. Els dels menors els gestiona el tutor. */
  @Post('consents')
  async updateConsents(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: UpdateConsentsDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<ConsentsResponse> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: principal.id },
      include: { patientProfile: true },
    });
    if (user.patientProfile && requiresGuardian(user.patientProfile.birthDate)) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: 'Els consentiments dels menors de 16 anys els gestiona el tutor',
        es: 'Los consentimientos de los menores de 16 años los gestiona el tutor',
        en: 'Consents for under-16s are managed by their guardian',
      });
    }
    return this.consents.update(user.id, user.id, user.locale, dto.consents, ctx);
  }

  /** Historial de lesions (RF-13). */
  @Get('history')
  @Roles('PATIENT')
  injuryHistory(
    @CurrentUser() principal: AuthPrincipal,
    @ReqLocale() locale: Locale,
  ): Promise<InjuryHistoryItem[]> {
    return this.history.history(principal.id, locale);
  }

  /** Les meves dades en JSON o PDF (art. 15 i 20 RGPD, ADR-054). */
  @Get('export')
  async export(
    @CurrentUser() principal: AuthPrincipal,
    @Query() query: ExportQueryDto,
    @ReqContext() ctx: RequestContext,
    @Res() res: Response,
  ): Promise<void> {
    await this.sendExport(principal.id, principal, query.format ?? 'json', ctx, res);
  }

  /** Supressió del compte (ADR-055). */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteAccount(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: DeleteAccountDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.deletion.deleteSelf(principal, dto, ctx);
  }

  @Get('rights-requests')
  rightsRequests(@CurrentUser() principal: AuthPrincipal): Promise<DataRightsRequestView[]> {
    return this.rights.list(principal.id);
  }

  @Post('rights-requests')
  createRightsRequest(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: DataRightsRequestDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<DataRightsRequestView> {
    return this.rights.create(principal, dto, ctx);
  }

  // ---------------------------------------------------------------------------
  // Tutor: els menors a càrrec (RF-LEG-2, ADR-058)
  // ---------------------------------------------------------------------------

  @Get('wards')
  wards(@CurrentUser() principal: AuthPrincipal): Promise<WardSummary[]> {
    return this.wardsService.list(principal.id);
  }

  @Get('wards/:id/consents')
  @Roles('GUARDIAN')
  wardConsents(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<ConsentsResponse> {
    return this.wardsService.consentStatus(principal, id);
  }

  @Post('wards/:id/consents')
  @Roles('GUARDIAN')
  updateWardConsents(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: UpdateConsentsDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<ConsentsResponse> {
    return this.wardsService.updateConsents(principal, id, dto.consents, ctx);
  }

  @Get('wards/:id/summary')
  @Roles('GUARDIAN')
  wardSummary(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
    @ReqContext() ctx: RequestContext,
  ): Promise<MeSummary> {
    return this.wardsService.summary(principal, id, ctx);
  }

  @Get('wards/:id/teleconsultations')
  @Roles('GUARDIAN')
  wardTeleconsultations(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
    @ReqContext() ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    return this.wardsService.teleconsultationsOf(principal, id, ctx);
  }

  @Get('wards/:id/export')
  @Roles('GUARDIAN')
  async wardExport(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Query() query: ExportQueryDto,
    @ReqContext() ctx: RequestContext,
    @Res() res: Response,
  ): Promise<void> {
    const ward = await this.wardsService.ward(principal.id, id);
    await this.sendExport(ward.userId, principal, query.format ?? 'json', ctx, res);
  }

  @Delete('wards/:id')
  @Roles('GUARDIAN')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteWard(
    @CurrentUser() principal: AuthPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: DeleteAccountDto,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    const ward = await this.wardsService.ward(principal.id, id);
    await this.deletion.deleteWard(principal, ward.userId, dto, ctx);
  }

  private async sendExport(
    userId: string,
    actor: AuthPrincipal,
    format: 'json' | 'pdf',
    ctx: RequestContext,
    res: Response,
  ): Promise<void> {
    const { data, locale } = await this.exports.collect(userId, actor, ctx, format);
    const stamp = data.generatedAt.slice(0, 10);
    res.setHeader('Cache-Control', 'no-store');
    if (format === 'pdf') {
      const pdf = await this.exports.pdf(data, locale);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="fisiorecuperacion-dades-${stamp}.pdf"`,
      );
      res.send(pdf);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="fisiorecuperacion-dades-${stamp}.json"`,
    );
    res.send(JSON.stringify(data, null, 2));
  }
}

/** Enllaç del correu de canvi d'email (ADR-053): no cal sessió, només el token. */
@ApiTags('me')
@Controller('auth/email-change')
export class EmailChangeController {
  constructor(private readonly profile: ProfileService) {}

  @Public()
  @StrictRateLimit()
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@Body() dto: TokenDto, @ReqContext() ctx: RequestContext): Promise<{ email: string }> {
    return this.profile.confirmEmailChange(dto.token, ctx);
  }
}
