import { Injectable } from '@nestjs/common';
import type { InjuryHistoryItem, Locale, PlanDecision, PlanStatus } from '@e-rehab/shared';
import { resolveText } from '../common/locale';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Historial de lesions (RF-13, ADR-057): els plans del pacient, actius i tancats, amb les zones, els
 * tractaments, les sessions fetes i la decisió final. Es genera a partir de l'activitat a la app.
 */
@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async history(patientId: string, locale: Locale): Promise<InjuryHistoryItem[]> {
    const plans = await this.prisma.treatmentPlan.findMany({
      where: { patientId },
      include: {
        phases: { include: { treatment: { include: { zone: true } } }, orderBy: { order: 'asc' } },
        questionnaireResponses: { select: { id: true }, take: 1 },
      },
      orderBy: { startDate: 'desc' },
    });
    return Promise.all(
      plans.map(async (plan) => {
        const [done, total] = await Promise.all([
          this.prisma.scheduledSession.count({
            where: { planPhase: { planId: plan.id }, status: 'DONE' },
          }),
          this.prisma.scheduledSession.count({
            where: { planPhase: { planId: plan.id }, status: { not: 'SKIPPED' } },
          }),
        ]);
        const zones = [
          ...new Set(plan.phases.map((phase) => resolveText(phase.treatment.zone.name, locale))),
        ];
        return {
          planId: plan.id,
          status: plan.status as PlanStatus,
          zones,
          treatments: plan.phases.map((phase) => resolveText(phase.treatment.name, locale)),
          startDate: plan.startDate.toISOString().slice(0, 10),
          endDate: plan.endDate.toISOString().slice(0, 10),
          sessionsDone: done,
          sessionsTotal: total,
          decision: (plan.decision as PlanDecision | null) ?? null,
          decidedAt: plan.decidedAt?.toISOString() ?? null,
          finalQuestionnaireAnswered: plan.questionnaireResponses.length > 0,
        };
      }),
    );
  }
}
