import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import type { Env } from '../config/env';
import type { PrismaService } from '../prisma/prisma.service';
import { RevokedAccessService } from './revoked-access.service';

const TTL_SECONDS = 900;

describe('RevokedAccessService', () => {
  const accessRevocation = {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    upsert: vi.fn(),
  };
  let warn: MockInstance;

  const service = (syncSeconds: number) => {
    const env: Partial<Env> = {
      JWT_ACCESS_TTL_SECONDS: TTL_SECONDS,
      REVOCATION_SYNC_SECONDS: syncSeconds,
    };
    const config = { get: (key: keyof Env) => env[key] };
    return new RevokedAccessService(
      { accessRevocation } as unknown as PrismaService,
      config as unknown as ConfigService<Env, true>,
    );
  };
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-11-25T10:00:00Z') });
    vi.resetAllMocks();
    accessRevocation.findMany.mockResolvedValue([]);
    accessRevocation.deleteMany.mockResolvedValue({ count: 0 });
    accessRevocation.upsert.mockResolvedValue({});
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('reads the revocations of the other instances periodically until it is destroyed', async () => {
    const revocations = service(5);
    await revocations.onModuleInit();
    expect(accessRevocation.findMany).toHaveBeenCalledTimes(1);
    expect(revocations.isRevoked('anna')).toBe(false);

    // Una altra instància revoca l'usuari: es veu a la sincronització següent.
    accessRevocation.findMany.mockResolvedValue([{ userId: 'anna', revokedAt: new Date() }]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(accessRevocation.findMany).toHaveBeenCalledTimes(2);
    expect(revocations.isRevoked('anna')).toBe(true);
    // Cada sincronització esborra les revocacions més velles que un access token.
    expect(accessRevocation.deleteMany).toHaveBeenLastCalledWith({
      where: { revokedAt: { lte: new Date(Date.now() - TTL_SECONDS * 1000) } },
    });

    revocations.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(accessRevocation.findMany).toHaveBeenCalledTimes(2);
    revocations.onModuleDestroy();
  });

  it('keeps syncing after a failed read', async () => {
    const revocations = service(5);
    await revocations.onModuleInit();
    accessRevocation.findMany.mockRejectedValueOnce(new Error('BD no disponible'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('BD no disponible'));

    accessRevocation.findMany.mockResolvedValue([{ userId: 'anna', revokedAt: new Date() }]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(revocations.isRevoked('anna')).toBe(true);
    revocations.onModuleDestroy();
  });

  it('only reads at start when the periodic sync is disabled', async () => {
    const revocations = service(0);
    await revocations.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(accessRevocation.findMany).toHaveBeenCalledTimes(1);
    revocations.onModuleDestroy();
  });

  it('invalidates only the tokens issued before the revocation, while it lasts', async () => {
    const revocations = service(0);
    const before = seconds(new Date(Date.now() - 1_000));
    await revocations.revoke('anna');
    expect(accessRevocation.upsert).toHaveBeenCalledWith({
      where: { userId: 'anna' },
      create: { userId: 'anna', revokedAt: new Date() },
      update: { revokedAt: new Date() },
    });
    expect(revocations.isRevoked('anna', before)).toBe(true);
    expect(revocations.isRevoked('anna')).toBe(true);
    expect(revocations.isRevoked('pau', before)).toBe(false);

    vi.advanceTimersByTime(2_000);
    expect(revocations.isRevoked('anna', seconds(new Date()))).toBe(false);

    // Passat el temps de vida d'un access token, la revocació ja no cal.
    vi.advanceTimersByTime(TTL_SECONDS * 1000);
    expect(revocations.isRevoked('anna', before)).toBe(false);
  });

  it('tells every listener about each new revocation, even if one of them fails', async () => {
    const revocations = service(0);
    const failing = vi.fn(() => {
      throw new Error('socket tancat');
    });
    const listener = vi.fn();
    revocations.onRevoke(failing);
    const unsubscribe = revocations.onRevoke(listener);

    await revocations.revoke('anna');
    expect(failing).toHaveBeenCalledWith('anna');
    expect(listener).toHaveBeenCalledWith('anna');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('socket tancat'));

    // Una revocació ja coneguda (o més antiga) que arriba en sincronitzar no torna a avisar.
    accessRevocation.findMany.mockResolvedValue([
      { userId: 'anna', revokedAt: new Date(Date.now() - 1_000) },
    ]);
    await revocations.sync();
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    vi.advanceTimersByTime(1_000);
    await revocations.revoke('anna');
    expect(failing).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
