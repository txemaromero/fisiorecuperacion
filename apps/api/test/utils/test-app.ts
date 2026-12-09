import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { getOptionsToken } from '@nestjs/throttler';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { PgThrottlerStorage } from '../../src/common/pg-throttler-storage';
import { throttlerOptions } from '../../src/common/rate-limit';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  close(): Promise<void>;
}

/** Arrenca l'API completa (mateixa configuració que `main.ts`) contra la BD de tests. */
export async function createTestApp(
  customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (customize) builder = customize(builder);
  const moduleRef = await builder.compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return { app, prisma: app.get(PrismaService), close: () => app.close() };
}

/**
 * Límits de peticions propis d'un test, amb els comptadors a PostgreSQL com a l'API (ADR-085). Els
 * comptadors es comparteixen entre apps de la mateixa BD: el test els ha de buidar en començar
 * (`prisma.rateLimitBucket.deleteMany()`).
 */
export function withRateLimits(perMinute: number, strictPerMinute: number) {
  return (builder: TestingModuleBuilder): TestingModuleBuilder =>
    builder.overrideProvider(getOptionsToken()).useFactory({
      factory: (prisma: PrismaService) =>
        throttlerOptions(perMinute, strictPerMinute, new PgThrottlerStorage(prisma)),
      inject: [PrismaService],
    });
}

/** Buida totes les taules (excepte les migracions). TRUNCATE no activa els triggers de només inserció. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map(({ tablename }) => `"public"."${tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
