import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HealthConsentGuard } from '../consents/health-consent.guard';
import {
  ApiErrorCode,
  type ChatInfo,
  type ConversationView,
  type MediaAssetView,
  type MediaUploadResponse,
  type MessagesPage,
  type SendMessageResult,
  type Locale,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { Clock } from '../jobs/clock';
import { RequestUploadDto } from '../storage/media.controller';
import { ChatSettingsService } from './chat-settings.service';
import { ChatService } from './chat.service';
import { MessagesQueryDto, SendMessageDto } from './dto/chat.dto';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    }),
});

/**
 * Xat (RF-09) per al pacient, el tutor (només lectura) i també els professionals: l'accés de cada
 * conversa el decideix `ChatAccessService` (ADR-037).
 */
@ApiTags('chat')
@ApiBearerAuth()
@UseGuards(HealthConsentGuard)
@Controller()
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly settings: ChatSettingsService,
    private readonly clock: Clock,
  ) {}

  @Get('chat/info')
  async info(@ReqLocale() locale: Locale): Promise<ChatInfo> {
    return this.settings.info(await this.settings.get(), this.clock.now(), locale);
  }

  @Get('conversations/mine')
  @Roles('PATIENT')
  mine(@CurrentUser() user: AuthPrincipal): Promise<ConversationView> {
    return this.chat.mine(user);
  }

  @Get('conversations/wards')
  @Roles('GUARDIAN')
  wards(@CurrentUser() user: AuthPrincipal): Promise<ConversationView[]> {
    return this.chat.wards(user);
  }

  @Get('conversations/:id')
  conversation(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<ConversationView> {
    return this.chat.conversation(user, id);
  }

  @Get('conversations/:id/messages')
  messages(
    @Param('id', uuid) id: string,
    @Query() query: MessagesQueryDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<MessagesPage> {
    return this.chat.messages(user, id, query.before, ctx);
  }

  @Post('conversations/:id/messages')
  send(
    @Param('id', uuid) id: string,
    @Body() dto: SendMessageDto,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<SendMessageResult> {
    return this.chat.send(user, id, dto, ctx);
  }

  @Post('conversations/:id/read')
  @HttpCode(HttpStatus.OK)
  read(
    @Param('id', uuid) id: string,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<{ read: number }> {
    return this.chat.markRead(user, id);
  }

  /** Adjunts (ADR-040): demanar la pujada, pujar el fitxer i confirmar-lo. */
  @Post('conversations/:id/attachments')
  requestAttachment(
    @Param('id', uuid) id: string,
    @Body() dto: RequestUploadDto,
    @CurrentUser() user: AuthPrincipal,
  ): Promise<MediaUploadResponse> {
    return this.chat.requestAttachment(user, id, dto);
  }

  @Post('conversations/:id/attachments/:assetId/complete')
  @HttpCode(HttpStatus.OK)
  completeAttachment(
    @Param('id', uuid) id: string,
    @Param('assetId', uuid) assetId: string,
    @CurrentUser() user: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<MediaAssetView> {
    return this.chat.completeAttachment(user, id, assetId, ctx);
  }
}
