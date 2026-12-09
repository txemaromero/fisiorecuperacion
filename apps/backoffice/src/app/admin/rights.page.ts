import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { type BoRightsRequestView, DATA_RIGHTS_TYPE_LABELS } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { shortDate, todayLocal } from '../plans/plan-labels';
import { daysBetween, roleLabel, rightsDeadline, rightsOrder } from './admin-helpers';
import { BoAdminApi } from './bo-admin.api';

type Filter = 'ALL' | 'OPEN' | 'RESOLVED';

/**
 * Sol·licituds de drets adreçades al DPD (ADR-056, ADR-062): oposició, limitació, rectificació i
 * altres. Les pendents van primer amb la data límit d'un mes (art. 12.3 RGPD); es resolen amb una
 * resposta que l'API envia per correu a la persona.
 */
@Component({
  selector: 'er-rights-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'admin.rights.title' | translate }}</h1>
    <p class="muted">{{ 'admin.rights.intro' | translate }}</p>
    <mat-button-toggle-group
      [attr.aria-label]="'admin.rights.filter' | translate"
      [value]="filter()"
      (change)="setFilter($event.value)"
    >
      <mat-button-toggle value="ALL">{{ 'admin.rights.all' | translate }}</mat-button-toggle>
      <mat-button-toggle value="OPEN">{{ 'admin.rights.open' | translate }}</mat-button-toggle>
      <mat-button-toggle value="RESOLVED">{{
        'admin.rights.resolved' | translate
      }}</mat-button-toggle>
    </mat-button-toggle-group>

    @if (loading() && requests().length === 0) {
      <mat-spinner diameter="32" [attr.aria-label]="'admin.rights.loading' | translate" />
    } @else if (loadError(); as text) {
      <p class="er-error" role="alert">{{ text }}</p>
    } @else if (requests().length === 0) {
      <p role="status">{{ emptyText() }}</p>
    } @else {
      <ul class="list" [attr.aria-label]="'admin.rights.listLabel' | translate">
        @for (r of requests(); track r.id) {
          <li>
            <mat-card
              appearance="outlined"
              [attr.data-request]="r.id"
              [attr.data-status]="r.status"
            >
              <mat-card-content>
                <h2>{{ typeText(r) }} · {{ r.user.fullName }}</h2>
                <p class="meta">
                  {{ r.user.email }} · {{ roleText(r) }} ·
                  {{ 'admin.rights.received' | translate: { date: date(r.createdAt) } }}
                </p>
                @if (r.message) {
                  <blockquote>{{ r.message }}</blockquote>
                } @else {
                  <p class="muted">{{ 'admin.rights.noMessage' | translate }}</p>
                }

                @if (r.status === 'OPEN') {
                  @let d = deadline(r);
                  <p class="deadline" [attr.data-overdue]="d.overdue">
                    <span class="badge">{{ d.badge }}</span> {{ d.text }}
                  </p>
                  <form [formGroup]="formFor(r.id)" (ngSubmit)="resolve(r)" novalidate>
                    <mat-form-field appearance="outline" class="wide">
                      <mat-label>{{ 'admin.rights.response' | translate }}</mat-label>
                      <textarea
                        matInput
                        formControlName="resolution"
                        rows="4"
                        maxlength="4000"
                      ></textarea>
                      <mat-hint>{{ 'admin.rights.responseHint' | translate }}</mat-hint>
                      @if (formFor(r.id).controls.resolution.invalid) {
                        <mat-error>{{ 'admin.rights.responseRequired' | translate }}</mat-error>
                      }
                    </mat-form-field>
                    <button mat-flat-button type="submit" [disabled]="busy() === r.id">
                      {{ 'admin.rights.resolve' | translate }}
                    </button>
                  </form>
                } @else {
                  <p class="resolution">
                    {{
                      'admin.rights.resolvedOn'
                        | translate
                          : {
                              date: date(r.resolvedAt ?? r.createdAt),
                              name: r.resolvedBy?.fullName ?? '—',
                            }
                    }}
                  </p>
                  @if (r.resolution) {
                    <blockquote>{{ r.resolution }}</blockquote>
                  }
                }
              </mat-card-content>
            </mat-card>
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
    .muted,
    .meta {
      color: var(--mat-sys-on-surface-variant);
    }
    .list {
      display: grid;
      gap: 0.75rem;
      max-width: 52rem;
      margin: 1rem 0 0;
      padding: 0;
      list-style: none;
    }
    p {
      margin: 0.35rem 0;
    }
    blockquote {
      margin: 0.5rem 0;
      padding-left: 0.75rem;
      border-left: 3px solid var(--mat-sys-outline-variant);
      white-space: pre-line;
    }
    .badge {
      padding: 0.1rem 0.6rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
    }
    .deadline[data-overdue='true'] .badge {
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
    }
    .wide {
      width: 100%;
      margin-top: 0.5rem;
    }
    .resolution {
      font-weight: 600;
    }
  `,
})
export class RightsPage {
  private readonly api = inject(BoAdminApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly filter = signal<Filter>('ALL');
  private readonly list = signal<BoRightsRequestView[]>([]);
  protected readonly requests = computed(() => rightsOrder(this.list()));
  protected readonly loading = signal(false);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly emptyText = computed(() => this.i18n.t(`admin.rights.empty.${this.filter()}`));
  protected readonly busy = signal<string | null>(null);
  private readonly forms = new Map<string, FormGroup<{ resolution: FormControl<string> }>>();

  constructor() {
    void this.load();
  }

  protected setFilter(filter: Filter): void {
    this.filter.set(filter);
    void this.load();
  }

  private async load(): Promise<void> {
    const filter = this.filter();
    this.loading.set(true);
    try {
      this.list.set(await this.api.rightsRequests(filter === 'ALL' ? undefined : filter));
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected formFor(id: string) {
    let form = this.forms.get(id);
    if (!form) {
      form = new FormGroup({
        resolution: new FormControl('', {
          nonNullable: true,
          validators: [Validators.required, Validators.maxLength(4000), Validators.pattern(/\S/)],
        }),
      });
      this.forms.set(id, form);
    }
    return form;
  }

  protected typeText(request: BoRightsRequestView): string {
    return DATA_RIGHTS_TYPE_LABELS[this.i18n.lang()][request.type];
  }

  protected roleText(request: BoRightsRequestView): string {
    this.i18n.lang();
    return roleLabel(request.user.role);
  }

  protected date(iso: string): string {
    return shortDate(todayLocal(new Date(iso)), this.i18n.lang());
  }

  /** Data límit i dies que queden (o que fa que ha vençut). */
  protected deadline(request: BoRightsRequestView): {
    overdue: boolean;
    badge: string;
    text: string;
  } {
    const due = rightsDeadline(request.createdAt);
    const left = daysBetween(todayLocal(), due);
    const date = shortDate(due, this.i18n.lang());
    const text = this.i18n.t('admin.rights.deadline', { date });
    if (left < 0) {
      return { overdue: true, badge: this.i18n.plural('admin.rights.overdue', -left), text };
    }
    if (left === 0) return { overdue: false, badge: this.i18n.t('admin.rights.dueToday'), text };
    return { overdue: false, badge: this.i18n.plural('admin.rights.daysLeft', left), text };
  }

  async resolve(request: BoRightsRequestView): Promise<void> {
    const form = this.formFor(request.id);
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    this.busy.set(request.id);
    try {
      await this.api.resolveRights(request.id, form.getRawValue().resolution.trim());
      this.forms.delete(request.id);
      this.snackBar.open(
        this.i18n.t('admin.rights.resolvedDone', { email: request.user.email }),
        undefined,
        { duration: 5000 },
      );
      await this.load();
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(null);
    }
  }
}
