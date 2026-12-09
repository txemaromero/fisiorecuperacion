import { Injectable, Logger } from '@nestjs/common';
import type { Role } from '@e-rehab/shared';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  /** Qui fa l'acció (null si és anònima, p. ex., un intent d'inici de sessió fallit). */
  actorId?: string | null;
  actorRole?: Role | null;
  /** Verb en format `àmbit.acció`, p. ex., `auth.login` o `patient.read`. */
  action: string;
  entity: string;
  entityId?: string | null;
  /** Persona les dades de la qual s'han consultat o modificat. */
  subjectUserId?: string | null;
  ip?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Registre d'auditoria (taula de només inserció). Cal auditar tota lectura o escriptura de dades de salut
 * per part dels professionals i els esdeveniments de seguretat del compte.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx: Prisma.TransactionClient = this.prisma): Promise<void> {
    await tx.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorRole: entry.actorRole ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        subjectUserId: entry.subjectUserId ?? null,
        ip: entry.ip ?? null,
        metadata: entry.metadata,
      },
    });
  }

  /** Per a esdeveniments que no han de fer fallar la petició si l'auditoria falla (es deixa constància al log). */
  async recordSafely(entry: AuditEntry): Promise<void> {
    try {
      await this.record(entry);
    } catch (error) {
      this.logger.error(`No s'ha pogut auditar ${entry.action}`, error as Error);
    }
  }
}
