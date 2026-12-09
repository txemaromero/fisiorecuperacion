import { httpResource } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  type OnDestroy,
  signal,
  untracked,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  APP_TIMEZONE,
  type BoCatalogExercise,
  type ChatMessageView,
  type I18nText,
  INTL_LOCALE,
  MESSAGE_MAX_LENGTH,
  QUICK_REPLY_BODY_MAX,
  QUICK_REPLY_TITLE_MAX,
  type QuickReplyView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { localized } from '../catalog/catalog-labels';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { activeLocale, I18n, tr } from '../i18n/i18n.service';
import { shortDate } from '../plans/plan-labels';
import { BoChatStore } from './bo-chat.store';

/** "27/11/2026 18:40" en hora de Madrid, amb el format de l'idioma actiu. */
export function stamp(iso: string): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[activeLocale()], {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Estat dels missatges de l'equip, en text (idioma actiu). */
export function staffState(message: Pick<ChatMessageView, 'readAt' | 'deliveredAt'>): string {
  if (message.readAt) return tr('chat.conversation.state.read');
  return tr(
    message.deliveredAt ? 'chat.conversation.state.delivered' : 'chat.conversation.state.sent',
  );
}

type Panel = 'exercise' | 'link' | 'replies' | null;

/**
 * Conversa amb un pacient al backoffice (RF-BO-3): missatges en temps real, adjunts, «Enviar exercici»
 * (catàleg publicat), «Enviar enllaç» i respostes ràpides. Cada lectura i enviament queda auditat.
 */
@Component({
  selector: 'er-conversation',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatMenuModule,
    TranslatePipe,
  ],
  template: `
    <a mat-button routerLink="/xat">{{ 'chat.conversation.back' | translate }}</a>
    @if (store.current(); as c) {
      <h1>{{ 'chat.conversation.title' | translate: { name: c.patient.fullName } }}</h1>
      <p class="muted">
        <a [routerLink]="['/pacients', c.patient.id]">{{
          'chat.conversation.patientRecord' | translate
        }}</a>
        ·
        {{
          c.physio
            ? ('chat.conversation.physio' | translate: { name: c.physio.fullName })
            : ('chat.conversation.noPhysio' | translate)
        }}
      </p>

      @if (store.hasMore()) {
        <button mat-button type="button" (click)="store.loadOlder()">
          {{ 'chat.conversation.older' | translate }}
        </button>
      }
      <!-- El "log" anuncia els missatges nous; la llista conserva la seva semàntica a dins. -->
      <div
        role="log"
        [attr.aria-label]="'chat.conversation.messages' | translate"
        aria-live="polite"
        aria-relevant="additions"
      >
        <ol class="messages">
          @for (m of store.messages(); track m.id) {
            <li
              [class.staff]="m.fromStaff && m.kind !== 'AUTO_REPLY'"
              [class.system]="m.kind === 'AUTO_REPLY' || m.kind === 'SYSTEM'"
            >
              <div class="bubble">
                <p class="sender">
                  {{
                    m.kind === 'AUTO_REPLY'
                      ? ('chat.conversation.autoReply' | translate)
                      : (m.sender?.fullName ?? ('chat.conversation.system' | translate))
                  }}
                </p>
                @if (m.session; as s) {
                  <p class="context">
                    {{ 'chat.conversation.session' | translate: { date: date(s.localDate) } }} ·
                    {{ s.treatmentName }}{{ s.rating !== null ? ' · ' + s.rating + '/10' : '' }}
                  </p>
                }
                @if (m.attachment; as file) {
                  @if (file.kind === 'IMAGE') {
                    <img
                      [src]="file.url"
                      [alt]="
                        m.body
                          ? ('chat.conversation.photoWithCaption' | translate: { caption: m.body })
                          : ('chat.conversation.photo' | translate)
                      "
                    />
                  } @else {
                    <video
                      [src]="file.url"
                      controls
                      preload="metadata"
                      [attr.aria-label]="'chat.conversation.video' | translate"
                    ></video>
                  }
                }
                @if (m.exercise; as e) {
                  <p class="card">
                    {{ 'chat.conversation.exercise' | translate }} <strong>{{ e.title }}</strong>
                  </p>
                }
                @if (m.link; as l) {
                  <p class="card">
                    {{ 'chat.conversation.link' | translate }}
                    <a [href]="l.url" target="_blank" rel="noopener noreferrer">{{ l.title }}</a>
                  </p>
                }
                @if (m.body) {
                  <p class="body">{{ m.body }}</p>
                }
                <p class="meta">
                  <time [attr.datetime]="m.sentAt">{{ when(m.sentAt) }}</time>
                  @if (m.fromStaff && m.sender) {
                    · {{ state(m) }}
                  }
                </p>
              </div>
            </li>
          } @empty {
            <li class="muted">{{ 'chat.conversation.empty' | translate }}</li>
          }
        </ol>
      </div>
      @if (store.typing(); as name) {
        <p class="typing" aria-live="polite">
          {{ 'chat.conversation.typing' | translate: { name: name } }}
        </p>
      }

      <form class="composer" [formGroup]="form" (ngSubmit)="sendText()" novalidate>
        <mat-form-field appearance="outline" class="text">
          <mat-label>{{ 'chat.conversation.message' | translate }}</mat-label>
          <textarea
            matInput
            rows="3"
            formControlName="text"
            [attr.maxlength]="maxLength"
            (input)="store.typingChanged(true)"
          ></textarea>
        </mat-form-field>
        <div class="actions">
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ 'common.actions.send' | translate }}
          </button>
          <button mat-stroked-button type="button" [matMenuTriggerFor]="repliesMenu">
            {{ 'chat.conversation.quickReplies' | translate }}
          </button>
          <mat-menu #repliesMenu="matMenu">
            @for (reply of replies(); track reply.id) {
              <button mat-menu-item type="button" (click)="useReply(reply)">
                {{ text(reply.title) }}
              </button>
            }
            <button mat-menu-item type="button" (click)="toggle('replies')">
              {{ 'chat.conversation.manageReplies' | translate }}
            </button>
          </mat-menu>
          <button
            mat-stroked-button
            type="button"
            (click)="toggle('exercise')"
            [attr.aria-expanded]="panel() === 'exercise'"
          >
            {{ 'chat.conversation.sendExercise' | translate }}
          </button>
          <button
            mat-stroked-button
            type="button"
            (click)="toggle('link')"
            [attr.aria-expanded]="panel() === 'link'"
          >
            {{ 'chat.conversation.sendLink' | translate }}
          </button>
          <input
            #file
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
            (change)="attach($event)"
          />
          <button mat-stroked-button type="button" (click)="file.click()" [disabled]="busy()">
            {{ 'chat.conversation.attach' | translate }}
          </button>
        </div>
      </form>

      @switch (panel()) {
        @case ('exercise') {
          <section class="panel" [attr.aria-label]="'chat.exercisePanel.label' | translate">
            <mat-form-field appearance="outline" class="text">
              <mat-label>{{ 'chat.exercisePanel.search' | translate }}</mat-label>
              <input matInput [value]="search()" (input)="search.set(valueOf($event))" />
            </mat-form-field>
            <ul class="options">
              @for (e of matches(); track e.id) {
                <li>
                  <span>{{ e.title.ca }}</span>
                  <button mat-button type="button" (click)="sendExercise(e)" [disabled]="busy()">
                    {{ 'chat.exercisePanel.send' | translate: { title: e.title.ca } }}
                  </button>
                </li>
              } @empty {
                <li class="muted">{{ 'chat.exercisePanel.empty' | translate }}</li>
              }
            </ul>
          </section>
        }
        @case ('link') {
          <form
            class="panel"
            [formGroup]="linkForm"
            (ngSubmit)="sendLink()"
            novalidate
            [attr.aria-label]="'chat.linkPanel.label' | translate"
          >
            <mat-form-field appearance="outline" class="text">
              <mat-label>{{ 'chat.linkPanel.title' | translate }}</mat-label>
              <input matInput formControlName="title" maxlength="200" />
            </mat-form-field>
            <mat-form-field appearance="outline" class="text">
              <mat-label>{{ 'chat.linkPanel.url' | translate }}</mat-label>
              <input matInput type="url" formControlName="url" />
              @if (linkForm.controls.url.invalid && linkForm.controls.url.touched) {
                <mat-error>{{ 'chat.linkPanel.urlInvalid' | translate }}</mat-error>
              }
            </mat-form-field>
            <button mat-flat-button type="submit" [disabled]="busy()">
              {{ 'chat.linkPanel.send' | translate }}
            </button>
          </form>
        }
        @case ('replies') {
          <section class="panel" [attr.aria-label]="'chat.repliesPanel.label' | translate">
            <ul class="options">
              @for (reply of replies(); track reply.id) {
                @let title = text(reply.title);
                <li [attr.data-testid]="'reply-' + reply.id">
                  <span
                    ><strong>{{ title }}</strong> — {{ text(reply.body) }}</span
                  >
                  @if (!reply.shared) {
                    <button mat-button type="button" (click)="editReply(reply)">
                      {{ 'chat.repliesPanel.edit' | translate: { title } }}
                    </button>
                    <button mat-button type="button" (click)="deleteReply(reply)">
                      {{ 'chat.repliesPanel.delete' | translate: { title } }}
                    </button>
                  } @else {
                    <span class="muted">{{ 'chat.repliesPanel.shared' | translate }}</span>
                  }
                </li>
              }
            </ul>
            @if (isAdmin) {
              <p class="muted">
                <a routerLink="/administracio/respostes-rapides">{{
                  'chat.repliesPanel.manageShared' | translate
                }}</a>
              </p>
            }
            <form [formGroup]="replyForm" (ngSubmit)="saveReply()" novalidate>
              <mat-form-field appearance="outline" class="text">
                <mat-label>{{ 'chat.repliesPanel.title' | translate }}</mat-label>
                <input matInput formControlName="title" [attr.maxlength]="titleMax" />
              </mat-form-field>
              <mat-form-field appearance="outline" class="text">
                <mat-label>{{ 'chat.repliesPanel.body' | translate }}</mat-label>
                <textarea
                  matInput
                  rows="2"
                  formControlName="body"
                  [attr.maxlength]="bodyMax"
                ></textarea>
              </mat-form-field>
              <button mat-stroked-button type="submit">
                {{ (editing() ? 'chat.repliesPanel.save' : 'chat.repliesPanel.add') | translate }}
              </button>
              @if (editing()) {
                <button mat-button type="button" (click)="cancelEdit()">
                  {{ 'chat.repliesPanel.cancel' | translate }}
                </button>
              }
            </form>
          </section>
        }
      }
    } @else {
      <p class="muted">{{ 'chat.conversation.loading' | translate }}</p>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
      margin-bottom: 0.25rem;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .messages {
      display: grid;
      gap: 0.5rem;
      max-width: 48rem;
      margin: 1rem 0;
      padding: 0;
      list-style: none;
    }
    .messages li {
      display: flex;
    }
    .messages li.staff {
      justify-content: flex-end;
    }
    .messages li.system {
      justify-content: center;
    }
    .bubble {
      max-width: 75%;
      padding: 0.5rem 0.75rem;
      border-radius: 14px;
      background: var(--mat-sys-surface-container-high);
      overflow-wrap: anywhere;
    }
    .staff .bubble {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .system .bubble {
      background: var(--mat-sys-surface-container);
      font: var(--mat-sys-body-small);
    }
    .bubble p {
      margin: 0;
    }
    .sender {
      font: var(--mat-sys-label-large);
    }
    .context {
      font-style: italic;
    }
    .body {
      white-space: pre-wrap;
    }
    .meta {
      margin-top: 0.25rem !important;
      font: var(--mat-sys-label-small);
      text-align: right;
    }
    .card {
      margin: 0.25rem 0 !important;
    }
    img,
    video {
      display: block;
      max-width: 100%;
      max-height: 18rem;
      border-radius: 8px;
    }
    .typing {
      font-style: italic;
    }
    .composer,
    .panel {
      display: grid;
      gap: 0.5rem;
      max-width: 48rem;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .text {
      width: 100%;
    }
    .panel {
      margin-top: 1rem;
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    .options {
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .options li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }
  `,
})
export class ConversationPage implements OnDestroy {
  /** Id de la conversa (paràmetre de la ruta). */
  readonly id = input.required<string>();

  protected readonly store = inject(BoChatStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);
  protected readonly maxLength = MESSAGE_MAX_LENGTH;
  protected readonly busy = signal(false);
  protected readonly panel = signal<Panel>(null);
  protected readonly replies = signal<QuickReplyView[]>([]);
  /** Resposta pròpia que s'està editant (null: el formulari n'afegeix una de nova). */
  protected readonly editing = signal<string | null>(null);
  protected readonly isAdmin = inject(AuthStore).hasRole('ADMIN');
  protected readonly titleMax = QUICK_REPLY_TITLE_MAX;
  protected readonly bodyMax = QUICK_REPLY_BODY_MAX;
  protected readonly search = signal('');

  private readonly exercises = httpResource<BoCatalogExercise[]>(() =>
    this.panel() === 'exercise' ? `${this.api}/bo/catalog/exercises?status=PUBLISHED` : undefined,
  );
  protected readonly matches = computed(() => {
    const term = this.search().trim().toLocaleLowerCase('ca');
    return (this.exercises.value() ?? [])
      .filter((e) => !term || e.title.ca.toLocaleLowerCase('ca').includes(term))
      .slice(0, 8);
  });

  readonly form = new FormGroup({
    text: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(MESSAGE_MAX_LENGTH)],
    }),
  });
  readonly linkForm = new FormGroup({
    title: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    url: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^https:\/\/\S+$/)],
    }),
  });
  readonly replyForm = new FormGroup({
    title: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    body: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  constructor() {
    // Només depèn de l'id: `open` llegeix i torna a fixar `current`, i fora d'`untracked`
    // l'efecte es tornava a llançar sense parar (la llista es buidava i es tornava a carregar).
    effect(() => {
      const id = this.id();
      untracked(() => void this.store.open(id).catch((error: unknown) => this.fail(error)));
    });
    void this.loadReplies();
  }

  ngOnDestroy(): void {
    this.store.close();
  }

  protected when(iso: string): string {
    return stamp(iso);
  }

  protected date(localDate: string): string {
    return shortDate(localDate);
  }

  protected state(message: ChatMessageView): string {
    return staffState(message);
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected toggle(panel: Panel): void {
    this.panel.update((current) => (current === panel ? null : panel));
  }

  /** Títols i textos a la llista, en l'idioma del backoffice (les pròpies només tenen `ca`). */
  protected text(value: I18nText): string {
    return localized(value, this.i18n.lang());
  }

  /** S'insereix en l'idioma del pacient, o en català si la resposta no el té (ADR-084). */
  protected useReply(reply: QuickReplyView): void {
    const locale = this.store.current()?.patient.locale ?? 'ca';
    const body = localized(reply.body, locale);
    const current = this.form.controls.text.value;
    this.form.controls.text.setValue(current ? `${current}\n${body}` : body);
  }

  async sendText(): Promise<void> {
    const body = this.form.controls.text.value.trim();
    if (!body) return;
    await this.run(async () => {
      await this.store.send({ kind: 'TEXT', body });
      this.form.reset();
    });
  }

  async sendExercise(exercise: BoCatalogExercise): Promise<void> {
    const body = this.form.controls.text.value.trim();
    await this.run(async () => {
      await this.store.send({
        kind: 'EXERCISE_CARD',
        exerciseId: exercise.id,
        ...(body && { body }),
      });
      this.form.reset();
      this.panel.set(null);
    });
  }

  async sendLink(): Promise<void> {
    if (this.linkForm.invalid) {
      this.linkForm.markAllAsTouched();
      return;
    }
    const { title, url } = this.linkForm.getRawValue();
    const body = this.form.controls.text.value.trim();
    await this.run(async () => {
      await this.store.send({
        kind: 'LINK',
        linkUrl: url,
        linkTitle: title,
        ...(body && { body }),
      });
      this.form.reset();
      this.linkForm.reset();
      this.panel.set(null);
    });
  }

  protected async attach(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.run(async () => {
      await this.store.sendAttachment(file, this.form.controls.text.value);
      this.form.reset();
    });
  }

  /** Afegeix una resposta pròpia o desa la que s'edita. */
  async saveReply(): Promise<void> {
    if (this.replyForm.invalid) {
      this.replyForm.markAllAsTouched();
      return;
    }
    const { title, body } = this.replyForm.getRawValue();
    const editing = this.editing();
    await this.run(async () => {
      if (editing) {
        await this.store.updateQuickReply(editing, title.trim(), body.trim());
      } else {
        await this.store.createQuickReply(title.trim(), body.trim());
      }
      this.cancelEdit();
      await this.loadReplies();
    });
  }

  protected editReply(reply: QuickReplyView): void {
    this.editing.set(reply.id);
    this.replyForm.setValue({ title: reply.title.ca, body: reply.body.ca });
  }

  protected cancelEdit(): void {
    this.editing.set(null);
    this.replyForm.reset();
  }

  async deleteReply(reply: QuickReplyView): Promise<void> {
    await this.run(async () => {
      await this.store.deleteQuickReply(reply.id);
      if (this.editing() === reply.id) this.cancelEdit();
      await this.loadReplies();
    });
  }

  private async loadReplies(): Promise<void> {
    try {
      this.replies.set(await this.store.quickReplies());
    } catch {
      this.replies.set([]);
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(error: unknown): void {
    const message =
      error instanceof Error && !('status' in error) ? error.message : errorMessage(error);
    this.snackBar.open(message, this.i18n.t('chat.ok'), { duration: 6000 });
  }
}
