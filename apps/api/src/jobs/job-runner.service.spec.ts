import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { JobRunner } from './job-runner.service';

const duplicate = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

describe('JobRunner', () => {
  const jobRun = { create: vi.fn(), update: vi.fn(), delete: vi.fn(), updateMany: vi.fn() };
  const runner = new JobRunner({ jobRun } as unknown as PrismaService);
  const key = { name_runKey: { name: 'plans-nightly', runKey: '2026-11-25' } };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs the job and marks the run as finished', async () => {
    const job = vi.fn().mockResolvedValue({ missed: 2 });
    await expect(runner.runOnce('plans-nightly', '2026-11-25', job)).resolves.toEqual({
      missed: 2,
    });
    expect(jobRun.create).toHaveBeenCalledWith({
      data: { name: 'plans-nightly', runKey: '2026-11-25' },
    });
    expect(jobRun.update).toHaveBeenCalledWith({
      where: key,
      data: { finishedAt: expect.any(Date) },
    });
    expect(jobRun.delete).not.toHaveBeenCalled();
  });

  it('skips the job when another instance already holds the same key', async () => {
    jobRun.create.mockRejectedValue(duplicate());
    jobRun.updateMany.mockResolvedValue({ count: 0 });
    const job = vi.fn();
    await expect(runner.runOnce('plans-nightly', '2026-11-25', job)).resolves.toBeNull();
    expect(job).not.toHaveBeenCalled();
    // Només la reprèn si està sense acabar i és més antiga que el termini (ADR-085).
    const [{ where }] = jobRun.updateMany.mock.calls[0] as [{ where: { startedAt: { lt: Date } } }];
    expect(where).toMatchObject({ name: 'plans-nightly', runKey: '2026-11-25', finishedAt: null });
    expect(Date.now() - where.startedAt.lt.getTime()).toBeGreaterThanOrEqual(30 * 60_000);
  });

  it('takes over a run left unfinished past its lease (ADR-085)', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jobRun.create.mockRejectedValue(duplicate());
    jobRun.updateMany.mockResolvedValue({ count: 1 });
    const job = vi.fn().mockResolvedValue({ reminders: 1 });
    await expect(
      runner.runOnce('teleconsultation-reminders', 'slot', job, { leaseMs: 60_000 }),
    ).resolves.toEqual({ reminders: 1 });
    const [{ where }] = jobRun.updateMany.mock.calls[0] as [{ where: { startedAt: { lt: Date } } }];
    expect(Date.now() - where.startedAt.lt.getTime()).toBeLessThan(61_000);
    expect(jobRun.update).toHaveBeenCalled();
  });

  it('does not run the job if the run cannot be registered for another reason', async () => {
    jobRun.create.mockRejectedValue(new Error('connexió perduda'));
    const job = vi.fn();
    await expect(runner.runOnce('plans-nightly', '2026-11-25', job)).rejects.toThrow(
      'connexió perduda',
    );
    expect(job).not.toHaveBeenCalled();
    expect(jobRun.delete).not.toHaveBeenCalled();
  });

  it('forgets a failed run so that it can be retried', async () => {
    const job = vi.fn().mockRejectedValue(new Error('ha fallat'));
    await expect(runner.runOnce('plans-nightly', '2026-11-25', job)).rejects.toThrow('ha fallat');
    expect(jobRun.delete).toHaveBeenCalledWith({ where: key });
    expect(jobRun.update).not.toHaveBeenCalled();
  });
});
