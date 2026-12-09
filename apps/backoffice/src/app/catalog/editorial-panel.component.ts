import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import type {
  BoCatalogExercise,
  BoCatalogTreatment,
  ContentStatus,
  EditorialEventView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { BoCatalogApi, type CatalogEntityPath } from './bo-catalog.api';
import { catalogErrorMessage, contentStatusLabel } from './catalog-labels';
import {
  type EditorialAction,
  editorialActions,
  editorialHint,
  type EditorialViewer,
} from './editorial-actions';

/** El que el tauler necessita d'un exercici o d'un tractament. */
export type EditorialItem = Pick<
  BoCatalogExercise,
  'id' | 'status' | 'author' | 'validatedBy' | 'validatedAt' | 'publishedAt'
>;

/** Data i hora en l'idioma actiu (hora de Madrid, com la resta del backoffice). */
export function catalogDateTime(iso: string | null, intl: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(intl, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  }).format(new Date(iso));
}

/**
 * Estat editorial d'un exercici o d'un tractament (ADR-026): qui l'ha escrit, validat i publicat, les
 * accions que pot fer qui el mira (`editorialActions`) i l'historial. L'API torna a comprovar els
 * permisos i els seus errors (p. ej. `SELF_VALIDATION`) es mostren aquí.
 */
@Component({
  selector: 'er-editorial-panel',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslatePipe,
  ],
  template: `
    <section class="panel" aria-labelledby="editorial-heading">
      <h2 id="editorial-heading">{{ 'catalog.editorial.title' | translate }}</h2>
      <dl>
        <dt>{{ 'catalog.editorial.status' | translate }}</dt>
        <dd>
          <span class="status" [attr.data-status]="item().status" data-testid="editorial-status">{{
            statusLabel(item().status)
          }}</span>
        </dd>
        <dt>{{ 'catalog.editorial.author' | translate }}</dt>
        <dd>{{ item().author.fullName }}</dd>
        @if (item().validatedBy; as validator) {
          <dt>{{ 'catalog.editorial.validatedBy' | translate }}</dt>
          <dd>{{ validator.fullName }} · {{ dateTime(item().validatedAt) }}</dd>
        }
        @if (item().publishedAt; as publishedAt) {
          <dt>{{ 'catalog.editorial.publishedAt' | translate }}</dt>
          <dd>{{ dateTime(publishedAt) }}</dd>
        }
      </dl>

      @if (hint(); as key) {
        <p class="hint">{{ 'catalog.editorial.hints.' + key | translate }}</p>
      }

      @if (actions().length > 0) {
        <mat-form-field appearance="outline" class="comment">
          <mat-label>{{ 'catalog.editorial.comment' | translate }}</mat-label>
          <textarea
            matInput
            rows="2"
            maxlength="1000"
            data-testid="editorial-comment"
            [formControl]="comment"
          ></textarea>
        </mat-form-field>
        @if (blocked()) {
          <p class="hint" role="status">{{ 'catalog.editorial.saveFirst' | translate }}</p>
        }
        <div class="actions">
          @for (action of actions(); track action.kind) {
            @if (action.primary) {
              <button
                mat-flat-button
                type="button"
                [attr.data-testid]="'editorial-' + action.kind"
                [disabled]="busy() || blocked()"
                (click)="run(action)"
              >
                {{ actionLabel(action) }}
              </button>
            } @else {
              <button
                mat-stroked-button
                type="button"
                [attr.data-testid]="'editorial-' + action.kind"
                [disabled]="busy() || blocked()"
                (click)="run(action)"
              >
                {{ actionLabel(action) }}
              </button>
            }
          }
        </div>
        @if (clearsValidation()) {
          <p class="hint">{{ 'catalog.editorial.clearsValidation' | translate }}</p>
        }
      }
      @if (error(); as message) {
        <p class="er-error" role="alert">{{ message }}</p>
      }

      <h3>{{ 'catalog.editorial.history' | translate }}</h3>
      @if (history.isLoading() && events().length === 0) {
        <p role="status">{{ 'common.loading' | translate }}</p>
      } @else if (history.error()) {
        <p class="er-error" role="alert">{{ 'common.errors.load' | translate }}</p>
      } @else if (events().length === 0) {
        <p>{{ 'catalog.editorial.noHistory' | translate }}</p>
      } @else {
        <ol class="history">
          @for (event of events(); track event.id) {
            <li>
              <time [attr.datetime]="event.at">{{ dateTime(event.at) }}</time> ·
              {{ event.actor.fullName }}: {{ statusLabel(event.from) }}
              <span aria-hidden="true">→</span>
              <span class="er-visually-hidden">{{ 'catalog.editorial.to' | translate }}</span>
              {{ statusLabel(event.to) }}
              @if (event.comment) {
                <q class="event-comment">{{ event.comment }}</q>
              }
            </li>
          }
        </ol>
      }
    </section>
  `,
  styles: `
    .panel {
      display: grid;
      gap: 0.75rem;
      align-content: start;
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-large);
    }
    h3 {
      margin: 0.5rem 0 0;
      font: var(--mat-sys-title-medium);
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.25rem 1rem;
      margin: 0;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
    .status {
      display: inline-block;
      padding: 0 0.5rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font-weight: 600;
    }
    .hint {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .comment {
      width: 100%;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .history {
      margin: 0;
      padding-left: 1.25rem;
      display: grid;
      gap: 0.25rem;
      font: var(--mat-sys-body-medium);
    }
    .event-comment {
      display: block;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class EditorialPanelComponent {
  readonly entity = input.required<CatalogEntityPath>();
  readonly item = input.required<EditorialItem>();
  /** Hi ha canvis sense guardar: primer cal guardar-los. */
  readonly blocked = input(false);
  /** L'element després del canvi d'estat (la resposta de l'API). */
  readonly changed = output<BoCatalogExercise | BoCatalogTreatment>();

  private readonly api = inject(BoCatalogApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(I18n);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly comment = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(1000)],
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly history = this.api.history(
    this.entity,
    computed(() => this.item().id),
  );
  protected readonly events = computed<EditorialEventView[]>(() =>
    this.history.hasValue() ? this.history.value() : [],
  );

  private readonly viewer = computed<EditorialViewer | null>(() => {
    const user = this.auth.user();
    return user ? { id: user.id, role: user.role } : null;
  });
  private readonly subject = computed(() => {
    const item = this.item();
    return {
      status: item.status,
      authorId: item.author.id,
      validatedById: item.validatedBy?.id ?? null,
    };
  });
  protected readonly actions = computed(() => editorialActions(this.subject(), this.viewer()));
  protected readonly hint = computed(() => editorialHint(this.subject(), this.viewer()));
  /** Tornar a esborrany des de validat o publicat esborra la validació. */
  protected readonly clearsValidation = computed(() =>
    this.actions().some((a) => a.kind === 'backToDraft' || a.kind === 'unpublish'),
  );

  protected statusLabel(status: ContentStatus): string {
    this.i18n.lang();
    return contentStatusLabel(status);
  }

  protected actionLabel(action: EditorialAction): string {
    return action.kind === 'move'
      ? this.i18n.t('catalog.editorial.actions.move', { status: this.statusLabel(action.to) })
      : this.i18n.t(`catalog.editorial.actions.${action.kind}`);
  }

  protected dateTime(iso: string | null): string {
    return catalogDateTime(iso, this.i18n.intl());
  }

  async run(action: EditorialAction): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.transition(
        this.entity(),
        this.item().id,
        action.to,
        this.comment.value.trim() || undefined,
      );
      this.comment.reset();
      this.history.reload();
      this.changed.emit(updated);
      this.snackBar.open(
        this.i18n.t('catalog.editorial.changed', { status: this.statusLabel(updated.status) }),
        undefined,
        { duration: 4000 },
      );
    } catch (error) {
      this.error.set(catalogErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
