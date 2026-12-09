import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { PlansModule } from '../plans/plans.module';
import { BoChatController } from './bo-chat.controller';
import { ChatAccessService } from './chat-access.service';
import { ChatRealtime } from './chat-realtime.service';
import { ChatSettingsService } from './chat-settings.service';
import { ChatSlaService } from './chat-sla.service';
import { ChatController } from './chat.controller';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { QuickRepliesService } from './quick-replies.service';

@Module({
  imports: [AuthModule, BackofficeModule, PlansModule],
  controllers: [ChatController, BoChatController],
  providers: [
    ChatRealtime,
    ChatAccessService,
    ChatSettingsService,
    ChatService,
    ChatSlaService,
    ChatGateway,
    QuickRepliesService,
  ],
  exports: [ChatService, ChatSlaService, ChatSettingsService],
})
export class ChatModule {}
