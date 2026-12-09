import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import { type BoInbox, TELECONSULTATION_STATUS_LABELS } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { MetricsSummaryComponent } from '../metrics/metrics-summary.component';
import { alertTypeLabel } from '../plans/plan-labels';
import { BoInboxApi } from './bo-inbox.api';
import { ageText, oldestFirst, pendingCount, slaLegend, slaText } from './inbox-format';

/**
 * Safata de treball dels fisioterapeutes i de l'administració (RF-BO-1, ADR-060): converses sense
 * resposta amb el semàfor del SLA, alertes obertes, tele-consultes per confirmar i decisions
 * pendents. L'administració hi veu, a més, el resum de les mètriques dels últims 30 dies.
 */
@Component({
  selector: 'er-inbox-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatProgressSpinnerModule,
    MetricsSummaryComponent,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'inbox.title' | translate }}</h1>
    <div class="intro">
      <div>
        @if (auth.user(); as user) {
          <p class="greeting">{{ 'inbox.greeting' | translate: { name: user.fullName } }}</p>
        }
        <p class="muted" role="status" data-testid="inbox-pending">{{ pendingText() }}</p>
      </div>
      <button mat-stroked-button type="button" [disabled]="loading()" (click)="load()">
        {{ 'inbox.refresh' | translate }}
      </button>
    </div>

    @if (isAdmin()) {
      <er-metrics-summary />
    }

    @if (loading() && !inbox()) {
      <mat-spinner diameter="32" [attr.aria-label]="'inbox.loading' | translate" />
    } @else if (error(); as message) {
      <div class="error">
        <p class="er-error" role="alert">{{ message }}</p>
        <button mat-button type="button" (click)="load()">
          {{ 'common.actions.retry' | translate }}
        </button>
      </div>
    }

    @if (inbox(); as data) {
      <div class="sections" [attr.aria-busy]="loading()">
        <section aria-labelledby="inbox-conversations-title">
          <h2 id="inbox-conversations-title">
            {{ 'inbox.conversations.title' | translate: { count: data.conversations.length } }}
          </h2>
          <p class="muted legend">{{ legend() }}</p>
          @if (conversations().length > 0) {
            <ul class="list">
              @for (c of conversations(); track c.id) {
                <li data-testid="inbox-conversation" [attr.data-sla]="c.level">
                  <a class="row" [routerLink]="['/xat', c.id]">
                    <span class="sla">
                      <span class="dot" [attr.data-level]="c.level" aria-hidden="true"></span>
                      {{ c.sla }}
                    </span>
                    &ngsp;
                    <span class="name">{{ c.name }}</span>
                    &ngsp;
                    <span class="meta">{{ c.meta }}</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <p class="empty">{{ 'inbox.conversations.empty' | translate }}</p>
          }
        </section>

        <section aria-labelledby="inbox-alerts-title">
          <h2 id="inbox-alerts-title">
            {{ 'inbox.alerts.title' | translate: { count: data.alerts.length } }}
          </h2>
          @if (alerts().length > 0) {
            <ul class="list">
              @for (a of alerts(); track a.id) {
                <li data-testid="inbox-alert" [attr.data-alert-type]="a.type">
                  <a class="row" routerLink="/alertes">
                    <span class="name">{{ a.name }}</span>
                    &ngsp;
                    <span class="meta">{{ a.meta }}</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <p class="empty">{{ 'inbox.alerts.empty' | translate }}</p>
          }
        </section>

        <section aria-labelledby="inbox-tele-title">
          <h2 id="inbox-tele-title">
            {{ 'inbox.tele.title' | translate: { count: data.teleconsultations.length } }}
          </h2>
          @if (teleconsultations().length > 0) {
            <ul class="list">
              @for (t of teleconsultations(); track t.id) {
                <li data-testid="inbox-tele">
                  <a class="row" routerLink="/tele-consultes">
                    <span class="name">{{ t.name }}</span>
                    &ngsp;
                    <span class="meta">{{ t.meta }}</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <p class="empty">{{ 'inbox.tele.empty' | translate }}</p>
          }
        </section>

        <section aria-labelledby="inbox-decisions-title">
          <h2 id="inbox-decisions-title">
            {{ 'inbox.decisions.title' | translate: { count: data.decisions.length } }}
          </h2>
          <p class="muted legend">{{ 'inbox.decisions.intro' | translate }}</p>
          @if (decisions().length > 0) {
            <ul class="list">
              @for (d of decisions(); track d.id) {
                <li data-testid="inbox-decision">
                  <a class="row" [routerLink]="['/plans', d.id]">
                    <span class="name">{{ d.name }}</span>
                    &ngsp;
                    <span class="meta">{{ d.meta }}</span>
                  </a>
                </li>
              }
            </ul>
          } @else {
            <p class="empty">{{ 'inbox.decisions.empty' | translate }}</p>
          }
        </section>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1.5rem;
      max-width: 72rem;
    }
    h1 {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-large);
    }
    p {
      margin: 0;
    }
    .intro {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem 1.5rem;
    }
    .greeting {
      font: var(--mat-sys-title-medium);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 1rem;
    }
    .sections {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr));
      gap: 1rem;
    }
    section {
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .legend {
      margin-bottom: 0.75rem;
      font: var(--mat-sys-body-small);
    }
    .empty {
      color: var(--mat-sys-on-surface-variant);
    }
    .list {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: grid;
      gap: 0.15rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      color: inherit;
      text-decoration: none;
    }
    .row:hover,
    .row:focus-visible {
      background: var(--mat-sys-surface-container);
    }
    .row:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .sla {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font: var(--mat-sys-label-large);
    }
    .dot {
      flex: none;
      width: 0.8rem;
      height: 0.8rem;
      border-radius: 50%;
      border: 2px solid var(--mat-sys-outline);
    }
    .dot[data-level='GREEN'] {
      background: #2e7d32;
    }
    .dot[data-level='AMBER'] {
      background: #f9a825;
    }
    .dot[data-level='RED'] {
      background: #c62828;
    }
    .name {
      font-weight: 600;
    }
    .meta {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
  `,
})
export class InboxPage implements OnInit {
  private readonly api = inject(BoInboxApi);
  private readonly i18n = inject(I18n);
  protected readonly auth = inject(AuthStore);

  readonly inbox = signal<BoInbox | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Hora de la darrera càrrega: d'aquí surt l'antiguitat de cada element. */
  private readonly loadedAt = signal(new Date());

  protected readonly isAdmin = computed(() => this.auth.hasRole('ADMIN'));

  protected readonly pendingText = computed(() => {
    const inbox = this.inbox();
    this.i18n.lang();
    if (!inbox) return '';
    const count = pendingCount(inbox);
    return count === 0
      ? this.i18n.t('inbox.nothingPending')
      : this.i18n.plural('inbox.pending', count);
  });

  protected readonly legend = computed(() => {
    const inbox = this.inbox();
    return inbox ? slaLegend(inbox.slaHours, this.i18n.lang()) : '';
  });

  /** Converses de la més antiga a la més nova, amb el semàfor en text. */
  readonly conversations = computed(() => {
    const inbox = this.inbox();
    const intl = this.i18n.intl();
    if (!inbox) return [];
    return oldestFirst(inbox.conversations).map((c) => ({
      id: c.conversationId,
      level: c.level,
      sla: slaText(c),
      name: c.patient.fullName,
      meta: this.i18n.t('inbox.conversations.since', {
        date: new Date(c.waitingSince).toLocaleString(intl, {
          timeZone: 'Europe/Madrid',
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }),
      }),
    }));
  });

  readonly alerts = computed(() => {
    const inbox = this.inbox();
    const now = this.loadedAt();
    this.i18n.lang();
    if (!inbox) return [];
    return inbox.alerts.map((a) => ({
      id: a.id,
      type: a.type,
      name: a.patient.fullName,
      meta: `${alertTypeLabel(a.type)} · ${ageText(a.createdAt, now)}`,
    }));
  });

  readonly teleconsultations = computed(() => {
    const inbox = this.inbox();
    const now = this.loadedAt();
    const locale = this.i18n.lang();
    if (!inbox) return [];
    return inbox.teleconsultations.map((t) => ({
      id: t.id,
      name: t.patient.fullName,
      meta: [
        TELECONSULTATION_STATUS_LABELS[locale][t.status],
        this.i18n.t('inbox.tele.requested', { age: ageText(t.createdAt, now) }),
      ].join(' · '),
    }));
  });

  readonly decisions = computed(() => {
    const inbox = this.inbox();
    const now = this.loadedAt();
    this.i18n.lang();
    if (!inbox) return [];
    return inbox.decisions.map((d) => ({
      id: d.planId,
      name: d.patient.fullName,
      meta: [
        d.treatmentName,
        this.i18n.t('inbox.decisions.submitted', { age: ageText(d.submittedAt, now) }),
      ]
        .filter(Boolean)
        .join(' · '),
    }));
  });

  ngOnInit(): Promise<void> {
    return this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const inbox = await this.api.get();
      this.loadedAt.set(new Date());
      this.inbox.set(inbox);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }
}
