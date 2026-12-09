import { HttpClient, httpResource } from '@angular/common/http';
import { computed, inject, Injectable, type Signal, signal } from '@angular/core';
import type {
  Answers,
  CalendarFeedInfo,
  FeedbackInput,
  FeedbackResult,
  MeSummary,
  PendingQuestionnaire,
  PlanSessionDetail,
  PlanSessionView,
  PlanView,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import type { LocalSession } from '../offline/offline-resolvers';
import type { PendingUpload } from '../offline/offline-attachments';
import { type SubmitOutcome, SyncQueue } from '../offline/sync-queue';

/** Inici amb els canvis pendents d'enviar aplicats (ADR-045). */
export type LocalSummary = Omit<MeSummary, 'today' | 'next'> & {
  today: LocalSession[];
  next: LocalSession | null;
};

/**
 * Plans, sessions, feedback, qüestionaris i calendari del pacient (Fase 3). Les sessions fetes, les
 * valoracions i el qüestionari final passen per la cua sense connexió (ADR-046, ADR-086); les lectures,
 * per l'interceptor que les desa.
 */
@Injectable({ providedIn: 'root' })
export class PlanApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly queue = inject(SyncQueue);
  private readonly version = signal(0);
  /**
   * Canvia cada cop que es registra una sessió, una valoració o un qüestionari, i quan la cua sense
   * connexió aconsegueix enviar alguna cosa.
   */
  readonly changes = computed(() => this.version() + this.queue.applied());

  private async changed<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } finally {
      this.version.update((v) => v + 1);
    }
  }

  /** Pantalla d'inici (RF-03). Només es demana quan `enabled` és cert (pacient amb sessió). */
  summary(enabled: Signal<boolean>) {
    return httpResource<LocalSummary>(() => (enabled() ? `${this.api}/me/summary` : undefined));
  }

  activePlans() {
    return httpResource<PlanView[]>(() => `${this.api}/plans/active`);
  }

  /** Sessions entre dues dates locals (AAAA-MM-DD), incloses. */
  sessions(range: Signal<{ from: string; to: string } | undefined>) {
    return httpResource<LocalSession[]>(() => {
      const r = range();
      return r ? `${this.api}/sessions?from=${r.from}&to=${r.to}` : undefined;
    });
  }

  session(id: Signal<string>) {
    return httpResource<LocalSession<PlanSessionDetail>>(
      () => `${this.api}/sessions/${encodeURIComponent(id())}`,
    );
  }

  start(id: string): Promise<PlanSessionView> {
    return firstValueFrom(this.http.post<PlanSessionView>(`${this.api}/sessions/${id}/start`, {}));
  }

  /** Sessió feta (amb xarxa o sense): s'aplica ara o queda a la cua per enviar-la (ADR-046). */
  complete(
    id: string,
    exercises: { id: string; done: boolean }[],
    startedAt?: Date,
  ): Promise<SubmitOutcome<PlanSessionView>> {
    return this.changed(
      this.queue.submit<PlanSessionView>({
        id: crypto.randomUUID(),
        type: 'SESSION_COMPLETE',
        sessionId: id,
        occurredAt: new Date().toISOString(),
        complete: { exercises, ...(startedAt && { startedAt: startedAt.toISOString() }) },
      }),
    );
  }

  /**
   * Valoració (amb xarxa o sense). L'id del feedback és del formulari: reenviar-la no la duplica. Les fotos
   * i els vídeos (desats al dispositiu, ADR-087) van en una operació a part que no fa esperar: la
   * valoració arriba primer, amb l'alerta si cal, i els fitxers s'hi afegeixen quan es pugen.
   */
  async feedback(
    sessionId: string,
    input: FeedbackInput,
    uploads: readonly PendingUpload[] = [],
  ): Promise<SubmitOutcome<FeedbackResult>> {
    const outcome = await this.changed(
      this.queue.submit<FeedbackResult>({
        id: crypto.randomUUID(),
        type: 'SESSION_FEEDBACK',
        sessionId,
        occurredAt: new Date().toISOString(),
        feedback: input,
      }),
    );
    if (uploads.length > 0) {
      await this.queue.enqueue({
        id: crypto.randomUUID(),
        type: 'FEEDBACK_ATTACHMENTS',
        sessionId,
        occurredAt: new Date().toISOString(),
        attach: { feedbackId: input.id, attachmentIds: [] },
        uploads: [...uploads],
      });
    }
    return outcome;
  }

  pendingQuestionnaires() {
    return httpResource<PendingQuestionnaire[]>(() => `${this.api}/questionnaires/pending`);
  }

  /**
   * Respostes del qüestionari final (amb xarxa o sense, ADR-086): s'envien ara o queden a la cua. L'id
   * és del client: si la resposta es perd i es torna a enviar, no se'n desa una segona.
   */
  respond(
    questionnaireId: string,
    planId: string,
    answers: Answers,
  ): Promise<SubmitOutcome<{ id: string }>> {
    return this.changed(
      this.queue.submit<{ id: string }>({
        id: crypto.randomUUID(),
        type: 'QUESTIONNAIRE_RESPONSE',
        occurredAt: new Date().toISOString(),
        response: { questionnaireId, planId, answers },
      }),
    );
  }

  /** El fitxer .ics amb les sessions de l’usuari (passa per l'interceptor d'autenticació). */
  exportIcs(): Promise<Blob> {
    return firstValueFrom(
      this.http.get(`${this.api}/calendar/export.ics`, { responseType: 'blob' }),
    );
  }

  feedInfo() {
    return httpResource<CalendarFeedInfo>(() => `${this.api}/me/calendar-feed`);
  }

  createFeed(): Promise<CalendarFeedInfo> {
    return firstValueFrom(this.http.post<CalendarFeedInfo>(`${this.api}/me/calendar-feed`, {}));
  }

  revokeFeed(): Promise<CalendarFeedInfo> {
    return firstValueFrom(this.http.delete<CalendarFeedInfo>(`${this.api}/me/calendar-feed`));
  }
}
