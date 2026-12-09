import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type ConsentDecision,
  type ConsentsResponse,
  type MeSummary,
  type TeleconsultationView,
  type WardSummary,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { ConsentsService } from '../consents/consents.service';
import { PatientSessionsService } from '../plans/patient-sessions.service';
import { PrismaService } from '../prisma/prisma.service';
import { TeleconsultationsService } from '../teleconsultations/teleconsultations.service';

/**
 * Pantalla del tutor «Els meus menors» (RF-LEG-2, ADR-058): els consentiments que dona en nom del menor,
 * la seva activitat i les tele-consultes (només lectura). Cada lectura queda auditada.
 */
@Injectable()
export class WardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consents: ConsentsService,
    private readonly sessions: PatientSessionsService,
    private readonly teleconsultations: TeleconsultationsService,
    private readonly audit: AuditService,
  ) {}

  /** El menor ha de ser del tutor i no estar suprimit (si no, 404). */
  async ward(guardianId: string, wardId: string) {
    const profile = await this.prisma.patientProfile
      .findFirst({
        where: { userId: wardId, guardianUserId: guardianId, user: { status: { not: 'DELETED' } } },
        include: { user: true },
      })
      .catch(() => null);
    if (!profile) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Menor no trobat',
        es: 'Menor no encontrado',
        en: 'Minor not found',
      });
    }
    return profile;
  }

  async list(guardianId: string): Promise<WardSummary[]> {
    const wards = await this.prisma.patientProfile.findMany({
      where: { guardianUserId: guardianId, user: { status: { not: 'DELETED' } } },
      include: { user: true },
      orderBy: { user: { fullName: 'asc' } },
    });
    return Promise.all(
      wards.map(async (ward) => ({
        id: ward.userId,
        fullName: ward.user.fullName,
        birthDate: ward.birthDate.toISOString().slice(0, 10),
        status: ward.user.status,
        pendingConsents: (await this.consents.status(ward.userId, ward.user.locale)).pending,
      })),
    );
  }

  async consentStatus(guardian: AuthPrincipal, wardId: string): Promise<ConsentsResponse> {
    const ward = await this.ward(guardian.id, wardId);
    return this.consents.status(ward.userId, ward.user.locale);
  }

  /** El tutor accepta (o revoca) en nom del menor; queda constància de qui els dona. */
  async updateConsents(
    guardian: AuthPrincipal,
    wardId: string,
    decisions: readonly ConsentDecision[],
    ctx: RequestContext,
  ): Promise<ConsentsResponse> {
    const ward = await this.ward(guardian.id, wardId);
    return this.consents.update(ward.userId, guardian.id, ward.user.locale, decisions, ctx);
  }

  async summary(guardian: AuthPrincipal, wardId: string, ctx: RequestContext): Promise<MeSummary> {
    const ward = await this.ward(guardian.id, wardId);
    await this.log(guardian, 'ward.summary', ward.userId, ctx);
    return this.sessions.summary(ward.userId, ward.user.locale);
  }

  async teleconsultationsOf(
    guardian: AuthPrincipal,
    wardId: string,
    ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    const ward = await this.ward(guardian.id, wardId);
    await this.log(guardian, 'ward.teleconsultations', ward.userId, ctx);
    return this.teleconsultations.listForPatient(ward.userId);
  }

  private log(actor: AuthPrincipal, action: string, wardId: string, ctx: RequestContext) {
    return this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action,
      entity: 'User',
      entityId: wardId,
      subjectUserId: wardId,
      ip: ctx.ip,
    });
  }
}
