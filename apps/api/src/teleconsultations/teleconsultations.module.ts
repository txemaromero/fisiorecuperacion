import { Module } from '@nestjs/common';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { MeetingProviders } from './meeting-provider';
import { TeleconsultationRemindersService } from './teleconsultation-reminders.service';
import {
  BoTeleconsultationsController,
  TeleconsultationsController,
} from './teleconsultations.controller';
import { TeleconsultationsService } from './teleconsultations.service';

@Module({
  imports: [BackofficeModule],
  controllers: [TeleconsultationsController, BoTeleconsultationsController],
  providers: [MeetingProviders, TeleconsultationsService, TeleconsultationRemindersService],
  exports: [TeleconsultationsService, TeleconsultationRemindersService],
})
export class TeleconsultationsModule {}
