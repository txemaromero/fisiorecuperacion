import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  PrismaHealthIndicator,
} from '@nestjs/terminus';
import type { HealthResponse } from '@e-rehab/shared';
import { Public } from '../auth/decorators/public.decorator';
import type { Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';

@ApiTags('health')
@Public()
// Els comproven els orquestradors i els balancejadors sovint: sense límit de peticions.
@SkipThrottle({ global: true })
@Controller('health')
export class HealthController {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
    private readonly indicators: HealthIndicatorService,
    private readonly storage: StorageService,
  ) {}

  /** Liveness: respon sempre que el procés està viu (healthcheck de Docker). */
  @Get()
  @ApiOkResponse({ description: "L'API està en marxa." })
  check(): HealthResponse {
    return {
      status: 'ok',
      service: 'e-rehab-api',
      version: this.config.get('APP_VERSION', { infer: true }),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  /** Readiness: comprova la BD i l'emmagatzematge (amb S3, crea el bucket si encara no existeix). */
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.prismaHealth.pingCheck('database', this.prisma).withTimeout(3000),
      () => this.storageCheck(),
    ]);
  }

  private async storageCheck() {
    const indicator = this.indicators.check('storage');
    try {
      await this.storage.healthCheck();
      return indicator.up();
    } catch (error) {
      return indicator.down({ message: (error as Error).message });
    }
  }
}
