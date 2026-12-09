import { Component, computed, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type I18nText,
  LOCALE_NAMES,
  QUICK_REPLY_BODY_MAX,
  QUICK_REPLY_TITLE_MAX,
  type QuickReplyView,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { localized } from '../catalog/catalog-labels';
import {
  type I18nFieldDef,
  I18nFieldsComponent,
  i18nFieldsForm,
  i18nFormValue,
  i18nValue,
} from '../catalog/i18n-fields.component';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoAdminApi, type SharedQuickReplyInput } from './bo-admin.api';
import { ConfirmDialogComponent, type ConfirmDialogData } from './confirm-dialog.component';

/** Camps de la resposta, en les pestanyes dels idiomes (el català, obligatori). */
const FIELDS: readonly I18nFieldDef[] = [
  {
    key: 'title',
    label: 'admin.quickReplies.form.title',
    maxLength: QUICK_REPLY_TITLE_MAX,
    required: true,
  },
  {
    key: 'body',
    label: 'admin.quickReplies.form.body',
    maxLength: QUICK_REPLY_BODY_MAX,
    multiline: true,
    required: true,
  },
];

/**
 * Respostes ràpides compartides (RF-BO-3, ADR-084): les que tot l'equip pot inserir al xat. Cada una
 * té el text en català i, si es vol, en castellà i en anglès; al xat s'insereix la de l'idioma del
 * pacient. Només l'administració les gestiona.
 */
@Component({
  selector: 'er-quick-replies-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatProgressSpinnerModule,
    I18nFieldsComponent,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'admin.quickReplies.title' | translate }}</h1>
    <p class="muted">{{ 'admin.quickReplies.intro' | translate }}</p>

    @if (loading() && replies().length === 0) {
      <mat-spinner diameter="32" [attr.aria-label]="'admin.quickReplies.loading' | translate" />
    } @else if (loadError()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else {
      <ul class="replies" [attr.aria-label]="'admin.quickReplies.listLabel' | translate">
        @for (reply of replies(); track reply.id) {
          @let title = text(reply.title);
          <li [attr.data-testid]="'shared-reply-' + reply.id">
            <div class="texts">
              <strong>{{ title }}</strong>
              <span>{{ text(reply.body) }}</span>
              <span class="muted">
                {{ 'admin.quickReplies.languages' | translate: { list: languages(reply) } }}
              </span>
            </div>
            <div class="actions">
              <button mat-button type="button" [disabled]="busy()" (click)="edit(reply)">
                {{ 'admin.quickReplies.edit' | translate: { title } }}
              </button>
              <button mat-button type="button" [disabled]="busy()" (click)="remove(reply)">
                {{ 'admin.quickReplies.delete' | translate: { title } }}
              </button>
            </div>
          </li>
        } @empty {
          <li class="muted">{{ 'admin.quickReplies.empty' | translate }}</li>
        }
      </ul>
    }

    <mat-card appearance="outlined" class="editor">
      <mat-card-content>
        <h2 #editorHeading tabindex="-1">{{ heading() }}</h2>
        <p class="muted">{{ 'admin.quickReplies.form.hint' | translate }}</p>
        <form [formGroup]="form" (ngSubmit)="save()" novalidate>
          <er-i18n-fields
            testId="quick-reply"
            [group]="form"
            [fields]="fields"
            [label]="'admin.quickReplies.form.texts' | translate"
          />
          <div class="buttons">
            <button mat-flat-button type="submit" [disabled]="busy()">
              {{
                (editing() ? 'admin.quickReplies.form.save' : 'admin.quickReplies.form.create')
                  | translate
              }}
            </button>
            @if (editing()) {
              <button mat-button type="button" (click)="cancel()">
                {{ 'admin.quickReplies.form.cancel' | translate }}
              </button>
            }
          </div>
        </form>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .replies {
      max-width: 64rem;
      margin: 1rem 0;
      padding: 0;
      list-style: none;
    }
    .replies li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.5rem 1rem;
      padding: 0.75rem 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .texts {
      display: grid;
      gap: 0.25rem;
      flex: 1 1 28rem;
      white-space: pre-line;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 0.25rem;
    }
    .editor {
      max-width: 64rem;
      margin-top: 2rem;
    }
    .editor h2 {
      margin-top: 0;
      font: var(--mat-sys-title-medium);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }
  `,
})
export class QuickRepliesPage {
  private readonly api = inject(BoAdminApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly headingRef = viewChild.required<ElementRef<HTMLElement>>('editorHeading');

  protected readonly fields = FIELDS;
  readonly form = i18nFieldsForm(FIELDS);
  protected readonly replies = signal<QuickReplyView[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  /** Resposta que s'edita (null: el formulari n'afegeix una de nova). */
  protected readonly editing = signal<QuickReplyView | null>(null);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly heading = computed(() => {
    this.i18n.lang();
    const editing = this.editing();
    return editing
      ? this.i18n.t('admin.quickReplies.form.editTitle', { title: this.text(editing.title) })
      : this.i18n.t('admin.quickReplies.form.newTitle');
  });

  constructor() {
    void this.load();
  }

  /** En l'idioma del backoffice (o en català, si no hi és). */
  protected text(value: I18nText): string {
    return localized(value, this.i18n.lang());
  }

  /** Els idiomes en què la resposta té el títol o el text. */
  protected languages(reply: QuickReplyView): string {
    return SUPPORTED_LOCALES.filter((locale) => reply.title[locale] || reply.body[locale])
      .map((locale) => LOCALE_NAMES[locale])
      .join(', ');
  }

  /** Carrega la resposta al formulari i hi porta el focus. */
  protected edit(reply: QuickReplyView): void {
    this.editing.set(reply);
    this.form.reset(i18nFormValue(FIELDS, { title: reply.title, body: reply.body }));
    this.headingRef().nativeElement.focus();
  }

  protected cancel(): void {
    this.editing.set(null);
    this.form.reset();
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const input: SharedQuickReplyInput = {
      title: i18nValue(value, 'title'),
      body: i18nValue(value, 'body'),
    };
    const editing = this.editing();
    this.busy.set(true);
    try {
      const saved = editing
        ? await this.api.updateSharedQuickReply(editing.id, input)
        : await this.api.createSharedQuickReply(input);
      this.notify(editing ? 'admin.quickReplies.form.saved' : 'admin.quickReplies.form.created', {
        title: this.text(saved.title),
      });
      this.cancel();
      await this.load();
    } catch (error) {
      this.notifyError(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** Demana confirmació: la resposta desapareix del xat de tot l'equip. */
  protected async remove(reply: QuickReplyView): Promise<void> {
    const title = this.text(reply.title);
    const data: ConfirmDialogData = {
      title: this.i18n.t('admin.quickReplies.confirm.title', { title }),
      message: this.i18n.t('admin.quickReplies.confirm.message'),
      confirm: this.i18n.t('admin.quickReplies.confirm.confirm'),
    };
    const confirmed = await firstValueFrom(
      this.dialog
        .open<ConfirmDialogComponent, ConfirmDialogData, string | true>(ConfirmDialogComponent, {
          data,
          width: '32rem',
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    this.busy.set(true);
    try {
      await this.api.deleteQuickReply(reply.id);
      if (this.editing()?.id === reply.id) this.cancel();
      this.notify('admin.quickReplies.deleted', { title });
      await this.load();
    } catch (error) {
      this.notifyError(error);
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.replies.set(await this.api.sharedQuickReplies());
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    } finally {
      this.loading.set(false);
    }
  }

  private notify(key: string, params: Record<string, string>): void {
    this.snackBar.open(this.i18n.t(key, params), undefined, { duration: 6000 });
  }

  private notifyError(error: unknown): void {
    this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
      duration: 6000,
    });
  }
}
