import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ALLOWED_MEDIA_TYPES,
  ApiErrorCode,
  MediaKind,
  type MediaAssetView,
  type MediaUploadResponse,
} from '@e-rehab/shared';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import { MediaService } from './media.service';

export class RequestUploadDto {
  @IsIn(Object.values(MediaKind))
  kind: MediaKind;

  /** Ha de ser un dels tipus admesos per a la mena (`video/mp4`, `video/webm`, `image/jpeg`…). */
  @IsString()
  @IsIn(Object.values(ALLOWED_MEDIA_TYPES).flat())
  mimeType: string;

  /** Mida prevista en bytes (es torna a comprovar en confirmar). */
  @IsInt()
  @Min(1)
  sizeBytes: number;

  /** `BRANDING` per als logotips dels patrocinadors (només l'administració, ADR-062). */
  @IsOptional()
  @IsIn(['CATALOG', 'BRANDING'])
  scope?: 'CATALOG' | 'BRANDING';
}

/** Pujada de vídeos i imatges del catàleg (RF-BO-6, ADR-027). */
@ApiTags('media')
@ApiBearerAuth()
@Roles('CONTENT_EDITOR', 'ADMIN')
@Controller('bo/media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('uploads')
  requestUpload(
    @CurrentUser() actor: AuthPrincipal,
    @Body() dto: RequestUploadDto,
  ): Promise<MediaUploadResponse> {
    const { scope, ...input } = dto;
    if (scope === 'BRANDING' && actor.role !== 'ADMIN') {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: "Només l'administració pot pujar logotips",
        es: 'Solo la administración puede subir logotipos',
        en: 'Only administrators can upload logos',
      });
    }
    return this.media.requestUpload(actor, input, { scope: scope ?? 'CATALOG' });
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<MediaAssetView> {
    return this.media.complete(actor, id, ctx);
  }
}
