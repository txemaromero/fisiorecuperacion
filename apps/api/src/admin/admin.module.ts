import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  BoAppSettings,
  BoQuestionnaireVersion,
  BoRightsRequestView,
  BoUserView,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { AuthModule } from '../auth/auth.module';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReqContext, type RequestContext } from '../common/request-context';
import { PublicConfigModule } from '../public-config/public-config.module';
import { AdminRequestsService } from './admin-requests.service';
import { AppSettingsService } from './app-settings.service';
import {
  AppSettingsDto,
  CreateProfessionalDto,
  QuestionnaireVersionDto,
  ResolveRightsDto,
  RightsQueryDto,
  RoleDto,
  UsersQueryDto,
} from './dto/admin.dto';
import { AdminUsersService } from './users.service';

/**
 * Administració (RF-BO-7, ADR-062): usuaris, ajustos de la app, sol·licituds de drets i qüestionaris.
 * Els textos legals i l'auditoria són a `backoffice/admin.controller.ts`.
 */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('bo')
export class AdminManagementController {
  constructor(
    private readonly users: AdminUsersService,
    private readonly settings: AppSettingsService,
    private readonly requests: AdminRequestsService,
    private readonly audit: AuditService,
  ) {}

  @Get('users')
  async listUsers(
    @Query() query: UsersQueryDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView[]> {
    const users = await this.users.list(query);
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'user.list',
      entity: 'User',
      ip: ctx.ip,
      metadata: { count: users.length, role: query.role ?? null },
    });
    return users;
  }

  @Post('users')
  createProfessional(
    @Body() dto: CreateProfessionalDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView> {
    return this.users.createProfessional(principal, dto, ctx);
  }

  @Put('users/:id/role')
  changeRole(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RoleDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView> {
    return this.users.changeRole(principal, id, dto.role, ctx);
  }

  @Post('users/:id/block')
  @HttpCode(HttpStatus.OK)
  block(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView> {
    return this.users.block(principal, id, ctx);
  }

  @Post('users/:id/unblock')
  @HttpCode(HttpStatus.OK)
  unblock(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView> {
    return this.users.unblock(principal, id, ctx);
  }

  @Post('users/:id/reset-totp')
  @HttpCode(HttpStatus.OK)
  resetTotp(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoUserView> {
    return this.users.resetTotp(principal, id, ctx);
  }

  @Get('settings/app')
  appSettings(): Promise<BoAppSettings> {
    return this.settings.get();
  }

  @Put('settings/app')
  updateAppSettings(
    @Body() dto: AppSettingsDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoAppSettings> {
    return this.settings.update(principal, dto, ctx);
  }

  @Get('rights-requests')
  rightsRequests(
    @Query() query: RightsQueryDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoRightsRequestView[]> {
    return this.requests.rightsRequests(principal, query.status, ctx);
  }

  @Post('rights-requests/:id/resolve')
  @HttpCode(HttpStatus.NO_CONTENT)
  resolveRightsRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveRightsDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.requests.resolveRightsRequest(principal, id, dto.resolution, ctx);
  }

  @Get('questionnaires')
  questionnaires(): Promise<BoQuestionnaireVersion[]> {
    return this.requests.questionnaires();
  }

  /** Versió nova del qüestionari final (constructor del backoffice, ADR-063). */
  @Post('questionnaires/final')
  publishFinalQuestionnaire(
    @Body() dto: QuestionnaireVersionDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoQuestionnaireVersion> {
    return this.requests.publishFinalQuestionnaire(principal, dto, ctx);
  }
}

@Module({
  imports: [AuthModule, PublicConfigModule],
  controllers: [AdminManagementController],
  providers: [AdminUsersService, AppSettingsService, AdminRequestsService],
})
export class AdminModule {}
