import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { DevicesController } from './devices.controller';
import { FcmPushSender, parseServiceAccount } from './fcm-push-sender';
import { ConsolePushSender, MemoryPushSender, NoopPushSender, PushSender } from './push-sender';
import { PushService } from './push.service';

/** Avisos push (ADR-049): `PushService` és global perquè l'usen el xat, els plans i les tele-consultes. */
@Global()
@Module({
  controllers: [DevicesController],
  providers: [
    {
      provide: PushSender,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): PushSender => {
        switch (config.get('PUSH_DRIVER', { infer: true })) {
          case 'fcm':
            return new FcmPushSender(
              parseServiceAccount(config.get('FCM_SERVICE_ACCOUNT', { infer: true }) ?? ''),
              config.get('FCM_PROJECT_ID', { infer: true }) ?? '',
            );
          case 'console':
            return new ConsolePushSender();
          case 'memory':
            return new MemoryPushSender();
          default:
            return new NoopPushSender();
        }
      },
    },
    PushService,
  ],
  exports: [PushService, PushSender],
})
export class PushModule {}
