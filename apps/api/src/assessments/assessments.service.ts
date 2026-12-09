import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  type AssessmentComparison,
  type AssessmentData,
  type AssessmentInput,
  type AssessmentView,
  compareAssessments,
  validateAssessment,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import { DataCipher } from '../crypto/data-cipher.service';
import type { ClinicalAssessment, Prisma } from '../generated/prisma/client';
import { fromDateColumn, toDateColumn } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';

type AssessmentRow = ClinicalAssessment & { physio: { id: string; fullName: string } | null };

const include = { physio: { select: { id: true, fullName: true } } } as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const notFound = () =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Valoració no trobada',
    es: 'Valoración no encontrada',
    en: 'Assessment not found',
  });

/**
 * Valoracions clíniques (ADR-061): balanç articular i muscular (Daniels),
 * dolor, vida diària, escala específica, adherència i saturació, i a la final, satisfacció i millora.
 * Accés per relació (`PatientAccessService`) i cada lectura o escriptura auditada (ADR-021).
 */
@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly audit: AuditService,
    private readonly cipher: DataCipher,
  ) {}

  view(row: AssessmentRow): AssessmentView {
    return {
      id: row.id,
      patientId: row.patientId,
      kind: row.kind,
      assessedOn: fromDateColumn(row.assessedOn),
      planId: row.planId,
      physio: row.physio,
      data: row.data as unknown as AssessmentData,
      notes: row.notesEnc ? this.cipher.decrypt(row.notesEnc) : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(
    principal: AuthPrincipal,
    patientId: string,
    ctx: RequestContext,
  ): Promise<AssessmentView[]> {
    const id = await this.access.assertCanAccess(principal, patientId);
    const rows = await this.prisma.clinicalAssessment.findMany({
      where: { patientId: id },
      include,
      orderBy: [{ assessedOn: 'asc' }, { createdAt: 'asc' }],
    });
    await this.record(principal, 'assessment.list', id, null, ctx, { count: rows.length });
    return rows.map((row) => this.view(row));
  }

  /** La inicial amb l'última final (o, si encara no n'hi ha, l'última de seguiment). */
  async compare(
    principal: AuthPrincipal,
    patientId: string,
    ctx: RequestContext,
  ): Promise<AssessmentComparison> {
    const id = await this.access.assertCanAccess(principal, patientId);
    const rows = await this.prisma.clinicalAssessment.findMany({
      where: { patientId: id },
      include,
      orderBy: [{ assessedOn: 'asc' }, { createdAt: 'asc' }],
    });
    await this.record(principal, 'assessment.compare', id, null, ctx);
    const { initial, latest } = pickComparison(rows);
    return {
      initial: initial ? this.view(initial) : null,
      latest: latest ? this.view(latest) : null,
      rows: compareAssessments(
        (initial?.data as unknown as AssessmentData) ?? null,
        (latest?.data as unknown as AssessmentData) ?? null,
      ),
    };
  }

  async create(
    principal: AuthPrincipal,
    patientId: string,
    input: AssessmentInput,
    ctx: RequestContext,
  ): Promise<AssessmentView> {
    const id = await this.access.assertCanAccess(principal, patientId);
    const data = await this.validate(id, input);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.clinicalAssessment.create({
        data: {
          patientId: id,
          physioId: principal.id,
          planId: input.planId ?? null,
          kind: input.kind,
          assessedOn: toDateColumn(input.assessedOn),
          data: data as unknown as Prisma.InputJsonValue,
          notesEnc: input.notes?.trim() ? this.cipher.encrypt(input.notes.trim()) : null,
        },
        include,
      });
      await this.record(
        principal,
        'assessment.create',
        id,
        created.id,
        ctx,
        {
          kind: input.kind,
        },
        tx,
      );
      return created;
    });
    return this.view(row);
  }

  async update(
    principal: AuthPrincipal,
    patientId: string,
    assessmentId: string,
    input: AssessmentInput,
    ctx: RequestContext,
  ): Promise<AssessmentView> {
    const id = await this.access.assertCanAccess(principal, patientId);
    const existing = await this.find(id, assessmentId);
    const data = await this.validate(id, input);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.clinicalAssessment.update({
        where: { id: existing.id },
        data: {
          planId: input.planId ?? null,
          kind: input.kind,
          assessedOn: toDateColumn(input.assessedOn),
          data: data as unknown as Prisma.InputJsonValue,
          notesEnc: input.notes?.trim() ? this.cipher.encrypt(input.notes.trim()) : null,
        },
        include,
      });
      await this.record(
        principal,
        'assessment.update',
        id,
        existing.id,
        ctx,
        {
          kind: input.kind,
        },
        tx,
      );
      return updated;
    });
    return this.view(row);
  }

  /** Només l'autor o l'administració. */
  async remove(
    principal: AuthPrincipal,
    patientId: string,
    assessmentId: string,
    ctx: RequestContext,
  ): Promise<void> {
    const id = await this.access.assertCanAccess(principal, patientId);
    const existing = await this.find(id, assessmentId);
    if (principal.role !== 'ADMIN' && existing.physioId !== principal.id) {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, {
        ca: "Només qui l'ha feta o l'administració pot esborrar la valoració",
        es: 'Solo quien la ha hecho o la administración puede borrar la valoración',
        en: 'Only the person who made the assessment or an administrator can delete it',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.clinicalAssessment.delete({ where: { id: existing.id } });
      await this.record(principal, 'assessment.delete', id, existing.id, ctx, undefined, tx);
    });
  }

  private async find(patientId: string, assessmentId: string): Promise<ClinicalAssessment> {
    const row = await this.prisma.clinicalAssessment
      .findFirst({ where: { id: assessmentId, patientId } })
      .catch(() => null);
    if (!row) throw notFound();
    return row;
  }

  private async validate(patientId: string, input: AssessmentInput): Promise<AssessmentData> {
    if (!DATE.test(input.assessedOn) || Number.isNaN(Date.parse(input.assessedOn))) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        { ca: 'Data no vàlida', es: 'Fecha no válida', en: 'Invalid date' },
        {
          fields: ['assessedOn'],
        },
      );
    }
    const result = validateAssessment(input.kind, input.data);
    if (!result.ok) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiErrorCode.VALIDATION_FAILED,
        {
          ca: 'Revisa els valors de la valoració',
          es: 'Revisa los valores de la valoración',
          en: 'Check the assessment values',
        },
        { fields: result.errors },
      );
    }
    if (input.planId) {
      const plan = await this.prisma.treatmentPlan.count({
        where: { id: input.planId, patientId },
      });
      if (plan === 0) {
        throw new ApiException(
          HttpStatus.BAD_REQUEST,
          ApiErrorCode.VALIDATION_FAILED,
          {
            ca: 'El pla no és d’aquest pacient',
            es: 'El plan no es de este paciente',
            en: 'The plan does not belong to this patient',
          },
          { fields: ['planId'] },
        );
      }
    }
    return result.data;
  }

  private record(
    principal: AuthPrincipal,
    action: string,
    patientId: string,
    entityId: string | null,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: principal.id,
        actorRole: principal.role,
        action,
        entity: 'ClinicalAssessment',
        entityId,
        subjectUserId: patientId,
        ip: ctx.ip,
        metadata,
      },
      tx,
    );
  }
}

/** Primera inicial i l'última final; si no hi ha final, l'última de seguiment (ordenades per data). */
export function pickComparison<T extends Pick<ClinicalAssessment, 'kind'>>(
  rows: readonly T[],
): { initial: T | null; latest: T | null } {
  const initial = rows.find((row) => row.kind === 'INITIAL') ?? null;
  const finals = rows.filter((row) => row.kind === 'FINAL');
  const followUps = rows.filter((row) => row.kind === 'FOLLOW_UP');
  return { initial, latest: finals.at(-1) ?? followUps.at(-1) ?? null };
}
