import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type BoCatalogExercise,
  type BoCatalogTreatment,
  type BoCatalogZone,
  type EditorialEventView,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import type { CatalogEntity } from '../generated/prisma/client';
import { CatalogAdminService } from './catalog-admin.service';
import {
  CatalogListQueryDto,
  CreateExerciseDto,
  CreateTreatmentDto,
  CreateZoneDto,
  SetTreatmentExercisesDto,
  TransitionDto,
  UpdateExerciseDto,
  UpdateTreatmentDto,
  UpdateZoneDto,
} from './dto/catalog.dto';

const ENTITIES: Record<string, CatalogEntity> = { treatments: 'TREATMENT', exercises: 'EXERCISE' };

function parseEntity(value: string): CatalogEntity {
  const entity = ENTITIES[value];
  if (!entity)
    throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    });
  return entity;
}

/**
 * Gestió del catàleg (RF-BO-6). Els fisioterapeutes poden consultar i revisar (validar o demanar
 * canvis); crear, editar i publicar és dels editors de contingut i l'administració.
 */
@ApiTags('backoffice · catàleg')
@ApiBearerAuth()
@Roles('CONTENT_EDITOR', 'ADMIN', 'PHYSIO')
@Controller('bo/catalog')
export class CatalogAdminController {
  constructor(private readonly admin: CatalogAdminService) {}

  // --- Zones ---------------------------------------------------------------

  @Get('zones')
  listZones(): Promise<BoCatalogZone[]> {
    return this.admin.listZones();
  }

  @Post('zones')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  createZone(
    @Body() dto: CreateZoneDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogZone> {
    return this.admin.createZone(dto, actor, ctx);
  }

  @Patch('zones/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  updateZone(
    @Param('id') id: string,
    @Body() dto: UpdateZoneDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogZone> {
    return this.admin.updateZone(id, dto, actor, ctx);
  }

  @Delete('zones/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteZone(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.admin.deleteZone(id, actor, ctx);
  }

  // --- Tractaments ---------------------------------------------------------

  @Get('treatments')
  listTreatments(@Query() query: CatalogListQueryDto): Promise<BoCatalogTreatment[]> {
    return this.admin.listTreatments(query);
  }

  @Get('treatments/:id')
  getTreatment(@Param('id') id: string): Promise<BoCatalogTreatment> {
    return this.admin.getTreatment(id);
  }

  @Post('treatments')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  createTreatment(
    @Body() dto: CreateTreatmentDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    return this.admin.createTreatment(dto, actor, ctx);
  }

  @Patch('treatments/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  updateTreatment(
    @Param('id') id: string,
    @Body() dto: UpdateTreatmentDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    return this.admin.updateTreatment(id, dto, actor, ctx);
  }

  @Put('treatments/:id/exercises')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  setTreatmentExercises(
    @Param('id') id: string,
    @Body() dto: SetTreatmentExercisesDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogTreatment> {
    return this.admin.setTreatmentExercises(id, dto.exerciseIds, actor, ctx);
  }

  @Delete('treatments/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteTreatment(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.admin.deleteTreatment(id, actor, ctx);
  }

  // --- Exercicis -----------------------------------------------------------

  @Get('exercises')
  listExercises(@Query() query: CatalogListQueryDto): Promise<BoCatalogExercise[]> {
    return this.admin.listExercises(query);
  }

  @Get('exercises/:id')
  getExercise(@Param('id') id: string): Promise<BoCatalogExercise> {
    return this.admin.getExercise(id);
  }

  @Post('exercises')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  createExercise(
    @Body() dto: CreateExerciseDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogExercise> {
    return this.admin.createExercise(dto, actor, ctx);
  }

  @Patch('exercises/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  updateExercise(
    @Param('id') id: string,
    @Body() dto: UpdateExerciseDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogExercise> {
    return this.admin.updateExercise(id, dto, actor, ctx);
  }

  @Delete('exercises/:id')
  @Roles('CONTENT_EDITOR', 'ADMIN')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteExercise(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.admin.deleteExercise(id, actor, ctx);
  }

  // --- Flux editorial (ADR-026) --------------------------------------------

  /** `:entity` és `treatments` o `exercises`. Les regles de rol i d'autoria s'apliquen al servei. */
  @Post(':entity/:id/transition')
  @HttpCode(HttpStatus.OK)
  transition(
    @Param('entity') entity: string,
    @Param('id') id: string,
    @Body() dto: TransitionDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoCatalogTreatment | BoCatalogExercise> {
    return this.admin.transition(parseEntity(entity), id, dto, actor, ctx);
  }

  @Get(':entity/:id/history')
  history(@Param('entity') entity: string, @Param('id') id: string): Promise<EditorialEventView[]> {
    return this.admin.history(parseEntity(entity), id);
  }
}
