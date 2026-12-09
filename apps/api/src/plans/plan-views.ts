import type { Locale, PlanPhaseView, PlanSessionView, PlanView } from '@e-rehab/shared';
import { resolveText } from '../common/locale';
import type {
  PlanPhase,
  ScheduledSession,
  SessionFeedback,
  Treatment,
  TreatmentPlan,
  User,
} from '../generated/prisma/client';
import { addLocalDays, fromDateColumn, localDateOf, localTimeOf } from './local-time';
import { computeProgress } from './progress';

export type PhaseWithTreatment = PlanPhase & { treatment: Treatment };
export type SessionWithPhase = ScheduledSession & {
  planPhase: PhaseWithTreatment;
  feedback: SessionFeedback | null;
};
export type PlanWithRelations = TreatmentPlan & {
  patient: Pick<User, 'id' | 'fullName'>;
  physio: Pick<User, 'id' | 'fullName'>;
  phases: PhaseWithTreatment[];
};

export const sessionInclude = {
  planPhase: { include: { treatment: true } },
  feedback: true,
} as const;

export const planInclude = {
  patient: { select: { id: true, fullName: true } },
  physio: { select: { id: true, fullName: true } },
  phases: { include: { treatment: true }, orderBy: { order: 'asc' as const } },
} as const;

export function sessionView(session: SessionWithPhase, locale: Locale = 'ca'): PlanSessionView {
  const { treatment } = session.planPhase;
  return {
    id: session.id,
    planId: session.planPhase.planId,
    scheduledAt: session.scheduledAt.toISOString(),
    localDate: localDateOf(session.scheduledAt),
    localTime: localTimeOf(session.scheduledAt),
    status: session.status,
    treatment: {
      id: treatment.id,
      name: resolveText(treatment.name, locale),
      phase: treatment.phase,
    },
    phaseOrder: session.planPhase.order,
    feedback: session.feedback
      ? { rating: session.feedback.rating, hasDoubt: session.feedback.hasDoubt }
      : null,
  };
}

/**
 * Fase actual: la primera no acabada que encara no ha passat; si totes han passat, la darrera.
 */
export function currentPhaseIndex(phases: readonly PlanPhase[], now: Date): number {
  const today = localDateOf(now);
  const index = phases.findIndex(
    (phase) =>
      !phase.completedAt &&
      addLocalDays(fromDateColumn(phase.startDate), phase.durationDays - 1) >= today,
  );
  return index === -1 ? phases.length - 1 : index;
}

function phaseView(phase: PhaseWithTreatment, current: boolean, locale: Locale): PlanPhaseView {
  return {
    id: phase.id,
    order: phase.order,
    treatment: {
      id: phase.treatment.id,
      name: resolveText(phase.treatment.name, locale),
      pathology: resolveText(phase.treatment.pathology, locale),
      phase: phase.treatment.phase,
    },
    startDate: fromDateColumn(phase.startDate),
    durationDays: phase.durationDays,
    weekdays: phase.weekdays,
    suggestedTime: phase.suggestedTime,
    maxSessions: phase.maxSessions,
    advanceAfterSessions: phase.advanceAfterSessions,
    completedAt: phase.completedAt?.toISOString() ?? null,
    current,
  };
}

export function planView(
  plan: PlanWithRelations,
  sessions: readonly Pick<ScheduledSession, 'scheduledAt' | 'status'>[],
  answered: boolean,
  now: Date,
  locale: Locale = 'ca',
): PlanView {
  const active = plan.status === 'ACTIVE' || plan.status === 'PAUSED';
  const current = active ? currentPhaseIndex(plan.phases, now) : -1;
  const phases = plan.phases.map((phase, i) => phaseView(phase, i === current, locale));
  return {
    id: plan.id,
    status: plan.status,
    goal: plan.goal,
    startDate: fromDateColumn(plan.startDate),
    endDate: fromDateColumn(plan.endDate),
    patient: plan.patient,
    physio: plan.physio,
    phases,
    currentPhase: phases[current] ?? null,
    progress: computeProgress(sessions, now),
    finalQuestionnaire: { requested: plan.finalQuestionnaireRequestedAt !== null, answered },
    decision:
      plan.decision && plan.decidedAt
        ? {
            decision: plan.decision,
            note: plan.decisionNote,
            decidedAt: plan.decidedAt.toISOString(),
          }
        : null,
  };
}
