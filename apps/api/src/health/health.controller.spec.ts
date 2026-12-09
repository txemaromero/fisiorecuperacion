import { ConfigService } from '@nestjs/config';
import type {
  HealthCheckService,
  HealthIndicatorService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env';
import type { PrismaService } from '../prisma/prisma.service';
import type { StorageService } from '../storage/storage.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('reports ok with the configured version', () => {
    const config = { get: () => '1.2.3' } as unknown as ConfigService<Env, true>;
    const result = new HealthController(
      config,
      {} as HealthCheckService,
      {} as PrismaHealthIndicator,
      {} as PrismaService,
      {} as HealthIndicatorService,
      {} as StorageService,
    ).check();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('e-rehab-api');
    expect(result.version).toBe('1.2.3');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });
});
