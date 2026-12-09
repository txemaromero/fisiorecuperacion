import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode, type AlertType, type AlertView, type Locale } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException } from '../common/api-exception';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import type { Alert, Prisma, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { ResolveAlertDto } from './dto/plans.dto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AlertRow = Alert & { patient: Pick<User, 'id' | 'fullName'> };

function alertView(alert: AlertRow, treatments: ReadonlyMap<string, string>): AlertView {
  const details = (alert.details as Record<string, unknown> | null) ?? null;
  const sessionId = details?.['sessionId'];
  const treatment = typeof sessionId === 'string' ? treatments.get(sessionId) : undefined;
  return {
    id: alert.id,
    type: alert.type,
    status: alert.status,
    createdAt: alert.createdAt.toISOString(),
    patient: alert.patient,
    // El nom del tractament es desa en crear l'alerta; es mostra en l'idioma de qui la consulta.
    details: details && treatment ? { ...details, treatment } : details,
    resolvedAt: alert.resolvedAt?.toISOString() ?? null,
    resolutionAction: alert.resolutionAction,
    resolutionNote: alert.resolutionNote,
  };
}

/**
 * Alertes per al fisioterapeuta (ADR-032). Es creen per al fisioterapeuta assignat i les
 * veu qui té el pacient assignat ara (o l'administració), igual que la resta de dades del pacient.
 */
@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly audit: AuditService,
  ) {}

  async create(
    patientId: string,
    type: AlertType,
    sourceId: string | null,
    details: Prisma.InputJsonValue,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<Alert> {
    const assignment = await tx.physioAssignment.findFirst({
      where: { patientId, endedAt: null },
    });
    return tx.alert.create({
      data: { patientId, physioId: assignment?.physioId ?? null, type, sourceId, details },
    });
  }

  async list(
    actor: AuthPrincipal,
    status: 'OPEN' | 'RESOLVED' | undefined,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<AlertView[]> {
    const alerts = await this.prisma.alert.findMany({
      where: { status, patient: this.access.visiblePatients(actor) },
      include: { patient: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'alert.list',
      entity: 'Alert',
      ip: ctx.ip,
      metadata: { count: alerts.length },
    });
    const treatments = await this.treatmentNames(alerts, locale);
    return alerts.map((alert) => alertView(alert, treatments));
  }

  async resolve(
    actor: AuthPrincipal,
    id: string,
    dto: ResolveAlertDto,
    ctx: RequestContext,
    locale: Locale = 'ca',
  ): Promise<AlertView> {
    const alert = await this.prisma.alert
      .findFirst({ where: { id, patient: this.access.visiblePatients(actor) } })
      .catch(() => null);
    if (!alert)
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Alerta no trobada',
        es: 'Alerta no encontrada',
        en: 'Alert not found',
      });
    if (alert.status === 'RESOLVED') {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: 'L’alerta ja està resolta',
        es: 'La alerta ya está resuelta',
        en: 'The alert has already been resolved',
      });
    }
    const resolved = await this.prisma.alert.update({
      where: { id },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        resolvedById: actor.id,
        resolutionAction: dto.action,
        resolutionNote: dto.note ?? null,
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'alert.resolve',
      entity: 'Alert',
      entityId: id,
      subjectUserId: alert.patientId,
      ip: ctx.ip,
      metadata: { action: dto.action },
    });
    return alertView(resolved, await this.treatmentNames([resolved], locale));
  }

  /** Nom del tractament de la sessió de cada alerta, en l'idioma demanat. */
  private async treatmentNames(alerts: AlertRow[], locale: Locale): Promise<Map<string, string>> {
    const ids = alerts.flatMap((alert) => {
      const sessionId = (alert.details as Record<string, unknown> | null)?.['sessionId'];
      // La columna és UUID: un valor que no ho sigui faria fallar la consulta sencera.
      return typeof sessionId === 'string' && UUID.test(sessionId) ? [sessionId] : [];
    });
    if (!ids.length) return new Map();
    const sessions = await this.prisma.scheduledSession.findMany({
      where: { id: { in: ids } },
      select: { id: true, planPhase: { select: { treatment: { select: { name: true } } } } },
    });
    return new Map(
      sessions.map((s) => [s.id, resolveText(s.planPhase.treatment.name, locale)] as const),
    );
  }
}
