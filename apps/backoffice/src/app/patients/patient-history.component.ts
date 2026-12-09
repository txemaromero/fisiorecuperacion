import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { type InjuryHistoryItem, type Locale } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { decisionLabel, planStatusLabel, shortDate } from '../plans/plan-labels';

/** Una fila de l'historial, ja en text (exportada per als tests). */
export interface HistoryRow {
  planId: string;
  zones: string;
  treatments: string;
  period: string;
  sessions: string;
  status: string;
  decision: string;
}

/** Text de cada columna de l'historial de lesions en l'idioma actiu. */
export function historyRow(
  item: InjuryHistoryItem,
  t: (key: string, params?: Record<string, unknown>) => string,
  locale: Locale,
): HistoryRow {
  let decision = '—';
  if (item.decision) {
    const label = decisionLabel(item.decision);
    decision = item.decidedAt
      ? t('patients.history.decisionOn', {
          decision: label,
          date: shortDate(item.decidedAt, locale),
        })
      : label;
  } else if (item.finalQuestionnaireAnswered) {
    decision = t('patients.history.awaitingDecision');
  }
  return {
    planId: item.planId,
    zones: item.zones.join(', ') || '—',
    treatments: item.treatments.join(' → ') || '—',
    period: t('patients.history.period', {
      start: shortDate(item.startDate, locale),
      end: shortDate(item.endDate, locale),
    }),
    sessions: t('patients.history.sessions', {
      done: item.sessionsDone,
      total: item.sessionsTotal,
    }),
    status: planStatusLabel(item.status),
    decision,
  };
}

/** Historial de lesions a la fitxa (RF-BO-1): zones, tractaments, sessions i decisió de cada pla. */
@Component({
  selector: 'er-patient-history',
  imports: [MatProgressSpinnerModule, TranslatePipe],
  template: `
    <section aria-labelledby="history-title">
      <h2 id="history-title">{{ 'patients.history.title' | translate }}</h2>
      @if (history.isLoading() && !history.value()) {
        <mat-spinner diameter="32" [attr.aria-label]="'patients.history.loading' | translate" />
      } @else if (history.error()) {
        <p class="er-error" role="alert">{{ errorText() }}</p>
      } @else if (rows().length === 0) {
        <p>{{ 'patients.history.empty' | translate }}</p>
      } @else {
        <!-- Amb el text gran, la taula es desplaça dins del seu contenidor, no la pàgina. -->
        <div class="er-table-scroll" role="region" tabindex="0" aria-labelledby="history-title">
          <table class="er-table" aria-labelledby="history-title">
            <thead>
              <tr>
                <th scope="col">{{ 'patients.history.columns.zones' | translate }}</th>
                <th scope="col">{{ 'patients.history.columns.treatments' | translate }}</th>
                <th scope="col">{{ 'patients.history.columns.period' | translate }}</th>
                <th scope="col">{{ 'patients.history.columns.sessions' | translate }}</th>
                <th scope="col">{{ 'patients.history.columns.status' | translate }}</th>
                <th scope="col">{{ 'patients.history.columns.decision' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.planId) {
                <tr>
                  <td>{{ row.zones }}</td>
                  <td>{{ row.treatments }}</td>
                  <td class="nowrap">{{ row.period }}</td>
                  <td class="nowrap">{{ row.sessions }}</td>
                  <td>{{ row.status }}</td>
                  <td>{{ row.decision }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    h2 {
      font: var(--mat-sys-title-large);
    }
    .er-table {
      border-collapse: collapse;
      width: 100%;
      max-width: 60rem;
      margin-bottom: 1rem;
    }
    .er-table th,
    .er-table td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    .nowrap {
      white-space: nowrap;
    }
  `,
})
export class PatientHistoryComponent {
  readonly patientId = input.required<string>();

  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);

  protected readonly history = httpResource<InjuryHistoryItem[]>(
    () => `${this.api}/bo/patients/${encodeURIComponent(this.patientId())}/history`,
  );
  protected readonly errorText = computed(() => errorMessage(this.history.error()));
  protected readonly rows = computed(() => {
    const locale = this.i18n.lang();
    const t = (key: string, params?: Record<string, unknown>) => this.i18n.t(key, params);
    return (this.history.value() ?? []).map((item) => historyRow(item, t, locale));
  });
}
