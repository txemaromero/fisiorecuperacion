import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode } from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const patientNotFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Pacient no trobat',
    es: 'Paciente no encontrado',
    en: 'Patient not found',
  });

/**
 * Autorització per relació (ADR-021): un fisioterapeuta només veu els pacients que té
 * assignats; un administrador els veu tots. Per a un pacient aliè la resposta és 404, igual que si no
 * existís, per no revelar-ne l'existència. Les fases següents (plans, xat, valoracions) el reutilitzen.
 */
@Injectable()
export class PatientAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Filtre de pacients visibles per a un professional. */
  visiblePatients(principal: AuthPrincipal): Prisma.UserWhereInput {
    const base: Prisma.UserWhereInput = { role: 'PATIENT', status: { not: 'DELETED' } };
    if (principal.role === 'ADMIN') return base;
    if (principal.role === 'PHYSIO') {
      return { ...base, assignedPhysios: { some: { physioId: principal.id, endedAt: null } } };
    }
    return { ...base, id: { in: [] } };
  }

  /** Comprova l'accés i retorna l'id normalitzat. */
  async assertCanAccess(principal: AuthPrincipal, patientId: string): Promise<string> {
    if (!UUID.test(patientId)) throw patientNotFound();
    const visible = await this.prisma.user.count({
      where: { AND: [{ id: patientId }, this.visiblePatients(principal)] },
    });
    if (visible === 0) throw patientNotFound();
    return patientId;
  }
}
