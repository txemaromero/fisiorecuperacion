import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { PgThrottlerStorage } from '../common/pg-throttler-storage';
import { AppThrottlerGuard, throttlerOptions } from '../common/rate-limit';
import type { Env } from '../config/env';
import { ConsentsModule } from '../consents/consents.module';
import { PrismaService } from '../prisma/prisma.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleAuthLibraryVerifier, GoogleVerifier } from './google-verifier';
import { GuardianController } from './guardian.controller';
import { GuardianService } from './guardian.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { MfaService } from './mfa.service';
import { RolesGuard } from './guards/roles.guard';
import { RefreshCookie } from './refresh-cookie';
import { RevokedAccessService } from './revoked-access.service';
import { SessionService } from './session.service';
import { TokenService } from './token.service';
import { TotpService } from './totp.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: { algorithm: 'HS256' },
      }),
    }),
    // Límits per IP: un de global i un d'estricte per a l'autenticació (`@StrictRateLimit()`, ADR-067).
    // Els comptadors, a PostgreSQL: el límit és el mateix amb una instància o amb diverses (ADR-085).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService<Env, true>, prisma: PrismaService) =>
        throttlerOptions(
          config.get('RATE_LIMIT_PER_MINUTE', { infer: true }),
          config.get('AUTH_RATE_LIMIT_PER_MINUTE', { infer: true }),
          new PgThrottlerStorage(prisma),
        ),
    }),
    ConsentsModule,
  ],
  controllers: [AuthController, GuardianController],
  providers: [
    AuthService,
    TokenService,
    SessionService,
    RevokedAccessService,
    GuardianService,
    RefreshCookie,
    TotpService,
    MfaService,
    { provide: GoogleVerifier, useClass: GoogleAuthLibraryVerifier },
    // Ordre: primer el límit de peticions, després s'identifica l'usuari i es comproven els rols.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [
    AuthService,
    TokenService,
    SessionService,
    GuardianService,
    RefreshCookie,
    RevokedAccessService,
  ],
})
export class AuthModule {}
