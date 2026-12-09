import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { ConsoleMailer, Mailer, MemoryMailer, SmtpMailer } from './mailer';

@Global()
@Module({
  providers: [
    {
      provide: Mailer,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): Mailer => {
        switch (config.get('MAIL_TRANSPORT', { infer: true })) {
          case 'smtp':
            return new SmtpMailer({
              host: config.get('SMTP_HOST', { infer: true }),
              port: config.get('SMTP_PORT', { infer: true }),
              secure: config.get('SMTP_SECURE', { infer: true }),
              user: config.get('SMTP_USER', { infer: true }),
              password: config.get('SMTP_PASSWORD', { infer: true }),
              from: config.get('SMTP_FROM', { infer: true }),
            });
          case 'memory':
            return new MemoryMailer();
          default:
            return new ConsoleMailer();
        }
      },
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
