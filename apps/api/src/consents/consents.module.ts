import { Module } from '@nestjs/common';
import { LegalModule } from '../legal/legal.module';
import { ConsentsService } from './consents.service';

@Module({
  imports: [LegalModule],
  providers: [ConsentsService],
  exports: [ConsentsService],
})
export class ConsentsModule {}
