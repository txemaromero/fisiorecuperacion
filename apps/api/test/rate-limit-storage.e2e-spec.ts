import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PgThrottlerStorage } from '../src/common/pg-throttler-storage';
import { createTestApp, type TestApp } from './utils/test-app';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('PgThrottlerStorage (e2e, ADR-085)', () => {
  let t: TestApp;
  let storage: PgThrottlerStorage;

  beforeAll(async () => {
    t = await createTestApp();
    storage = new PgThrottlerStorage(t.prisma);
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await t.prisma.rateLimitBucket.deleteMany();
  });

  it('counts within the window and starts again when it expires', async () => {
    const hit = () => storage.increment('ip-1', 400, 10, 400, 'global');
    expect(await hit()).toMatchObject({ totalHits: 1, isBlocked: false, timeToBlockExpire: 0 });
    const second = await hit();
    expect(second).toMatchObject({ totalHits: 2, isBlocked: false });
    expect(second.timeToExpire).toBe(1);
    // Cada clau té el seu comptador.
    expect(await storage.increment('ip-2', 400, 10, 400, 'global')).toMatchObject({ totalHits: 1 });

    await sleep(450);
    expect(await hit()).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('blocks past the limit for the block duration and then lets requests in again', async () => {
    const hit = () => storage.increment('ip-1', 60_000, 2, 500, 'auth');
    await hit();
    await hit();
    const over = await hit();
    expect(over).toMatchObject({ totalHits: 3, isBlocked: true, timeToBlockExpire: 1 });
    // Mentre dura el bloqueig, no compta més intents.
    expect(await hit()).toMatchObject({ totalHits: 3, isBlocked: true });

    await sleep(550);
    expect(await hit()).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('without a block duration, only refuses while the window has too many requests', async () => {
    const hit = () => storage.increment('ip-1', 60_000, 1, 0, 'global');
    expect(await hit()).toMatchObject({ totalHits: 1, isBlocked: false });
    expect(await hit()).toMatchObject({ totalHits: 2, isBlocked: true });
    expect(
      await t.prisma.rateLimitBucket.findUniqueOrThrow({ where: { key: 'ip-1' } }),
    ).toMatchObject({ blockedUntil: null });
  });

  it('purges the counters that no longer limit anything', async () => {
    await storage.increment('old', 1, 10, 1, 'global');
    await storage.increment('blocked', 1, 0, 60_000, 'global');
    await storage.increment('current', 60_000, 10, 60_000, 'global');
    await sleep(20);
    expect(await storage.purge()).toBe(1);
    const keys = (await t.prisma.rateLimitBucket.findMany()).map((b) => b.key).sort();
    expect(keys).toEqual(['blocked', 'current']);
  });
});
