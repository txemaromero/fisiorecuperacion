import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HealthConsentGuard } from '../consents/health-consent.guard';
import type { Locale, SyncResponse } from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { SyncRequestDto } from './sync.dto';
import { SyncService } from './sync.service';

/** Lot de la cua sense connexió de la app (ADR-046). */
@ApiTags('sync')
@ApiBearerAuth()
@Roles('PATIENT')
@UseGuards(HealthConsentGuard)
@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  sync(
    @Body() dto: SyncRequestDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
    @ReqLocale() locale: Locale,
  ): Promise<SyncResponse> {
    return this.syncService.sync(user.id, dto.operations, ctx, locale);
  }
}
