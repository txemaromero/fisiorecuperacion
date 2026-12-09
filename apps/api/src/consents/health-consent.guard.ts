import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode } from '@e-rehab/shared';
import type { Request } from 'express';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Tractament de dades de salut (art. 9 RGPD, ADR-056): un pacient que ha revocat el consentiment
 * `HEALTH_DATA` no pot continuar enviant ni consultant dades de salut fins que el torni a donar. Els
 * consentiments d'un menor els dona el tutor, però queden a nom del menor (ADR-018).
 */
@Injectable()
export class HealthConsentGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<Request & { user?: AuthPrincipal }>().user;
    if (user?.role !== 'PATIENT') return true;
    const latest = await this.prisma.consent.findFirst({
      where: { userId: user.id, type: 'HEALTH_DATA' },
      orderBy: { createdAt: 'desc' },
      select: { granted: true },
    });
    if (latest?.granted) return true;
    throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.CONSENT_REQUIRED, {
      ca: 'Cal el consentiment per al tractament de dades de salut',
      es: 'Hace falta el consentimiento para el tratamiento de datos de salud',
      en: 'Consent to the processing of health data is required',
    });
  }
}
