import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Injectable,
  Logger,
  Module,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ANALYTICS_MAX_AGE_DAYS,
  ANALYTICS_MAX_COUNT,
  ANALYTICS_MAX_VISITS,
  ANALYTICS_RETENTION_MONTHS,
  ANALYTICS_SCREEN_MAX_LENGTH,
  type AnalyticsAccepted,
  APP_TIMEZONE,
  type AppUsageMetrics,
  isAnonymousScreen,
  type ScreenVisitInput,
} from '@e-rehab/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { AuthPrincipal } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { Env } from '../config/env';
import type { Prisma } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { JobRunner } from '../jobs/job-runner.service';
import { addLocalDays, fromDateColumn, localDateOf, toDateColumn } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';

class ScreenVisitDto implements ScreenVisitInput {
  @IsString()
  @MaxLength(ANALYTICS_SCREEN_MAX_LENGTH)
  screen: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  day: string;

  @IsInt()
  @Min(1)
  @Max(ANALYTICS_MAX_COUNT)
  count: number;
}

class AnalyticsBatchDto {
  @IsArray()
  @ArrayMaxSize(ANALYTICS_MAX_VISITS)
  @ValidateNested({ each: true })
  @Type(() => ScreenVisitDto)
  visits: ScreenVisitDto[];
}

/**
 * Analítica pròpia i mínima (ADR-073): quines pantalles es fan servir i amb quina
 * freqüència, només de qui ha donat el consentiment `ANALYTICS`. Sense dades de salut, sense ids a les
 * rutes i sense serveis de tercers.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly runner: JobRunner,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Suma les visites d'un lot. Sense el consentiment no es desa res (la app pot tenir visites d'abans
   * de revocar-lo). Es descarten les pantalles que no són plantilles anònimes i els dies fora de rang.
   */
  async record(userId: string, visits: readonly ScreenVisitInput[]): Promise<AnalyticsAccepted> {
    const consent = await this.prisma.consent.findFirst({
      where: { userId, type: 'ANALYTICS' },
      orderBy: { createdAt: 'desc' },
      select: { granted: true },
    });
    if (!consent?.granted) return { accepted: 0 };

    const today = localDateOf(this.clock.now());
    const oldest = addLocalDays(today, -ANALYTICS_MAX_AGE_DAYS);
    const totals = new Map<string, ScreenVisitInput>();
    for (const visit of visits) {
      if (!isAnonymousScreen(visit.screen) || visit.day > today || visit.day < oldest) continue;
      const key = `${visit.day} ${visit.screen}`;
      const current = totals.get(key);
      totals.set(key, { ...visit, count: (current?.count ?? 0) + visit.count });
    }
    const accepted = [...totals.values()];
    await this.prisma.$transaction(
      accepted.map((visit) =>
        this.prisma.screenVisit.upsert({
          where: {
            userId_day_screen: { userId, day: toDateColumn(visit.day), screen: visit.screen },
          },
          create: {
            userId,
            day: toDateColumn(visit.day),
            screen: visit.screen,
            count: visit.count,
          },
          update: { count: { increment: visit.count } },
        }),
      ),
    );
    return { accepted: accepted.length };
  }

  /** En revocar el consentiment o suprimir el compte (ADR-055, ADR-073). */
  async forget(userId: string, tx: Prisma.TransactionClient = this.prisma): Promise<number> {
    const { count } = await tx.screenVisit.deleteMany({ where: { userId } });
    return count;
  }

  /** Esborra les visites de fa més de 12 mesos. */
  async purge(now: Date): Promise<number> {
    const today = localDateOf(now);
    const [year, month, day] = today.split('-').map(Number) as [number, number, number];
    const limit = new Date(Date.UTC(year, month - 1 - ANALYTICS_RETENTION_MONTHS, day));
    const { count } = await this.prisma.screenVisit.deleteMany({ where: { day: { lt: limit } } });
    return count;
  }

  // Cada hora de 00:45 a 05:45; la clau és el dia (com `plans-nightly`, ADR-085).
  @Cron('45 0-5 * * *', { name: 'analytics-retention', timeZone: APP_TIMEZONE })
  async scheduled(): Promise<void> {
    if (!this.config.get('JOBS_ENABLED', { infer: true })) return;
    const now = this.clock.now();
    await this.runner
      .runOnce('analytics-retention', localDateOf(now), async () => ({
        deleted: await this.purge(now),
      }))
      .catch((error: unknown) => this.logger.error('Purga de l’analítica fallida', error as Error));
  }

  /** Agregats del període per al quadre de mètriques (dies locals, inclusius). */
  async usage(patients: Prisma.UserWhereInput, from: string, to: string): Promise<AppUsageMetrics> {
    const rows = await this.prisma.screenVisit.findMany({
      where: { user: patients, day: { gte: toDateColumn(from), lte: toDateColumn(to) } },
      select: { userId: true, day: true, screen: true, count: true },
    });
    const users = new Set<string>();
    const userDays = new Set<string>();
    const screens = new Map<string, { views: number; users: Set<string> }>();
    for (const row of rows) {
      users.add(row.userId);
      userDays.add(`${row.userId} ${fromDateColumn(row.day)}`);
      const entry = screens.get(row.screen) ?? { views: 0, users: new Set<string>() };
      entry.views += row.count;
      entry.users.add(row.userId);
      screens.set(row.screen, entry);
    }
    return {
      activeUsers: users.size,
      averageActiveDays:
        users.size === 0 ? null : Math.round((userDays.size / users.size) * 10) / 10,
      screens: [...screens.entries()]
        .map(([screen, entry]) => ({ screen, views: entry.views, users: entry.users.size }))
        .sort((a, b) => b.views - a.views || a.screen.localeCompare(b.screen))
        .slice(0, 10),
    };
  }
}

@ApiTags('me')
@ApiBearerAuth()
@Controller('me/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** Lot de visites de pantalles de la app (cada 5 minuts o en sortir-ne). */
  @Post()
  @Roles('PATIENT', 'GUARDIAN')
  @HttpCode(HttpStatus.ACCEPTED)
  record(
    @CurrentUser() principal: AuthPrincipal,
    @Body() dto: AnalyticsBatchDto,
  ): Promise<AnalyticsAccepted> {
    return this.analytics.record(principal.id, dto.visits);
  }
}

@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
