import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type ChatSettings,
  type ConversationView,
  type QuickReplyView,
} from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import { ChatSettingsService } from './chat-settings.service';
import { ChatService } from './chat.service';
import { ChatSettingsDto, QuickReplyDto, SharedQuickReplyDto } from './dto/chat.dto';
import { QuickRepliesService } from './quick-replies.service';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
      ca: 'No trobat',
      es: 'No encontrado',
      en: 'Not found',
    }),
});

/** Xat al backoffice (RF-BO-3): converses, respostes ràpides i horari d'atenció. */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo')
export class BoChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly settings: ChatSettingsService,
    private readonly replies: QuickRepliesService,
  ) {}

  @Get('conversations')
  list(
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<ConversationView[]> {
    return this.chat.staffList(actor, ctx);
  }

  /** Conversa d'un pacient des de la seva fitxa (es crea si encara no n'hi ha). */
  @Get('patients/:id/conversation')
  patientConversation(
    @Param('id') id: string,
    @CurrentUser() actor: AuthPrincipal,
  ): Promise<ConversationView> {
    return this.chat.staffConversationFor(actor, id);
  }

  // --- Respostes ràpides (ADR-084) -------------------------------------------

  /** Les compartides i les pròpies. */
  @Get('quick-replies')
  quickReplies(@CurrentUser() actor: AuthPrincipal): Promise<QuickReplyView[]> {
    return this.replies.list(actor);
  }

  /** Una resposta pròpia (un sol text). */
  @Post('quick-replies')
  createQuickReply(
    @Body() dto: QuickReplyDto,
    @CurrentUser() actor: AuthPrincipal,
  ): Promise<QuickReplyView> {
    return this.replies.createOwn(actor, dto);
  }

  /** Una resposta compartida, traduïble: només l'administració. */
  @Post('quick-replies/shared')
  @Roles('ADMIN')
  createSharedQuickReply(
    @Body() dto: SharedQuickReplyDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<QuickReplyView> {
    return this.replies.createShared(actor, dto, ctx);
  }

  @Put('quick-replies/shared/:id')
  @Roles('ADMIN')
  updateSharedQuickReply(
    @Param('id', uuid) id: string,
    @Body() dto: SharedQuickReplyDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<QuickReplyView> {
    return this.replies.updateShared(actor, id, dto, ctx);
  }

  /** Cadascú edita les seves. */
  @Put('quick-replies/:id')
  updateQuickReply(
    @Param('id', uuid) id: string,
    @Body() dto: QuickReplyDto,
    @CurrentUser() actor: AuthPrincipal,
  ): Promise<QuickReplyView> {
    return this.replies.updateOwn(actor, id, dto);
  }

  /** Cadascú esborra les seves; les compartides, només l'administració. */
  @Delete('quick-replies/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteQuickReply(
    @Param('id', uuid) id: string,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<void> {
    return this.replies.delete(actor, id, ctx);
  }

  // --- Horari d'atenció i SLA (ADR-039) -------------------------------------

  @Get('settings/chat')
  chatSettings(): Promise<ChatSettings> {
    return this.settings.get();
  }

  @Put('settings/chat')
  @Roles('ADMIN')
  updateChatSettings(
    @Body() dto: ChatSettingsDto,
    @CurrentUser() actor: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<ChatSettings> {
    return this.settings.update(actor, dto, ctx);
  }
}
