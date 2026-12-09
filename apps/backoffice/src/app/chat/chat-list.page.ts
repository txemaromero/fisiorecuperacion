import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  type ChatSettings,
  chatHoursText,
  type ConversationView,
  DEFAULT_CHAT_SETTINGS,
  slaLevel,
  type SlaLevel,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n, tr } from '../i18n/i18n.service';
import { BoChatStore } from './bo-chat.store';

/** Dies de la setmana en l'ordre ISO (1 = dilluns): la clau dels textos `chat.settings.weekdays`. */
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/** Semàfor del SLA d'una conversa (RF-BO-1): text (en l'idioma actiu) i nivell. */
export function slaStatus(
  conversation: Pick<ConversationView, 'waitingSince'>,
  slaHours: number,
  now = new Date(),
): { level: SlaLevel | null; text: string } {
  if (!conversation.waitingSince) return { level: null, text: tr('chat.sla.answered') };
  const level = slaLevel(conversation.waitingSince, now, slaHours);
  const hours = Math.floor(
    (now.getTime() - new Date(conversation.waitingSince).getTime()) / 3_600_000,
  );
  const waiting = hours < 1 ? tr('chat.sla.waitingLessThanOne') : tr('chat.sla.waiting', { hours });
  return { level, text: `${tr(`chat.sla.levels.${level}`)} · ${waiting}` };
}

/**
 * Converses dels meus pacients (RF-BO-3), primer les que esperen resposta, amb el semàfor del SLA
 * (verd < 24 h, ambre 24–48 h, vermell > 48 h). L'administració hi configura l'horari d'atenció.
 */
@Component({
  selector: 'er-chat-list',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'chat.list.title' | translate }}</h1>
    <p class="muted">
      {{ 'chat.list.intro' | translate: { hours: hoursText() } }}
    </p>

    <ul class="list" [attr.aria-label]="'chat.list.label' | translate">
      @for (c of store.conversations(); track c.id) {
        @let sla = status(c);
        <li>
          <a class="row" [routerLink]="['/xat', c.id]" [attr.data-sla]="sla.level">
            <span class="sla">
              <span class="dot" [attr.data-level]="sla.level" aria-hidden="true"></span>
              {{ sla.text }}
            </span>
            <span class="name">{{ c.patient.fullName }}</span>
            <span class="preview">{{ c.lastMessage?.preview ?? '' }}</span>
            @if (c.unread) {
              <span class="unread">{{ 'chat.list.unread' | translate: { count: c.unread } }}</span>
            }
          </a>
        </li>
      } @empty {
        <li class="muted">{{ 'chat.list.empty' | translate }}</li>
      }
    </ul>

    @if (isAdmin()) {
      <mat-card appearance="outlined" class="settings">
        <mat-card-content>
          <h2>{{ 'chat.settings.title' | translate }}</h2>
          <form [formGroup]="form" (ngSubmit)="save()" novalidate>
            <p class="label" id="chat-days">{{ 'chat.settings.days' | translate }}</p>
            <mat-button-toggle-group
              multiple
              formControlName="openDays"
              aria-labelledby="chat-days"
            >
              @for (day of weekdays(); track day.value) {
                <!-- L'abreviatura es veu; el lector de pantalla diu el nom sencer (sense aria-label: el nom
                     surt del contingut i no contradiu el text visible). -->
                <mat-button-toggle [value]="day.value">
                  <span aria-hidden="true">{{ day.short }}</span>
                  <span class="er-visually-hidden">{{ day.long }}</span>
                </mat-button-toggle>
              }
            </mat-button-toggle-group>
            <div class="row-fields">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'chat.settings.openTime' | translate }}</mat-label>
                <input matInput formControlName="openTime" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'chat.settings.closeTime' | translate }}</mat-label>
                <input matInput formControlName="closeTime" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'chat.settings.slaHours' | translate }}</mat-label>
                <input matInput type="number" min="1" max="336" formControlName="slaHours" />
              </mat-form-field>
            </div>
            <button mat-flat-button type="submit" [disabled]="busy() || form.disabled">
              {{ 'chat.settings.save' | translate }}
            </button>
          </form>
        </mat-card-content>
      </mat-card>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.75rem;
      font: var(--mat-sys-title-medium);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .list {
      display: grid;
      gap: 0.5rem;
      max-width: 56rem;
      margin: 1rem 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: grid;
      grid-template-columns: 13rem 12rem 1fr auto;
      gap: 0.75rem;
      align-items: center;
      padding: 0.75rem 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      color: inherit;
      text-decoration: none;
    }
    .row:hover,
    .row:focus-visible {
      background: var(--mat-sys-surface-container);
    }
    .sla {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font: var(--mat-sys-label-large);
    }
    .dot {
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
    .preview {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mat-sys-on-surface-variant);
    }
    .unread {
      padding: 0.1rem 0.6rem;
      border-radius: 999px;
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
      font: var(--mat-sys-label-medium);
    }
    .settings {
      max-width: 56rem;
    }
    .label {
      margin: 0 0 0.5rem;
    }
    .row-fields {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
      margin-top: 1rem;
    }
    @media (max-width: 720px) {
      .row {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class ChatListPage implements OnInit {
  protected readonly store = inject(BoChatStore);
  private readonly auth = inject(AuthStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly isAdmin = signal(this.auth.hasRole('ADMIN'));
  protected readonly weekdays = computed(() =>
    WEEKDAY_KEYS.map((key, index) => ({
      value: index + 1,
      short: this.i18n.t(`chat.settings.weekdays.short.${key}`),
      long: this.i18n.t(`chat.settings.weekdays.long.${key}`),
    })),
  );
  private readonly settings = signal<ChatSettings>(DEFAULT_CHAT_SETTINGS);
  protected readonly hoursText = computed(() => chatHoursText(this.settings(), this.i18n.lang()));
  protected readonly busy = signal(false);

  readonly form = new FormGroup({
    openDays: new FormControl<number[]>([], { nonNullable: true }),
    openTime: new FormControl('08:00', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^([01]\d|2[0-3]):[0-5]\d$/)],
    }),
    closeTime: new FormControl('20:00', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/)],
    }),
    slaHours: new FormControl(48, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(336)],
    }),
  });

  async ngOnInit(): Promise<void> {
    // Fins que no arriba l'horari desat, el formulari no es pot tocar: en arribar, si no, esborraria
    // els canvis que s'hi haguessin fet (passava amb clics ràpids, i en caps de setmana es notava).
    this.form.disable();
    await this.store.refreshList();
    try {
      this.apply(await this.store.settings());
    } catch {
      // Valors per defecte.
    } finally {
      this.form.enable();
    }
  }

  protected status(conversation: ConversationView) {
    return slaStatus(conversation, this.settings().slaHours);
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const value = this.form.getRawValue();
      this.apply(await this.store.saveSettings({ ...value, slaHours: Number(value.slaHours) }));
      this.snackBar.open(this.i18n.t('chat.settings.saved'), undefined, { duration: 3000 });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('chat.ok'), { duration: 6000 });
    } finally {
      this.busy.set(false);
    }
  }

  private apply(settings: ChatSettings): void {
    this.settings.set(settings);
    this.form.setValue({
      openDays: settings.openDays,
      openTime: settings.openTime,
      closeTime: settings.closeTime,
      slaHours: settings.slaHours,
    });
  }
}
