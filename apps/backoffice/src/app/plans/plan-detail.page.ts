import { Component, computed, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type AttachmentView,
  type BoQuestionnaireResponseView,
  type PlanDecision,
  type PlanPhaseView,
  type PlanStatus,
  PlanDecision as Decisions,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { BoChatStore } from '../chat/bo-chat.store';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoPlansApi } from './bo-plans.api';
import {
  adherenceLabel,
  answerLabel,
  decisionLabel,
  planStatusLabel,
  scheduleLabel,
  shortDate,
} from './plan-labels';
import { RatingsChartComponent } from './ratings-chart.component';

/**
 * Pla d'un pacient (RF-BO-2, RF-15): fases, progrés, valoracions, feedback (amb els adjunts),
 * qüestionari final i decisió. Cada lectura queda auditada a l'API.
 */
@Component({
  selector: 'er-plan-detail',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    RatingsChartComponent,
    TranslatePipe,
  ],
  template: `
    @if (plan.isLoading() && !plan.value()) {
      <mat-spinner diameter="32" [attr.aria-label]="'plans.detail.loading' | translate" />
    } @else if (plan.error()) {
      <p class="er-error" role="alert">{{ errorText() }}</p>
    } @else if (plan.value(); as p) {
      <a mat-button [routerLink]="['/pacients', p.patient.id]">{{
        'plans.detail.back' | translate: { name: p.patient.fullName }
      }}</a>
      <h1>
        {{ 'plans.detail.title' | translate: { name: p.patient.fullName } }}
        <span class="status">{{ statusLabel(p.status) }}</span>
      </h1>
      <p>
        {{
          'plans.period'
            | translate
              : { start: date(p.startDate), end: date(p.endDate), physio: p.physio.fullName }
        }}
        @if (p.goal) {
          <br />{{ 'plans.detail.goal' | translate: { goal: p.goal } }}
        }
      </p>
      @if (p.status === 'ACTIVE' || p.status === 'PAUSED') {
        <p>
          <a mat-stroked-button [routerLink]="['/plans', p.id, 'editar']">{{
            'plans.detail.edit' | translate
          }}</a>
        </p>
      }

      <div class="grid">
        <mat-card appearance="outlined">
          <mat-card-content>
            <h2>{{ 'plans.detail.progress' | translate }}</h2>
            <dl class="stats">
              <dt>{{ 'plans.detail.stats.done' | translate }}</dt>
              <dd>
                {{
                  'plans.detail.stats.doneOf'
                    | translate: { done: p.progress.done, total: p.progress.total }
                }}
              </dd>
              <dt>{{ 'plans.detail.stats.missed' | translate }}</dt>
              <dd>{{ p.progress.missed }}</dd>
              <dt>{{ 'plans.detail.stats.adherence' | translate }}</dt>
              <dd>{{ adherence() }}</dd>
              <dt>{{ 'plans.detail.stats.streak' | translate }}</dt>
              <dd>{{ streak(p.progress.streak) }}</dd>
            </dl>
            @if (p.status === 'ACTIVE' || p.status === 'PAUSED') {
              <div class="actions">
                <button mat-stroked-button (click)="toggleStatus()" [disabled]="busy()">
                  {{
                    (p.status === 'ACTIVE' ? 'plans.detail.pause' : 'plans.detail.resume')
                      | translate
                  }}
                </button>
                @if (p.status === 'ACTIVE') {
                  <button mat-stroked-button (click)="advance()" [disabled]="busy()">
                    {{
                      (isLastPhase() ? 'plans.detail.finishLastPhase' : 'plans.detail.nextPhase')
                        | translate
                    }}
                  </button>
                }
              </div>
            }
          </mat-card-content>
        </mat-card>

        <mat-card appearance="outlined">
          <mat-card-content>
            <h2>{{ 'plans.detail.phases' | translate }}</h2>
            <ol class="phases">
              @for (phase of p.phases; track phase.id) {
                <li [class.current]="phase.current">
                  <strong>{{ phase.treatment.name }}</strong>
                  @if (phase.current) {
                    <span class="badge">{{ 'plans.detail.currentPhase' | translate }}</span>
                  }
                  <br />
                  {{ phaseLine(phase) }}
                </li>
              }
            </ol>
          </mat-card-content>
        </mat-card>
      </div>

      <mat-card appearance="outlined">
        <mat-card-content>
          <er-ratings-chart [feedback]="p.feedback" />
        </mat-card-content>
      </mat-card>

      <section aria-labelledby="feedback-title">
        <div class="title-row">
          <h2 id="feedback-title">{{ 'plans.detail.feedback.title' | translate }}</h2>
          @if (p.feedback.length) {
            <button mat-stroked-button type="button" (click)="replyByChat(p.patient.id)">
              {{ 'plans.detail.feedback.reply' | translate }}
            </button>
          }
        </div>
        @if (p.feedback.length) {
          <div class="er-table-scroll" role="region" tabindex="0" aria-labelledby="feedback-title">
            <table class="er-table">
              <thead>
                <tr>
                  <th scope="col">{{ 'plans.detail.feedback.columns.date' | translate }}</th>
                  <th scope="col">{{ 'plans.detail.feedback.columns.treatment' | translate }}</th>
                  <th scope="col">{{ 'plans.detail.feedback.columns.rating' | translate }}</th>
                  <th scope="col">{{ 'plans.detail.feedback.columns.doubt' | translate }}</th>
                  <th scope="col">{{ 'plans.detail.feedback.columns.comment' | translate }}</th>
                  <th scope="col">{{ 'plans.detail.feedback.columns.attachments' | translate }}</th>
                </tr>
              </thead>
              <tbody>
                @for (f of feedbackNewestFirst(); track f.sessionId) {
                  <tr [class.low]="f.rating <= 4">
                    <td>{{ date(f.localDate) }}</td>
                    <td>{{ f.treatmentName }}</td>
                    <td>{{ f.rating }}/10</td>
                    <td>{{ (f.hasDoubt ? 'common.yes' : 'common.no') | translate }}</td>
                    <td>{{ f.comment ?? '—' }}</td>
                    <td>
                      @for (a of f.attachments; track a.id; let i = $index) {
                        <a
                          class="attachment"
                          [href]="a.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          [attr.aria-label]="attachmentLabel(a, i, f.localDate)"
                        >
                          @if (a.kind === 'IMAGE') {
                            <img [src]="a.url" alt="" width="56" height="56" />
                          } @else {
                            <span aria-hidden="true">▶</span>
                          }
                        </a>
                      } @empty {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p>{{ 'plans.detail.feedback.empty' | translate }}</p>
        }
      </section>

      @if (p.finalQuestionnaire.requested || p.finalResponses.length) {
        <section aria-labelledby="final-title">
          <h2 id="final-title">{{ 'plans.detail.final.title' | translate }}</h2>
          @for (response of p.finalResponses; track response.id) {
            <mat-card appearance="outlined">
              <mat-card-content>
                <p class="muted">
                  {{
                    'plans.detail.final.answeredOn'
                      | translate: { date: date(response.submittedAt) }
                  }}
                </p>
                <dl class="answers">
                  @for (q of response.questions; track q.id) {
                    <dt>{{ q.label }}</dt>
                    <dd>{{ answer(response, q.id) }}</dd>
                  }
                </dl>
              </mat-card-content>
            </mat-card>
          } @empty {
            <p>{{ 'plans.detail.final.notAnswered' | translate }}</p>
          }
        </section>
      }

      <section aria-labelledby="decision-title">
        <h2 id="decision-title">{{ 'plans.detail.decision.title' | translate }}</h2>
        @if (p.decision; as d) {
          <p>
            <strong>{{ decisionLabel(d.decision) }}</strong> ({{ date(d.decidedAt) }})
            @if (d.note) {
              <br />{{ d.note }}
            }
          </p>
        }
        @if (p.status === 'ACTIVE' || p.status === 'PAUSED') {
          @if (!p.finalQuestionnaire.requested) {
            <p class="muted">{{ 'plans.detail.decision.hint' | translate }}</p>
          } @else {
            <mat-form-field appearance="outline" class="note">
              <mat-label>{{ 'plans.detail.decision.note' | translate }}</mat-label>
              <textarea matInput rows="3" [formControl]="note"></textarea>
            </mat-form-field>
            <div class="actions">
              @for (decision of decisions; track decision) {
                <button mat-flat-button (click)="decide(decision)" [disabled]="busy()">
                  {{ decisionLabel(decision) }}
                </button>
              }
            </div>
          }
        }
      </section>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      font: var(--mat-sys-title-medium);
      margin: 1.25rem 0 0.5rem;
    }
    mat-card h2 {
      margin-top: 0;
    }
    .status,
    .badge {
      margin-left: 0.5rem;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
      gap: 1rem;
      max-width: 60rem;
      margin-bottom: 1rem;
    }
    mat-card {
      max-width: 60rem;
      margin-bottom: 1rem;
    }
    .stats,
    .answers {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.35rem 1.25rem;
      margin: 0;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
    .phases {
      margin: 0;
      padding-left: 1.25rem;
      display: grid;
      gap: 0.5rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .er-table {
      border-collapse: collapse;
      max-width: 60rem;
      width: 100%;
    }
    .er-table th,
    .er-table td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    .title-row {
      display: flex;
      align-items: center;
      gap: 1rem;
      max-width: 60rem;
    }
    .title-row h2 {
      flex: 1;
    }
    .attachment {
      display: inline-grid;
      place-items: center;
      width: 56px;
      height: 56px;
      margin: 0 0.25rem 0.25rem 0;
      border-radius: 8px;
      overflow: hidden;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
      text-decoration: none;
      font-size: 1.5rem;
    }
    .attachment img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    tr.low td:nth-child(3) {
      font-weight: 700;
    }
    .note {
      width: 100%;
      max-width: 40rem;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PlanDetailPage {
  readonly id = input.required<string>();

  private readonly api = inject(BoPlansApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly chat = inject(BoChatStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  protected readonly plan = this.api.plan(this.id);
  protected readonly errorText = computed(() => errorMessage(this.plan.error()));
  protected readonly busy = signal(false);
  protected readonly decisions = Object.values(Decisions);
  protected readonly note = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(2000)],
  });

  protected readonly adherence = computed(() => {
    const p = this.plan.value();
    return p ? adherenceLabel(p) : '—';
  });
  protected readonly isLastPhase = computed(() => {
    const p = this.plan.value();
    return !!p && p.currentPhase?.id === p.phases.at(-1)?.id;
  });
  protected readonly feedbackNewestFirst = computed(() =>
    [...(this.plan.value()?.feedback ?? [])].reverse(),
  );

  protected date(value: string): string {
    return shortDate(value, this.i18n.lang());
  }

  protected statusLabel(status: PlanStatus): string {
    return planStatusLabel(status);
  }

  protected streak(days: number): string {
    return this.i18n.plural('plans.detail.stats.streakDays', days);
  }

  protected phaseLine(phase: PlanPhaseView): string {
    const line = this.i18n.t('plans.detail.phaseLine', {
      start: this.date(phase.startDate),
      duration: this.i18n.plural('plans.detail.durationDays', phase.durationDays),
      schedule: scheduleLabel(phase.weekdays, phase.suggestedTime),
    });
    return phase.advanceAfterSessions
      ? `${line} · ${this.i18n.plural('plans.detail.advanceRule', phase.advanceAfterSessions)}`
      : line;
  }

  protected answer(response: BoQuestionnaireResponseView, id: string): string {
    return answerLabel(response.answers[id]);
  }

  protected attachmentLabel(attachment: AttachmentView, index: number, localDate: string): string {
    const key = attachment.kind === 'IMAGE' ? 'image' : 'video';
    return this.i18n.t(`plans.detail.feedback.${key}`, {
      number: index + 1,
      date: this.date(localDate),
    });
  }

  /** Resposta asíncrona (tele-fisioterapia, ADR-044): obre la conversa del pacient. */
  async replyByChat(patientId: string): Promise<void> {
    try {
      const conversation = await this.chat.patientConversation(patientId);
      await this.router.navigate(['/xat', conversation.id]);
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('plans.detail.dismiss'), {
        duration: 6000,
      });
    }
  }

  protected decisionLabel(decision: PlanDecision): string {
    return decisionLabel(decision);
  }

  async toggleStatus(): Promise<void> {
    const p = this.plan.value();
    if (!p) return;
    await this.run(
      () => this.api.setStatus(p.id, p.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'),
      this.i18n.t(p.status === 'ACTIVE' ? 'plans.detail.done.paused' : 'plans.detail.done.resumed'),
    );
  }

  async advance(): Promise<void> {
    const p = this.plan.value();
    if (p)
      await this.run(() => this.api.advance(p.id), this.i18n.t('plans.detail.done.phaseFinished'));
  }

  async decide(decision: PlanDecision): Promise<void> {
    const p = this.plan.value();
    if (!p || this.note.invalid) return;
    await this.run(
      () => this.api.decide(p.id, decision, this.note.value.trim() || undefined),
      this.i18n.t('plans.detail.done.decided', { decision: decisionLabel(decision) }),
    );
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.plan.reload();
      this.snackBar.open(done, undefined, { duration: 3000 });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('plans.detail.dismiss'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(false);
    }
  }
}
