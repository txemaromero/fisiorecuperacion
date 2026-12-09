import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type StudyAssessmentState,
  type StudyGroup,
  type StudySettings,
  type StudyStatus,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Prisma } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { addLocalDays, fromDateColumn, localDateOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { assignGroups } from './randomization';

export const STUDY_KEY = 'study';

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  enabled: false,
  seed: 'e-rehab-estudi-2026',
  followUpDays: 90,
};

/** Pacients que poden participar en l'estudi (no suprimits). */
const eligible: Prisma.UserWhereInput = { role: 'PATIENT', status: { not: 'DELETED' } };

/**
 * Mode estudi (RF-BO-8, ADR-065): grups intervenció i control amb assignació aleatòria reproduïble,
 * seguiment de l'ús del grup intervenció i de les valoracions inicial i final (als 3 mesos).
 */
@Injectable()
export class StudyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async settings(): Promise<StudySettings> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: STUDY_KEY } });
    return { ...DEFAULT_STUDY_SETTINGS, ...((row?.value as Partial<StudySettings>) ?? {}) };
  }

  async updateSettings(
    actor: AuthPrincipal,
    input: StudySettings,
    ctx: RequestContext,
  ): Promise<StudySettings> {
    const current = await this.settings();
    const enrolled = await this.prisma.studyEnrollment.count();
    // Amb participants, canviar la llavor faria que l'assignació ja no fos reproduïble.
    if (enrolled > 0 && input.seed !== current.seed) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ApiErrorCode.CONFLICT,
        {
          ca: 'La llavor no es pot canviar quan ja hi ha participants',
          es: 'La semilla no se puede cambiar cuando ya hay participantes',
          en: 'The seed cannot be changed once there are participants',
        },
        { field: 'seed' },
      );
    }
    const value: StudySettings = {
      enabled: input.enabled,
      seed: input.seed.trim(),
      followUpDays: input.followUpDays,
    };
    await this.prisma.appSetting.upsert({
      where: { key: STUDY_KEY },
      update: { value: value as unknown as Prisma.InputJsonValue, updatedById: actor.id },
      create: {
        key: STUDY_KEY,
        value: value as unknown as Prisma.InputJsonValue,
        updatedById: actor.id,
      },
    });
    await this.record(actor, 'study.settings', ctx, { ...value });
    return value;
  }

  async status(actor: AuthPrincipal, ctx: RequestContext): Promise<StudyStatus> {
    const settings = await this.settings();
    const enrollments = await this.prisma.studyEnrollment.findMany({
      where: { patient: eligible },
      include: { patient: { select: { id: true, fullName: true } } },
      orderBy: { enrolledAt: 'asc' },
    });
    const ids = enrollments.map((e) => e.patientId);
    const [sessions, messages, assessments, candidates] = await Promise.all([
      this.prisma.scheduledSession.findMany({
        where: { patientId: { in: ids }, status: 'DONE' },
        select: { patientId: true, completedAt: true, scheduledAt: true },
      }),
      this.prisma.message.findMany({
        where: {
          conversation: { patientId: { in: ids } },
          fromStaff: false,
          kind: { not: 'SYSTEM' },
        },
        select: { sentAt: true, conversation: { select: { patientId: true } } },
      }),
      this.prisma.clinicalAssessment.findMany({
        where: { patientId: { in: ids } },
        select: { patientId: true, kind: true, assessedOn: true },
      }),
      this.prisma.user.findMany({
        where: { ...eligible, studyEnrollment: null },
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' },
      }),
    ]);
    const today = localDateOf(this.clock.now());
    await this.record(actor, 'study.read', ctx, { participants: ids.length });
    return {
      settings,
      groups: {
        INTERVENTION: enrollments.filter((e) => e.group === 'INTERVENTION').length,
        CONTROL: enrollments.filter((e) => e.group === 'CONTROL').length,
      },
      candidates,
      participants: enrollments.map((enrollment) => {
        const since = enrollment.enrolledAt;
        const start = localDateOf(since);
        const done = sessions.filter(
          (s) => s.patientId === enrollment.patientId && (s.completedAt ?? s.scheduledAt) >= since,
        );
        const sent = messages.filter(
          (m) => m.conversation.patientId === enrollment.patientId && m.sentAt >= since,
        );
        const activeDays = new Set([
          ...done.map((s) => localDateOf(s.completedAt ?? s.scheduledAt)),
          ...sent.map((m) => localDateOf(m.sentAt)),
        ]);
        const own = assessments.filter((a) => a.patientId === enrollment.patientId);
        const finalDueOn = addLocalDays(start, settings.followUpDays);
        const hasFinal = own.some(
          (a) => a.kind === 'FINAL' && fromDateColumn(a.assessedOn) >= start,
        );
        const finalState: StudyAssessmentState = hasFinal
          ? 'DONE'
          : today >= finalDueOn
            ? 'PENDING'
            : 'NOT_DUE';
        return {
          patient: enrollment.patient,
          group: enrollment.group,
          enrolledAt: enrollment.enrolledAt.toISOString(),
          usage: {
            sessionsCompleted: done.length,
            activeDays: activeDays.size,
            messages: sent.length,
          },
          initialAssessment: own.some((a) => a.kind === 'INITIAL') ? 'DONE' : 'PENDING',
          finalAssessment: finalState,
          finalDueOn,
        };
      }),
    };
  }

  /**
   * Inscriu pacients i els assigna un grup. Cada lot es barreja amb la llavor i comença pel grup que en
   * té menys, de manera que els grups queden equilibrats.
   */
  async enroll(
    actor: AuthPrincipal,
    patientIds: readonly string[],
    ctx: RequestContext,
  ): Promise<Record<string, StudyGroup>> {
    const settings = await this.settings();
    if (!settings.enabled) {
      throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
        ca: "Cal activar el mode estudi abans d'inscriure-hi pacients",
        es: 'Hay que activar el modo estudio antes de inscribir pacientes',
        en: 'Study mode must be enabled before enrolling patients',
      });
    }
    const patients = await this.prisma.user.findMany({
      where: { ...eligible, id: { in: [...patientIds] }, studyEnrollment: null },
      select: { id: true },
    });
    if (patients.length === 0) return {};
    const counts = await this.prisma.studyEnrollment.groupBy({
      by: ['group'],
      _count: { _all: true },
    });
    const count = (group: StudyGroup) => counts.find((c) => c.group === group)?._count._all ?? 0;
    const first: StudyGroup =
      count('INTERVENTION') <= count('CONTROL') ? 'INTERVENTION' : 'CONTROL';
    const groups = assignGroups(
      patients.map((p) => p.id),
      settings.seed,
      first,
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.studyEnrollment.createMany({
        data: [...groups].map(([patientId, group]) => ({
          patientId,
          group,
          seed: settings.seed,
          enrolledById: actor.id,
          enrolledAt: this.clock.now(),
        })),
      });
      for (const [patientId, group] of groups) {
        await this.audit.record(
          {
            actorId: actor.id,
            actorRole: actor.role,
            action: 'study.enroll',
            entity: 'StudyEnrollment',
            entityId: patientId,
            subjectUserId: patientId,
            ip: ctx.ip,
            metadata: { group },
          },
          tx,
        );
      }
    });
    return Object.fromEntries(groups);
  }

  async withdraw(actor: AuthPrincipal, patientId: string, ctx: RequestContext): Promise<void> {
    const { count } = await this.prisma.studyEnrollment.deleteMany({ where: { patientId } });
    if (count === 0) {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'No participa a l’estudi',
        es: 'No participa en el estudio',
        en: 'Not taking part in the study',
      });
    }
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'study.withdraw',
      entity: 'StudyEnrollment',
      entityId: patientId,
      subjectUserId: patientId,
      ip: ctx.ip,
    });
  }

  private record(
    actor: AuthPrincipal,
    action: string,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    return this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action,
      entity: 'Study',
      ip: ctx.ip,
      metadata,
    });
  }
}
