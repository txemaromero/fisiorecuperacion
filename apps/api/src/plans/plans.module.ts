import { Module } from '@nestjs/common';
import { BackofficeModule } from '../backoffice/backoffice.module';
import { CatalogModule } from '../catalog/catalog.module';
import { AlertsService } from './alerts.service';
import { BoPlansController } from './bo-plans.controller';
import { CalendarService } from './calendar.service';
import { CalendarFeedController, PatientPlansController } from './patient-plans.controller';
import { PatientSessionsService } from './patient-sessions.service';
import { PlanJobsService } from './plan-jobs.service';
import { PlansService } from './plans.service';
import { QuestionnairesService } from './questionnaires.service';

@Module({
  imports: [BackofficeModule, CatalogModule],
  controllers: [PatientPlansController, CalendarFeedController, BoPlansController],
  providers: [
    PlansService,
    AlertsService,
    QuestionnairesService,
    PatientSessionsService,
    CalendarService,
    PlanJobsService,
  ],
  exports: [
    PlanJobsService,
    AlertsService,
    PlansService,
    PatientSessionsService,
    QuestionnairesService,
  ],
})
export class PlansModule {}
