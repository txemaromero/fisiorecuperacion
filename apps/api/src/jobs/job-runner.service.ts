import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Una execució que dura més que això sense acabar es dona per abandonada (ADR-085). */
export const DEFAULT_JOB_LEASE_MS = 30 * 60_000;

export interface RunOnceOptions {
  /** Temps després del qual una execució sense acabar es pot reprendre (per defecte, 30 min). */
  leaseMs?: number;
}

/**
 * Execució única de les tasques programades (ADR-031): abans de començar s'insereix una fila a
 * `JobRun` amb clau única (nom, clau de l'execució). Si ja hi és, una altra instància de l'API se
 * n'ocupa; si la tasca falla, s'esborra la fila perquè es pugui tornar a provar.
 *
 * Si la instància que la feia s'atura a mitges (p. ex., en un desplegament), la fila queda sense
 * `finishedAt`: passat el termini (`leaseMs`), una altra instància la reprèn (ADR-085).
 */
@Injectable()
export class JobRunner {
  private readonly logger = new Logger(JobRunner.name);

  constructor(private readonly prisma: PrismaService) {}

  async runOnce<T>(
    name: string,
    runKey: string,
    job: () => Promise<T>,
    options: RunOnceOptions = {},
  ): Promise<T | null> {
    if (!(await this.claim(name, runKey, options.leaseMs ?? DEFAULT_JOB_LEASE_MS))) return null;
    try {
      const result = await job();
      await this.prisma.jobRun.update({
        where: { name_runKey: { name, runKey } },
        data: { finishedAt: new Date() },
      });
      this.logger.log(`${name} (${runKey}): ${JSON.stringify(result)}`);
      return result;
    } catch (error) {
      await this.prisma.jobRun.delete({ where: { name_runKey: { name, runKey } } });
      throw error;
    }
  }

  /**
   * Es queda l'execució si és nova o si està abandonada. L'`updateMany` condicional és atòmic: si dues
   * instàncies la volen reprendre alhora, només una actualitza la fila.
   */
  private async claim(name: string, runKey: string, leaseMs: number): Promise<boolean> {
    try {
      await this.prisma.jobRun.create({ data: { name, runKey } });
      return true;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }
    const { count } = await this.prisma.jobRun.updateMany({
      where: {
        name,
        runKey,
        finishedAt: null,
        startedAt: { lt: new Date(Date.now() - leaseMs) },
      },
      data: { startedAt: new Date() },
    });
    if (count === 1) this.logger.warn(`${name} (${runKey}): es reprèn una execució abandonada`);
    return count === 1;
  }
}
