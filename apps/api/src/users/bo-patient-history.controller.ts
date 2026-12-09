import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { InjuryHistoryItem, Locale } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ReqLocale } from '../common/locale';
import { ReqContext, type RequestContext } from '../common/request-context';
import { HistoryService } from './history.service';

/** Historial de lesions d'un pacient a la fitxa del backoffice (RF-BO-3): el mateix que veu a la app. */
@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo/patients/:id/history')
export class BoPatientHistoryController {
  constructor(
    private readonly history: HistoryService,
    private readonly access: PatientAccessService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async get(
    @Param('id') id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqLocale() locale: Locale,
    @ReqContext() ctx: RequestContext,
  ): Promise<InjuryHistoryItem[]> {
    const patientId = await this.access.assertCanAccess(principal, id);
    const items = await this.history.history(patientId, locale);
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'patient.history',
      entity: 'TreatmentPlan',
      subjectUserId: patientId,
      ip: ctx.ip,
    });
    return items;
  }
}
