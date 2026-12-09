import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { ConsentsModule } from '../consents/consents.module';
import { PlansModule } from '../plans/plans.module';
import { TeleconsultationsModule } from '../teleconsultations/teleconsultations.module';
import { AccountDeletionService } from './account-deletion.service';
import { BoPatientHistoryController } from './bo-patient-history.controller';
import { DataExportService } from './data-export.service';
import { HistoryService } from './history.service';
import { EmailChangeController, MeController } from './me.controller';
import { ProfileService } from './profile.service';
import { RightsService } from './rights.service';
import { WardsService } from './wards.service';

@Module({
  imports: [AuthModule, BackofficeModule, ConsentsModule, PlansModule, TeleconsultationsModule],
  controllers: [MeController, EmailChangeController, BoPatientHistoryController],
  providers: [
    ProfileService,
    HistoryService,
    DataExportService,
    AccountDeletionService,
    RightsService,
    WardsService,
  ],
  exports: [AccountDeletionService],
})
export class UsersModule {}
