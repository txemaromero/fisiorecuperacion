import {
  isSessionOperation,
  type Locale,
  type MeSummary,
  type OfflineBundle,
  type PendingQuestionnaire,
  type PlanSessionDetail,
  type PlanSessionView,
  type SyncOperationInput,
} from '@e-rehab/shared';
import { activeLocale } from '../i18n/i18n.service';
import { sessionStatusLabelFor, todayLocal } from '../ui/calendar/calendar-dates';

/** Sessió amb els canvis pendents d'enviar ja aplicats (ADR-045). */
export type LocalSession<T extends PlanSessionView = PlanSessionView> = T & {
  /** Hi ha canvis fets al dispositiu que encara no ha rebut el servidor. */
  pendingSync?: boolean;
};

/** «pendent d'enviar» en cada idioma. */
const PENDING_SYNC: Record<Locale, string> = {
  ca: "pendent d'enviar",
  es: 'pendiente de enviar',
  en: 'waiting to be sent',
};

/**
 * «Feta», o «Feta · pendent d'enviar» si el servidor encara no ho sap (per defecte, en l'idioma de la
 * app).
 */
export function sessionStatusLabel(session: LocalSession, locale: Locale = activeLocale()): string {
  const label = sessionStatusLabelFor(session.status, locale);
  return session.pendingSync ? `${label} · ${PENDING_SYNC[locale]}` : label;
}

/** Rutes GET de l'API que es poden respondre sense connexió. */
export type OfflineRoute =
  | { kind: 'bundle' }
  | { kind: 'summary' }
  | { kind: 'activePlans' }
  | { kind: 'sessions'; from: string; to: string }
  | { kind: 'session'; id: string }
  /** Qüestionaris finals pendents: del paquet, que porta les preguntes (ADR-086). */
  | { kind: 'pendingQuestionnaires' }
  /** Només l'última resposta desada. */
  | { kind: 'cached' };

const CACHED = [
  /^\/me$/,
  /^\/me\/preferences$/,
  /^\/me\/history$/,
  /^\/me\/calendar-feed$/,
  /^\/plans\/[0-9a-f-]{36}$/,
  /^\/teleconsultations$/,
  /^\/chat\/info$/,
  /^\/conversations\/mine$/,
  /^\/conversations\/[0-9a-f-]{36}\/messages(\?.*)?$/,
];

/** `path` és la ruta relativa a l'API, amb la consulta (p. ex., `/sessions?from=…&to=…`). */
export function offlineRoute(path: string): OfflineRoute | null {
  if (path === '/me/offline') return { kind: 'bundle' };
  if (path === '/me/summary') return { kind: 'summary' };
  if (path === '/plans/active') return { kind: 'activePlans' };
  if (path === '/questionnaires/pending') return { kind: 'pendingQuestionnaires' };
  const range = /^\/sessions\?from=(\d{4}-\d{2}-\d{2})&to=(\d{4}-\d{2}-\d{2})$/.exec(path);
  if (range) return { kind: 'sessions', from: range[1]!, to: range[2]! };
  const session = /^\/sessions\/([0-9a-f-]{36})$/.exec(path);
  if (session) return { kind: 'session', id: session[1]! };
  return CACHED.some((re) => re.test(path)) ? { kind: 'cached' } : null;
}

// ---------------------------------------------------------------------------
// Respostes a partir del paquet sense connexió
// ---------------------------------------------------------------------------

export function summaryFromBundle(bundle: OfflineBundle, today: string): MeSummary {
  const next = bundle.sessions
    .filter((s) => s.status === 'PENDING' && s.localDate > today)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  return {
    today: bundle.sessions.filter((s) => s.localDate === today && s.status !== 'SKIPPED'),
    next: next ?? null,
    plans: bundle.plans,
    pendingQuestionnaires: bundle.pendingQuestionnaires,
  };
}

export function sessionsFromBundle(
  bundle: OfflineBundle,
  from: string,
  to: string,
): PlanSessionView[] {
  return bundle.sessions.filter((s) => s.localDate >= from && s.localDate <= to);
}

export function sessionFromBundle(
  bundle: OfflineBundle,
  id: string,
): PlanSessionDetail | undefined {
  const session = bundle.sessions.find((s) => s.id === id);
  const phase =
    session &&
    bundle.phases.find((p) => p.planId === session.planId && p.phaseOrder === session.phaseOrder);
  if (!session || !phase) return undefined;
  return {
    ...session,
    treatment: { ...session.treatment, pathology: phase.pathology },
    exercises: phase.exercises.map((exercise) => ({ ...exercise, done: false })),
  };
}

const newer = (a: string | undefined, b: string | undefined) => (a ?? '') > (b ?? '');

/**
 * Resposta sense connexió: la desada o la que es construeix amb el paquet, la que sigui més recent. La
 * pantalla d'inici es construeix sempre amb el paquet si n'hi ha, perquè «avui» canvia cada dia.
 */
export function offlineResponse(
  route: OfflineRoute,
  stored: { body: unknown; storedAt: string } | undefined,
  bundle: OfflineBundle | undefined,
  today: string,
): unknown {
  const prefer = (fromBundle: unknown) =>
    fromBundle === undefined || (stored && newer(stored.storedAt, bundle?.generatedAt))
      ? stored?.body
      : fromBundle;
  switch (route.kind) {
    case 'bundle':
      return undefined;
    case 'summary': {
      if (!bundle) return stored?.body;
      const storedToday = stored && todayLocal(new Date(stored.storedAt)) === today;
      return storedToday
        ? prefer(summaryFromBundle(bundle, today))
        : summaryFromBundle(bundle, today);
    }
    case 'activePlans':
      return prefer(bundle?.plans);
    case 'sessions':
      return prefer(bundle && sessionsFromBundle(bundle, route.from, route.to));
    case 'session':
      return prefer(bundle && sessionFromBundle(bundle, route.id));
    case 'pendingQuestionnaires':
      return prefer(bundle?.pendingQuestionnaires);
    case 'cached':
      return stored?.body;
  }
}

// ---------------------------------------------------------------------------
// Canvis pendents d'enviar
// ---------------------------------------------------------------------------

/** Aplica a una sessió les operacions de la cua que encara no ha rebut el servidor. */
export function withPending<T extends PlanSessionView>(
  session: T,
  pending: readonly SyncOperationInput[],
): LocalSession<T> {
  let result: LocalSession<T> = session;
  for (const op of pending) {
    if (!isSessionOperation(op) || op.sessionId !== session.id) continue;
    if (op.type === 'SESSION_COMPLETE' && result.status !== 'DONE') {
      result = { ...result, status: 'DONE', pendingSync: true };
      if ('exercises' in result) {
        const marks = new Map(op.complete.exercises.map((e) => [e.id, e.done]));
        const detail = result as unknown as PlanSessionDetail;
        result = {
          ...result,
          exercises: detail.exercises.map((e) => ({ ...e, done: marks.get(e.id) ?? e.done })),
        };
      }
    }
    if (op.type === 'SESSION_FEEDBACK' && !result.feedback) {
      result = {
        ...result,
        feedback: { rating: op.feedback.rating, hasDoubt: op.feedback.hasDoubt },
        pendingSync: true,
      };
    }
  }
  return result;
}

/** Treu els qüestionaris dels plans que ja tenen la resposta a la cua (ADR-086). */
export function withoutAnswered(
  questionnaires: readonly PendingQuestionnaire[],
  pending: readonly SyncOperationInput[],
): PendingQuestionnaire[] {
  const answered = new Set(
    pending.flatMap((op) => (op.type === 'QUESTIONNAIRE_RESPONSE' ? [op.response.planId] : [])),
  );
  return questionnaires.filter((q) => !answered.has(q.planId));
}

/** Aplica els canvis pendents al cos d'una resposta de les rutes del pla. */
export function overlayPending(
  route: OfflineRoute,
  body: unknown,
  pending: readonly SyncOperationInput[],
): unknown {
  if (pending.length === 0 || body === null || body === undefined) return body;
  switch (route.kind) {
    case 'summary': {
      const summary = body as MeSummary;
      return {
        ...summary,
        today: summary.today.map((s) => withPending(s, pending)),
        next: summary.next ? withPending(summary.next, pending) : null,
        pendingQuestionnaires: withoutAnswered(summary.pendingQuestionnaires, pending),
      };
    }
    case 'pendingQuestionnaires':
      return withoutAnswered(body as PendingQuestionnaire[], pending);
    case 'sessions':
      return (body as PlanSessionView[]).map((s) => withPending(s, pending));
    case 'session':
      return withPending(body as PlanSessionDetail, pending);
    default:
      return body;
  }
}
