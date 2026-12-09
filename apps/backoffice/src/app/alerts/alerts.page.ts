import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { type AlertView, ResolutionAction } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n, tr } from '../i18n/i18n.service';
import { BoPlansApi } from '../plans/bo-plans.api';
import { alertTypeLabel, resolutionActionLabel, shortDate } from '../plans/plan-labels';

/** `clau.one` amb 1 i `clau.other` amb la resta (sense injecció). */
function trPlural(key: string, count: number): string {
  return tr(`${key}.${count === 1 ? 'one' : 'other'}`, { count });
}

/** Resum de l'alerta en una línia (valoració, comentari, sessions perdudes), en l'idioma actiu. */
export function alertSummary(alert: AlertView): string {
  const d = alert.details ?? {};
  const parts: string[] = [];
  if (typeof d['treatment'] === 'string') parts.push(d['treatment']);
  if (typeof d['localDate'] === 'string') parts.push(shortDate(d['localDate']));
  if (typeof d['rating'] === 'number') {
    parts.push(tr('alerts.summary.rating', { rating: d['rating'] }));
  }
  if (d['hasDoubt'] === true) parts.push(tr('alerts.summary.doubt'));
  if (typeof d['attachments'] === 'number' && d['attachments'] > 0) {
    parts.push(trPlural('alerts.summary.attachments', d['attachments']));
  }
  if (typeof d['count'] === 'number') parts.push(trPlural('alerts.summary.missed', d['count']));
  if (typeof d['hours'] === 'number') {
    parts.push(trPlural('alerts.summary.unanswered', d['hours']));
  }
  return parts.join(' · ');
}

/**
 * Alertes dels meus pacients (ADR-032): valoració ≤ 4, dubtes i sessions perdudes. Es
 * resolen registrant l'acció feta i una nota. La safata completa arriba a la Fase 8.
 */
@Component({
  selector: 'er-alerts',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'alerts.title' | translate }}</h1>
    <mat-button-toggle-group
      [attr.aria-label]="'alerts.filter' | translate"
      [value]="status()"
      (change)="status.set($event.value)"
    >
      <mat-button-toggle value="OPEN">{{ 'alerts.open' | translate }}</mat-button-toggle>
      <mat-button-toggle value="RESOLVED">{{ 'alerts.resolved' | translate }}</mat-button-toggle>
    </mat-button-toggle-group>

    @if (alerts.isLoading() && !alerts.value()) {
      <mat-spinner diameter="32" [attr.aria-label]="'alerts.loading' | translate" />
    } @else if (alerts.error()) {
      <p class="er-error" role="alert">{{ errorText() }}</p>
    } @else {
      <ul class="list">
        @for (alert of alerts.value() ?? []; track alert.id) {
          <li>
            <mat-card appearance="outlined" [attr.data-alert-type]="alert.type">
              <mat-card-content>
                <h2>
                  {{ typeLabel(alert) }} ·
                  <a [routerLink]="['/pacients', alert.patient.id]">{{ alert.patient.fullName }}</a>
                </h2>
                <p class="meta">{{ when(alert) }}</p>
                @if (summary(alert); as text) {
                  <p>{{ text }}</p>
                }
                @if (conversationOf(alert); as conversationId) {
                  <p>
                    <a [routerLink]="['/xat', conversationId]">{{
                      'alerts.openChat' | translate
                    }}</a>
                  </p>
                }
                @if (comment(alert); as text) {
                  <blockquote>{{ 'alerts.quote' | translate: { text: text } }}</blockquote>
                }

                @if (alert.status === 'RESOLVED') {
                  <p class="resolution">
                    {{
                      'alerts.resolvedOn'
                        | translate: { date: resolvedAt(alert), action: actionLabel(alert) }
                    }}
                    @if (alert.resolutionNote) {
                      — {{ alert.resolutionNote }}
                    }
                  </p>
                } @else {
                  <form
                    class="resolve"
                    [formGroup]="formFor(alert.id)"
                    (ngSubmit)="resolve(alert)"
                    novalidate
                  >
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'alerts.action' | translate }}</mat-label>
                      <mat-select formControlName="action">
                        @for (action of actions; track action) {
                          <mat-option [value]="action">{{ actionText(action) }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>
                    <mat-form-field appearance="outline" class="grow">
                      <mat-label>{{ 'alerts.note' | translate }}</mat-label>
                      <input matInput formControlName="note" maxlength="2000" />
                    </mat-form-field>
                    <button mat-flat-button type="submit" [disabled]="busy() === alert.id">
                      {{ 'alerts.resolve' | translate }}
                    </button>
                  </form>
                }
              </mat-card-content>
            </mat-card>
          </li>
        } @empty {
          <li>
            {{ (status() === 'OPEN' ? 'alerts.emptyOpen' : 'alerts.emptyResolved') | translate }}
          </li>
        }
      </ul>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .list {
      display: grid;
      gap: 0.75rem;
      max-width: 48rem;
      margin: 1rem 0 0;
      padding: 0;
      list-style: none;
    }
    p {
      margin: 0.35rem 0;
    }
    .meta {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    blockquote {
      margin: 0.5rem 0;
      padding-left: 0.75rem;
      border-left: 3px solid var(--mat-sys-outline-variant);
    }
    .resolve {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 0.75rem;
      margin-top: 0.75rem;
    }
    .grow {
      flex: 1;
      min-width: 14rem;
    }
    .resolution {
      font-weight: 600;
    }
  `,
})
export class AlertsPage {
  private readonly api = inject(BoPlansApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  readonly status = signal<'OPEN' | 'RESOLVED'>('OPEN');
  protected readonly alerts = this.api.alerts(this.status);
  protected readonly errorText = computed(() => errorMessage(this.alerts.error()));
  protected readonly busy = signal<string | null>(null);
  protected readonly actions = Object.values(ResolutionAction);
  private readonly forms = new Map<
    string,
    FormGroup<{ action: FormControl<ResolutionAction | null>; note: FormControl<string> }>
  >();

  protected formFor(id: string) {
    let form = this.forms.get(id);
    if (!form) {
      form = new FormGroup({
        action: new FormControl<ResolutionAction | null>(null, Validators.required),
        note: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(2000)] }),
      });
      this.forms.set(id, form);
    }
    return form;
  }

  protected typeLabel(alert: AlertView): string {
    return alertTypeLabel(alert.type);
  }

  protected when(alert: AlertView): string {
    return new Date(alert.createdAt).toLocaleString(this.i18n.intl(), {
      timeZone: 'Europe/Madrid',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }

  protected resolvedAt(alert: AlertView): string {
    return alert.resolvedAt ? shortDate(alert.resolvedAt) : '';
  }

  protected summary(alert: AlertView): string {
    return alertSummary(alert);
  }

  protected conversationOf(alert: AlertView): string | null {
    const value = alert.details?.['conversationId'];
    return typeof value === 'string' ? value : null;
  }

  protected comment(alert: AlertView): string | null {
    const value = alert.details?.['comment'];
    return typeof value === 'string' && value ? value : null;
  }

  protected actionLabel(alert: AlertView): string {
    return alert.resolutionAction ? this.actionText(alert.resolutionAction) : '';
  }

  protected actionText(action: ResolutionAction): string {
    return resolutionActionLabel(action);
  }

  async resolve(alert: AlertView): Promise<void> {
    const form = this.formFor(alert.id);
    if (form.invalid) {
      form.markAllAsTouched();
      this.snackBar.open(this.i18n.t('alerts.chooseAction'), undefined, { duration: 3000 });
      return;
    }
    this.busy.set(alert.id);
    try {
      const { action, note } = form.getRawValue();
      await this.api.resolve(alert.id, action!, note.trim() || undefined);
      this.forms.delete(alert.id);
      this.alerts.reload();
      this.snackBar.open(this.i18n.t('alerts.resolvedDone'), undefined, { duration: 3000 });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('alerts.dismiss'), { duration: 6000 });
    } finally {
      this.busy.set(null);
    }
  }
}
