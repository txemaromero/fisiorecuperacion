import { Module } from '@nestjs/common';
import { LegalModule } from '../legal/legal.module';
import { AdminController } from './admin.controller';
import { PatientAccessService } from './patient-access.service';
import { PatientsController } from './patients.controller';

@Module({
  imports: [LegalModule],
  controllers: [PatientsController, AdminController],
  providers: [PatientAccessService],
  exports: [PatientAccessService],
})
export class BackofficeModule {}
