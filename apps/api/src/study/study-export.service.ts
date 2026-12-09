import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AssessmentData,
  calculateAge,
  compareAssessments,
  type ComparisonRow,
} from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { pickComparison } from '../assessments/assessments.service';
import type { AuthPrincipal } from '../auth/auth.types';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { Clock } from '../jobs/clock';
import { fromDateColumn, localDateOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { ageBand, Pseudonymizer } from './pseudonym';

/**
 * Columnes de l'exportació (ADR-065). Cap identificador directe: ni nom, ni email, ni data de naixement,
 * ni ids interns, ni text lliure, ni dates exactes (els dies són relatius al dia 0 de cada participant:
 * la inscripció a l'estudi o, si no hi és, el primer pla o l'alta).
 */
export const STUDY_EXPORT_COLUMNS = [
  'pseudonym',
  'group',
  'age_band',
  'zones',
  'plans',
  'sessions_scheduled',
  'sessions_done',
  'sessions_missed',
  'adherence',
  'first_session_day',
  'last_session_day',
  'ratings',
  'rating_mean',
  'doubts',
  'initial_day',
  'initial_pain',
  'initial_daily_life',
  'initial_specific_score',
  'latest_kind',
  'latest_day',
  'latest_pain',
  'latest_daily_life',
  'latest_specific_score',
  'rom_mean_delta',
  'strength_mean_delta',
  'satisfaction',
  'perceived_improvement',
  'questionnaires',
  'questionnaire_score_mean',
  'messages_patient',
  'messages_staff',
  'teleconsultations',
  'teleconsultations_done',
  'alerts',
  'escalations',
] as const;

export type StudyExportColumn = (typeof STUDY_EXPORT_COLUMNS)[number];
export type StudyExportRow = Record<StudyExportColumn, string | number | null>;

const DAY_MS = 86_400_000;
const round = (value: number | null, decimals = 2) =>
  value === null ? null : Math.round(value * 10 ** decimals) / 10 ** decimals;
const mean = (values: readonly number[]) =>
  values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;

function meanDelta(rows: readonly ComparisonRow[], metric: ComparisonRow['metric']): number | null {
  return round(
    mean(rows.filter((r) => r.metric === metric && r.delta !== null).map((r) => r.delta!)),
  );
}

@Injectable()
export class StudyExportService {
  private readonly pseudonyms: Pseudonymizer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    config: ConfigService<Env, true>,
  ) {
    this.pseudonyms = new Pseudonymizer(config.get('DATA_ENCRYPTION_KEY', { infer: true }));
  }

  /** Una fila per pacient (no suprimit), ordenades pel seudònim. */
  async rows(): Promise<StudyExportRow[]> {
    const now = this.clock.now();
    const patients = await this.prisma.user.findMany({
      where: { role: 'PATIENT', status: { not: 'DELETED' } },
      select: {
        id: true,
        createdAt: true,
        patientProfile: { select: { birthDate: true } },
        studyEnrollment: { select: { group: true, enrolledAt: true } },
        plansAsPatient: {
          select: {
            startDate: true,
            phases: { select: { treatment: { select: { zone: { select: { slug: true } } } } } },
          },
          orderBy: { startDate: 'asc' },
        },
        sessions: {
          where: { status: { not: 'SKIPPED' } },
          select: {
            scheduledAt: true,
            status: true,
            feedback: { select: { rating: true, hasDoubt: true } },
          },
        },
        assessments: {
          select: { kind: true, assessedOn: true, data: true },
          orderBy: [{ assessedOn: 'asc' }, { createdAt: 'asc' }],
        },
        questionnaireResponses: { select: { answers: true } },
        conversation: { select: { messages: { select: { fromStaff: true, kind: true } } } },
        teleconsultationsAsPatient: { select: { status: true } },
        alertsAsPatient: { select: { resolutionAction: true } },
      },
    });

    const rows = patients.map((patient): StudyExportRow => {
      const firstPlan = patient.plansAsPatient[0];
      const dayZero = patient.studyEnrollment
        ? localDateOf(patient.studyEnrollment.enrolledAt)
        : firstPlan
          ? fromDateColumn(firstPlan.startDate)
          : localDateOf(patient.createdAt);
      const dayOf = (date: string) => Math.round((Date.parse(date) - Date.parse(dayZero)) / DAY_MS);

      const sessions = patient.sessions;
      const done = sessions.filter((s) => s.status === 'DONE');
      const missed = sessions.filter((s) => s.status === 'MISSED').length;
      const sessionDays = sessions
        .filter((s) => s.scheduledAt <= now)
        .map((s) => dayOf(localDateOf(s.scheduledAt)));
      const feedback = done.flatMap((s) => (s.feedback ? [s.feedback] : []));

      const { initial, latest } = pickComparison(patient.assessments);
      const initialData = (initial?.data as unknown as AssessmentData) ?? null;
      const latestData = (latest?.data as unknown as AssessmentData) ?? null;
      const comparison = compareAssessments(initialData, latestData);

      const scores = patient.questionnaireResponses.flatMap((response) =>
        Object.values((response.answers ?? {}) as Record<string, unknown>).filter(
          (value): value is number => typeof value === 'number',
        ),
      );
      const messages = patient.conversation?.messages ?? [];

      return {
        pseudonym: this.pseudonyms.pseudonym(patient.id),
        group: patient.studyEnrollment?.group ?? null,
        age_band: patient.patientProfile
          ? ageBand(calculateAge(patient.patientProfile.birthDate, now))
          : null,
        zones: [
          ...new Set(
            patient.plansAsPatient.flatMap((plan) => plan.phases.map((p) => p.treatment.zone.slug)),
          ),
        ]
          .sort()
          .join('|'),
        plans: patient.plansAsPatient.length,
        sessions_scheduled: sessions.filter((s) => s.scheduledAt <= now).length,
        sessions_done: done.length,
        sessions_missed: missed,
        adherence:
          done.length + missed === 0 ? null : round(done.length / (done.length + missed), 4),
        first_session_day: sessionDays.length ? Math.min(...sessionDays) : null,
        last_session_day: sessionDays.length ? Math.max(...sessionDays) : null,
        ratings: feedback.length,
        rating_mean: round(mean(feedback.map((f) => f.rating)), 1),
        doubts: feedback.filter((f) => f.hasDoubt).length,
        initial_day: initial ? dayOf(fromDateColumn(initial.assessedOn)) : null,
        initial_pain: initialData?.pain ?? null,
        initial_daily_life: initialData?.dailyLifeImpact ?? null,
        initial_specific_score: initialData?.specificScale?.score ?? null,
        latest_kind: latest?.kind ?? null,
        latest_day: latest ? dayOf(fromDateColumn(latest.assessedOn)) : null,
        latest_pain: latestData?.pain ?? null,
        latest_daily_life: latestData?.dailyLifeImpact ?? null,
        latest_specific_score: latestData?.specificScale?.score ?? null,
        rom_mean_delta: meanDelta(comparison, 'rangeOfMotion'),
        strength_mean_delta: meanDelta(comparison, 'muscleStrength'),
        satisfaction: latestData?.satisfaction ?? null,
        perceived_improvement: latestData?.perceivedImprovement ?? null,
        questionnaires: patient.questionnaireResponses.length,
        questionnaire_score_mean: round(mean(scores), 1),
        messages_patient: messages.filter((m) => !m.fromStaff && m.kind !== 'SYSTEM').length,
        messages_staff: messages.filter((m) => m.fromStaff && m.kind !== 'AUTO_REPLY').length,
        teleconsultations: patient.teleconsultationsAsPatient.length,
        teleconsultations_done: patient.teleconsultationsAsPatient.filter(
          (t) => t.status === 'COMPLETED',
        ).length,
        alerts: patient.alertsAsPatient.length,
        escalations: patient.alertsAsPatient.filter(
          (a) => a.resolutionAction === 'IN_PERSON_REFERRAL',
        ).length,
      };
    });
    return rows.sort((a, b) => String(a.pseudonym).localeCompare(String(b.pseudonym)));
  }

  async export(
    actor: AuthPrincipal,
    format: 'csv' | 'json',
    ctx: RequestContext,
  ): Promise<{ body: string; contentType: string; filename: string }> {
    const rows = await this.rows();
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'study.export',
      entity: 'StudyExport',
      ip: ctx.ip,
      metadata: { format, rows: rows.length },
    });
    const stamp = localDateOf(this.clock.now());
    if (format === 'json') {
      return {
        body: JSON.stringify({ generatedOn: stamp, columns: STUDY_EXPORT_COLUMNS, rows }, null, 2),
        contentType: 'application/json; charset=utf-8',
        filename: `fisiorecuperacion-estudi-${stamp}.json`,
      };
    }
    return {
      body: toCsv(rows),
      contentType: 'text/csv; charset=utf-8',
      filename: `fisiorecuperacion-estudi-${stamp}.csv`,
    };
  }
}

/** CSV (RFC 4180) amb la capçalera de les columnes. */
export function toCsv(rows: readonly StudyExportRow[]): string {
  const cell = (value: string | number | null) => {
    if (value === null) return '';
    const text = String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [
    STUDY_EXPORT_COLUMNS.join(','),
    ...rows.map((row) => STUDY_EXPORT_COLUMNS.map((column) => cell(row[column])).join(',')),
  ]
    .map((line) => `${line}\r\n`)
    .join('');
}
