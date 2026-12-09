import { Body, Controller, Get, HttpStatus, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ApiErrorCode,
  type BoPatientDetail,
  type BoPatientSummary,
  calculateAge,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiException } from '../common/api-exception';
import { ReqContext, type RequestContext } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { AssignPhysioDto } from './dto/backoffice.dto';
import { PatientAccessService } from './patient-access.service';

const patientInclude = {
  patientProfile: { include: { guardian: { select: { fullName: true, email: true } } } },
  assignedPhysios: {
    where: { endedAt: null },
    include: { physio: { select: { id: true, fullName: true } } },
    take: 1,
  },
} as const;

@ApiTags('backoffice')
@ApiBearerAuth()
@Roles('PHYSIO', 'ADMIN')
@Controller('bo/patients')
export class PatientsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** Pacients assignats (fisioterapeuta) o tots (administrador). */
  @Get()
  async list(
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoPatientSummary[]> {
    const patients = await this.prisma.user.findMany({
      where: this.access.visiblePatients(principal),
      include: patientInclude,
      orderBy: { fullName: 'asc' },
    });
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'patient.list',
      entity: 'User',
      ip: ctx.ip,
      metadata: { count: patients.length },
    });
    return patients.map((patient) => ({
      id: patient.id,
      fullName: patient.fullName,
      email: patient.email,
      age: patient.patientProfile ? calculateAge(patient.patientProfile.birthDate) : 0,
      status: patient.status,
      physio: patient.assignedPhysios[0]?.physio ?? null,
    }));
  }

  /** Fitxa del pacient. Un fisioterapeuta que no el té assignat rep un 404. Cada lectura s'audita. */
  @Get(':id')
  async detail(
    @Param('id') id: string,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoPatientDetail> {
    const patientId = await this.access.assertCanAccess(principal, id);
    const patient = await this.prisma.user.findUniqueOrThrow({
      where: { id: patientId },
      include: patientInclude,
    });
    await this.audit.record({
      actorId: principal.id,
      actorRole: principal.role,
      action: 'patient.read',
      entity: 'PatientProfile',
      entityId: patient.id,
      subjectUserId: patient.id,
      ip: ctx.ip,
    });
    const profile = patient.patientProfile;
    return {
      id: patient.id,
      fullName: patient.fullName,
      email: patient.email,
      status: patient.status,
      age: profile ? calculateAge(profile.birthDate) : 0,
      birthDate: profile?.birthDate.toISOString().slice(0, 10) ?? '',
      heightCm: profile?.heightCm ?? null,
      weightKg: profile?.weightKg ?? null,
      usualSport: profile?.usualSport ?? null,
      photoUrl: profile?.photoKey ? await this.storage.readUrl(profile.photoKey) : null,
      guardian: profile?.guardian ?? null,
      physio: patient.assignedPhysios[0]?.physio ?? null,
      createdAt: patient.createdAt.toISOString(),
    };
  }

  /** Assigna (o canvia) el fisioterapeuta responsable d'un pacient. */
  @Put(':id/physio')
  @Roles('ADMIN')
  async assign(
    @Param('id') id: string,
    @Body() dto: AssignPhysioDto,
    @CurrentUser() principal: AuthPrincipal,
    @ReqContext() ctx: RequestContext,
  ): Promise<BoPatientSummary> {
    const patientId = await this.access.assertCanAccess(principal, id);
    const physio = await this.prisma.user.findFirst({
      where: { id: dto.physioId, role: 'PHYSIO', status: 'ACTIVE' },
    });
    if (!physio) {
      throw new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
        ca: 'El fisioterapeuta no existeix o no està actiu',
        es: 'El fisioterapeuta no existe o no está activo',
        en: 'The physiotherapist does not exist or is not active',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.physioAssignment.updateMany({
        where: { patientId, endedAt: null },
        data: { endedAt: new Date() },
      });
      await tx.physioAssignment.create({
        data: { patientId, physioId: physio.id, assignedById: principal.id },
      });
      await this.audit.record(
        {
          actorId: principal.id,
          actorRole: principal.role,
          action: 'patient.assign',
          entity: 'PhysioAssignment',
          entityId: patientId,
          subjectUserId: patientId,
          ip: ctx.ip,
          metadata: { physioId: physio.id },
        },
        tx,
      );
    });

    const patient = await this.prisma.user.findUniqueOrThrow({
      where: { id: patientId },
      include: patientInclude,
    });
    return {
      id: patient.id,
      fullName: patient.fullName,
      email: patient.email,
      age: patient.patientProfile ? calculateAge(patient.patientProfile.birthDate) : 0,
      status: patient.status,
      physio: patient.assignedPhysios[0]?.physio ?? null,
    };
  }
}
