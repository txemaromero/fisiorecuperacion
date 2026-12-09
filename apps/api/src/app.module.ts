import { Module } from '@nestjs/common';
import { ConditionalModule, ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AdminModule } from './admin/admin.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BackofficeModule } from './backoffice/backoffice.module';
import { CatalogModule } from './catalog/catalog.module';
import { ContentModule } from './content/content.module';
import { ChatModule } from './chat/chat.module';
import { validateEnv } from './config/env';
import { CryptoModule } from './crypto/crypto.module';
import { HealthModule } from './health/health.module';
import { InboxModule } from './inbox/inbox.module';
import { IntegrationsModule } from './integrations/health-record-connector';
import { JobsModule } from './jobs/jobs.module';
import { LegalModule } from './legal/legal.module';
import { DevMailboxModule } from './mail/dev-mailbox.controller';
import { MailModule } from './mail/mail.module';
import { MetricsModule } from './metrics/metrics.module';
import { PlansModule } from './plans/plans.module';
import { PrismaModule } from './prisma/prisma.module';
import { PublicConfigModule } from './public-config/public-config.module';
import { PushModule } from './push/push.module';
import { LocalMediaModule } from './storage/local-media.controller';
import { StorageModule } from './storage/storage.module';
import { StudyModule } from './study/study.module';
import { SyncModule } from './sync/sync.module';
import { TeleconsultationsModule } from './teleconsultations/teleconsultations.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      // L'.env és a l'arrel del monorepo; si s'executa des d'apps/api, es busca dos nivells amunt.
      envFilePath: ['.env', '../../.env'],
      // Els tests no llegeixen l'.env local: així són deterministes (valors per defecte de l'esquema).
      ignoreEnvFile: process.env['NODE_ENV'] === 'test',
      validate: validateEnv,
    }),
    ScheduleModule.forRoot(),
    JobsModule,
    PrismaModule,
    CryptoModule,
    MailModule,
    PushModule,
    AuditModule,
    StorageModule,
    HealthModule,
    LegalModule,
    AuthModule,
    UsersModule,
    BackofficeModule,
    PublicConfigModule,
    CatalogModule,
    PlansModule,
    ChatModule,
    TeleconsultationsModule,
    SyncModule,
    // Backoffice complet (Fase 8, ADR-060 a ADR-065).
    InboxModule,
    AssessmentsModule,
    MetricsModule,
    StudyModule,
    AdminModule,
    ContentModule,
    // Analítica pròpia amb consentiment (Fase 9, ADR-073).
    AnalyticsModule,
    // Punt d'extensió per a La Meva Salut / FHIR, sense implementació (ADR-075).
    IntegrationsModule,
    // Pujades i lectures de fitxers per l'API: només amb l'adaptador local (ADR-027).
    ConditionalModule.registerWhen(
      LocalMediaModule,
      (env: NodeJS.ProcessEnv) => (env['STORAGE_DRIVER'] ?? 'local') === 'local',
    ),
    // Bústia de correu per a Playwright: mai en producció (ADR-019).
    ConditionalModule.registerWhen(
      DevMailboxModule,
      (env: NodeJS.ProcessEnv) =>
        env['MAIL_TRANSPORT'] === 'memory' && env['NODE_ENV'] !== 'production',
    ),
  ],
})
export class AppModule {}
