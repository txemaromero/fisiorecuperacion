import { Module } from '@nestjs/common';
import { PlansModule } from '../plans/plans.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [PlansModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
