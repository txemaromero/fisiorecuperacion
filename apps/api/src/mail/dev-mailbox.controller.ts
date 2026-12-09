import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { Mailer, MemoryMailer } from './mailer';

/**
 * Bústia de correu per als tests de Playwright (ADR-019). Només es registra amb `MAIL_TRANSPORT=memory`
 * fora de producció (vegeu `AppModule`), i la validació de l'entorn impedeix aquest transport en producció.
 */
@ApiExcludeController()
@Public()
@Controller('dev/mailbox')
export class DevMailboxController {
  constructor(private readonly mailer: Mailer) {}

  @Get()
  list(@Query('to') to = '') {
    return this.mailer instanceof MemoryMailer ? this.mailer.to(to) : [];
  }
}

@Module({ controllers: [DevMailboxController] })
export class DevMailboxModule {}
