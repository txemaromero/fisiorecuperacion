/**
 * Plans de demostració (Fase 3). Les dates són relatives al dia del seed: cada execució esborra i torna
 * a crear els plans de demostració, perquè el calendari tingui sempre sessions fetes, perdudes,
 * d'avui i futures. Contingut de demostració — pendent de validació professional.
 */
import type { PrismaClient, SessionStatus } from '../src/generated/prisma/client';
import { finalQuestionnaireData, FINAL_QUESTIONNAIRE_V1 } from '../src/plans/final-questionnaire';
import { addLocalDays, localDateOf, toDateColumn } from '../src/plans/local-time';
import { chainPhaseStarts, generateSessionTimes, phaseEndDate } from '../src/plans/schedule';
import { seedId } from './seed-catalog';

interface PhaseSeed {
  treatmentKey: string;
  durationDays: number;
  weekdays: number[];
  suggestedTime: string;
  overrides?: Record<string, object>;
}

interface PlanSeed {
  key: string;
  patientId: string;
  physioId: string;
  goal: string;
  /** Dies respecte d'avui (negatiu = en el passat). */
  startOffset: number;
  phases: PhaseSeed[];
  /** Estat i valoració de les sessions passades, per dies respecte d'avui. */
  past: Record<
    number,
    { status: SessionStatus; rating?: number; doubt?: boolean; comment?: string }
  >;
  /** Quan s'ha arribat al final: es demana el qüestionari final. */
  finished?: boolean;
}

const LOW_RATING_COMMENT =
  'Me duele al doblar la rodilla, sobre todo en el deslizamiento del talón.';

export async function seedPlans(
  prisma: PrismaClient,
  users: {
    anna: string;
    pau: string;
    nil: string;
    clara: string;
    fisio1: string;
    fisio2: string;
    fisio4: string;
  },
  now = new Date(),
): Promise<{ plans: number; sessions: number }> {
  await prisma.questionnaire.upsert({
    where: { kind_version: { kind: 'FINAL', version: FINAL_QUESTIONNAIRE_V1.version } },
    update: {},
    create: finalQuestionnaireData(),
  });

  const today = localDateOf(now);
  const plans: PlanSeed[] = [
    {
      // Pròtesi de genoll: fase 1 cada dia (la sessió d'avui està pendent) i fase 2 dl/dc/dv.
      key: 'anna-knee',
      patientId: users.anna,
      physioId: users.fisio1,
      goal: 'Recuperar la flexión de la rodilla y caminar sin muletas.',
      startOffset: -10,
      phases: [
        {
          treatmentKey: 'knee-replacement-1',
          durationDays: 21,
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          suggestedTime: '18:00',
          overrides: { 'quad-set': { sets: 3, reps: 12, durationSec: 5, restSec: 30, perWeek: 7 } },
        },
        {
          treatmentKey: 'knee-replacement-2',
          durationDays: 28,
          weekdays: [1, 3, 5],
          suggestedTime: '18:00',
        },
      ],
      past: {
        [-10]: { status: 'DONE', rating: 6 },
        [-9]: { status: 'DONE', rating: 7 },
        [-8]: {
          status: 'DONE',
          rating: 7,
          doubt: true,
          comment: '¿Cuántas veces al día tengo que ponerme hielo?',
        },
        [-7]: { status: 'MISSED' },
        [-6]: { status: 'DONE', rating: 8 },
        [-5]: { status: 'DONE', rating: 7 },
        [-4]: { status: 'MISSED' },
        [-3]: { status: 'DONE', rating: 6 },
        [-2]: { status: 'DONE', rating: 3, comment: LOW_RATING_COMMENT },
        [-1]: { status: 'DONE', rating: 7 },
      },
    },
    {
      // Esquinç de turmell (menor, amb tutor): cada dia a les 17:30; la sessió d'avui està pendent.
      key: 'nil-ankle',
      patientId: users.nil,
      physioId: users.fisio2,
      goal: 'Volver a entrenar a fútbol.',
      startOffset: -3,
      phases: [
        {
          treatmentKey: 'ankle-sprain-1',
          durationDays: 14,
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          suggestedTime: '17:30',
        },
      ],
      past: {
        [-3]: { status: 'DONE', rating: 8 },
        [-2]: { status: 'DONE', rating: 7 },
        [-1]: { status: 'MISSED' },
      },
    },
    {
      // Espatlla (e2e sense connexió, Fase 6): cada dia a les 19:00; la sessió d'avui està pendent.
      key: 'clara-shoulder',
      patientId: users.clara,
      physioId: users.fisio4,
      goal: 'Levantar el brazo por encima de la cabeza sin dolor.',
      startOffset: -2,
      phases: [
        {
          treatmentKey: 'rotator-cuff',
          durationDays: 21,
          weekdays: [1, 2, 3, 4, 5, 6, 7],
          suggestedTime: '19:00',
        },
      ],
      past: {
        [-2]: { status: 'DONE', rating: 7 },
        [-1]: { status: 'DONE', rating: 8 },
      },
    },
    {
      // Lumbàlgia: el pla acaba ahir i espera el qüestionari final.
      key: 'pau-back',
      patientId: users.pau,
      physioId: users.fisio1,
      goal: 'Volver a correr sin dolor lumbar.',
      startOffset: -28,
      phases: [
        {
          treatmentKey: 'low-back-pain',
          durationDays: 28,
          weekdays: [2, 4, 6],
          suggestedTime: '09:30',
        },
      ],
      past: Object.fromEntries(
        Array.from({ length: 28 }, (_, i) => [
          i - 28,
          { status: 'DONE' as const, rating: 7 + (i % 3) },
        ]),
      ),
      finished: true,
    },
  ];

  // Idempotència: fora els plans de demostració anteriors (amb les seves sessions) i les alertes.
  const planIds = plans.map((p) => seedId(`plan:${p.key}`));
  await prisma.questionnaireResponse.deleteMany({ where: { planId: { in: planIds } } });
  await prisma.alert.deleteMany({
    where: {
      patientId: { in: plans.map((p) => p.patientId) },
      details: { path: ['seed'], equals: true },
    },
  });
  await prisma.treatmentPlan.deleteMany({ where: { id: { in: planIds } } });

  let sessions = 0;
  for (const plan of plans) {
    const planId = seedId(`plan:${plan.key}`);
    const startDate = addLocalDays(today, plan.startOffset);
    const starts = chainPhaseStarts(startDate, plan.phases);
    const last = plan.phases.at(-1)!;
    await prisma.treatmentPlan.create({
      data: {
        id: planId,
        patientId: plan.patientId,
        physioId: plan.physioId,
        goal: plan.goal,
        startDate: toDateColumn(startDate),
        endDate: toDateColumn(
          phaseEndDate({ startDate: starts.at(-1)!, durationDays: last.durationDays }),
        ),
        finalQuestionnaireRequestedAt: plan.finished ? now : null,
      },
    });

    for (const [order, phase] of plan.phases.entries()) {
      const treatmentId = seedId(`treatment:${phase.treatmentKey}`);
      const treatment = await prisma.treatment.findUniqueOrThrow({ where: { id: treatmentId } });
      const treatmentName = (treatment.name as { ca: string }).ca;
      const created = await prisma.planPhase.create({
        data: {
          planId,
          treatmentId,
          order,
          startDate: toDateColumn(starts[order]!),
          durationDays: phase.durationDays,
          weekdays: phase.weekdays,
          suggestedTime: phase.suggestedTime,
        },
      });
      for (const [exerciseKey, load] of Object.entries(phase.overrides ?? {})) {
        await prisma.planExerciseOverride.create({
          data: { planPhaseId: created.id, exerciseId: seedId(`exercise:${exerciseKey}`), load },
        });
      }

      const times = generateSessionTimes({ ...phase, startDate: starts[order]! });
      for (const scheduledAt of times) {
        const offset = dayOffset(today, localDateOf(scheduledAt));
        const past = offset < 0 ? (plan.past[offset] ?? { status: 'MISSED' as const }) : null;
        const status: SessionStatus = past?.status ?? 'PENDING';
        const doneAt = new Date(scheduledAt.getTime() + 25 * 60_000);
        const session = await prisma.scheduledSession.create({
          data: {
            planPhaseId: created.id,
            patientId: plan.patientId,
            scheduledAt,
            status,
            ...(status === 'DONE' && { startedAt: scheduledAt, completedAt: doneAt }),
          },
        });
        sessions++;
        if (status !== 'DONE' || past?.rating === undefined) continue;

        const feedbackId = seedId(`feedback:${plan.key}:${offset}`);
        await prisma.sessionFeedback.create({
          data: {
            id: feedbackId,
            sessionId: session.id,
            rating: past.rating,
            hasDoubt: past.doubt ?? false,
            comment: past.comment ?? null,
            createdAt: doneAt,
          },
        });
        const type = past.rating <= 4 ? 'LOW_RATING' : past.doubt ? 'DOUBT' : null;
        if (!type) continue;
        await prisma.alert.create({
          data: {
            patientId: plan.patientId,
            physioId: plan.physioId,
            type,
            sourceId: feedbackId,
            createdAt: doneAt,
            details: {
              seed: true,
              sessionId: session.id,
              rating: past.rating,
              hasDoubt: past.doubt ?? false,
              comment: past.comment ?? null,
              treatment: treatmentName,
              localDate: localDateOf(scheduledAt),
            },
            // El dubte ja es va resoldre per xat; la valoració baixa queda oberta.
            ...(type === 'DOUBT' && {
              status: 'RESOLVED',
              resolvedAt: new Date(doneAt.getTime() + 3_600_000),
              resolvedById: plan.physioId,
              resolutionAction: 'CHAT',
              resolutionNote: 'Hielo 15 minutos después de cada sesión.',
            }),
          },
        });
      }
    }
  }
  return { plans: plans.length, sessions };
}

function dayOffset(today: string, day: string): number {
  return Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
}
