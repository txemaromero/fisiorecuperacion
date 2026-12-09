import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import {
  chatHoursText,
  type ConversationView,
  EMERGENCY_NOTICE,
  longDate,
  MESSAGE_MAX_LENGTH,
  type MessagesPage,
  slaText,
} from '@e-rehab/shared';
import {
  IonButton,
  IonContent,
  IonFooter,
  IonIcon,
  IonToolbar,
  ToastController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { alertCircleOutline, attachOutline, sendOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { activeLocale, I18n, tr } from '../i18n/i18n.service';
import { todayLocal } from '../ui/calendar/calendar-dates';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { ChatMessageComponent } from './chat-message.component';
import { type ChatItem, ChatStore } from './chat.store';

/** "Avui", "Ahir" o la data llarga (en l'idioma de la app), per separar els missatges per dies. */
export function dayLabel(iso: string, now = new Date()): string {
  const day = todayLocal(new Date(iso));
  const today = todayLocal(now);
  if (day === today) return tr('chat.days.today');
  if (day === todayLocal(new Date(now.getTime() - 86_400_000))) return tr('chat.days.yesterday');
  return longDate(day, activeLocale());
}

/**
 * Pestanya Xat (RF-09). El pacient parla amb el seu fisioterapeuta (o amb l'equip); el tutor llegeix
 * les converses dels seus menors (només lectura, RF-LEG-2). Avís permanent del 112 i, fora d'horari,
 * l'horari d'atenció i el temps màxim de resposta.
 */
@Component({
  selector: 'er-chat',
  imports: [
    IonContent,
    IonFooter,
    IonToolbar,
    IonButton,
    IonIcon,
    ScreenHeaderComponent,
    ChatMessageComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'chat.title' | translate" backHref="" />
    <ion-content class="er-brand-bg" #content>
      <div class="chat">
        <p class="notice">
          <ion-icon name="alert-circle-outline" aria-hidden="true" />
          {{ emergency() }}
        </p>

        @if (isGuardian()) {
          @if (!wardView()) {
            <h2 class="er-section-title">{{ 'chat.guardian.title' | translate }}</h2>
            <ul class="wards">
              @for (ward of wards(); track ward.id) {
                <li>
                  <button type="button" class="ward" (click)="openWard(ward)">
                    <span class="ward-name">{{ ward.patient.fullName }}</span>
                    <span>{{
                      ward.lastMessage?.preview ?? ('chat.guardian.noMessages' | translate)
                    }}</span>
                  </button>
                </li>
              } @empty {
                <li>{{ 'chat.guardian.noWards' | translate }}</li>
              }
            </ul>
          } @else {
            <p class="with">
              {{ 'chat.guardian.conversation' | translate: { name: wardView()!.patient.fullName } }}
              <button type="button" class="link" (click)="wardView.set(null)">
                {{ 'common.actions.back' | translate }}
              </button>
            </p>
            <ol class="messages" [attr.aria-label]="'chat.page.messages' | translate">
              @for (m of wardMessages(); track m.id) {
                <li><er-chat-message [message]="m" [mine]="!m.fromStaff" /></li>
              }
            </ol>
          }
        } @else {
          @if (store.info(); as info) {
            @if (!info.open) {
              <p class="notice closed" role="status">
                {{ 'chat.page.closed' | translate: { hours: hoursText(), sla: sla() } }}
              </p>
            }
          }
          <p class="with">
            {{ 'chat.page.with' | translate: { name: partner() } }}
          </p>
          @if (store.hasMore()) {
            <button type="button" class="link older" (click)="store.loadOlder()">
              {{ 'chat.page.older' | translate }}
            </button>
          }
          <!-- El "log" anuncia els missatges nous; la llista conserva la seva semàntica a dins. -->
          <div
            role="log"
            [attr.aria-label]="'chat.page.messages' | translate"
            aria-live="polite"
            aria-relevant="additions"
          >
            <ol class="messages">
              @for (m of store.messages(); track m.id; let i = $index) {
                @if (newDay(i)) {
                  <li class="day" aria-hidden="true">{{ day(m.sentAt) }}</li>
                }
                <li>
                  <er-chat-message [message]="m" [mine]="!m.fromStaff" (retry)="retry($event)" />
                </li>
              } @empty {
                <li class="empty">{{ 'chat.page.empty' | translate }}</li>
              }
            </ol>
          </div>
          @if (store.typing(); as name) {
            <p class="typing" aria-live="polite">
              {{ 'chat.page.typing' | translate: { name: name } }}
            </p>
          }
          @if (store.pending() > 0) {
            <p class="offline" role="status">
              {{
                (store.pending() === 1 ? 'chat.page.offline.one' : 'chat.page.offline.other')
                  | translate: { count: store.pending() }
              }}
            </p>
          }
        }
      </div>
    </ion-content>

    @if (!isGuardian()) {
      <ion-footer>
        <ion-toolbar>
          <form class="composer" (submit)="$event.preventDefault(); send()">
            <label class="er-visually-hidden" for="er-chat-input">{{
              'chat.composer.label' | translate
            }}</label>
            <textarea
              id="er-chat-input"
              rows="1"
              [placeholder]="'chat.composer.label' | translate"
              [attr.maxlength]="maxLength"
              [value]="text()"
              (input)="onInput($event)"
              (keydown.enter)="onEnter($event)"
            ></textarea>
            <input
              #file
              type="file"
              class="er-visually-hidden"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              tabindex="-1"
              aria-hidden="true"
              (change)="attach($event)"
            />
            <ion-button
              fill="clear"
              [attr.aria-label]="'chat.composer.attach' | translate"
              [disabled]="uploading()"
              (click)="file.click()"
            >
              <ion-icon slot="icon-only" name="attach-outline" aria-hidden="true" />
            </ion-button>
            <ion-button
              type="submit"
              [attr.aria-label]="'chat.composer.send' | translate"
              [disabled]="!text().trim() || uploading()"
            >
              <ion-icon slot="icon-only" name="send-outline" aria-hidden="true" />
            </ion-button>
          </form>
          @if (uploading()) {
            <p class="uploading" role="status">{{ 'chat.composer.uploading' | translate }}</p>
          }
        </ion-toolbar>
      </ion-footer>
    }
  `,
  styles: `
    .chat {
      display: grid;
      gap: 0.5rem;
      max-width: 40rem;
      margin: 0 auto;
      padding: 0.75rem 0.75rem 1rem;
    }
    .notice {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin: 0;
      padding: 0.4rem 0.75rem;
      border-radius: 12px;
      background: rgb(11 18 32 / 35%);
      font-size: 0.9rem;
    }
    .notice.closed {
      background: rgb(11 18 32 / 55%);
      font-weight: 600;
    }
    .with {
      margin: 0;
      text-align: center;
      font-size: 0.95rem;
    }
    .messages,
    .wards {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .day {
      justify-self: center;
      padding: 0.1rem 0.6rem;
      border-radius: 999px;
      background: rgb(255 255 255 / 18%);
      font-size: 0.8rem;
      font-weight: 700;
    }
    .empty,
    .typing,
    .offline {
      margin: 0;
      text-align: center;
      font-style: italic;
    }
    .link {
      min-height: 44px;
      border: 0;
      background: none;
      color: #ffffff;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    .older {
      justify-self: center;
    }
    .ward {
      display: grid;
      width: 100%;
      min-height: 44px;
      padding: 0.75rem;
      border: 0;
      border-radius: 14px;
      background: rgb(255 255 255 / 18%);
      color: #ffffff;
      font: inherit;
      text-align: left;
    }
    .ward-name {
      font-weight: 800;
    }
    .composer {
      display: flex;
      align-items: flex-end;
      gap: 0.25rem;
      padding: 0.25rem 0.5rem;
    }
    textarea {
      flex: 1;
      min-height: 44px;
      max-height: 8rem;
      box-sizing: border-box;
      padding: 0.6rem 0.75rem;
      border: 1px solid #5f6b7a;
      border-radius: 14px;
      font: inherit;
      resize: none;
    }
    textarea:focus-visible {
      outline: 3px solid var(--er-blue);
      outline-offset: 1px;
    }
    .uploading {
      margin: 0 0.75rem 0.25rem;
      font-size: 0.85rem;
    }
  `,
})
export class ChatPage {
  protected readonly store = inject(ChatStore);
  private readonly auth = inject(AuthStore);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly toasts = inject(ToastController);
  private readonly content = viewChild.required<IonContent>('content');
  private readonly i18n = inject(I18n);

  protected readonly emergency = computed(() => EMERGENCY_NOTICE[this.i18n.lang()]);
  /** Horari i temps màxim de resposta en l'idioma de la app (es recalculen en canviar-lo). */
  protected readonly hoursText = computed(() => {
    const info = this.store.info();
    return info ? chatHoursText(info.settings, this.i18n.lang()) : '';
  });
  protected readonly sla = computed(() => {
    const info = this.store.info();
    return info ? slaText(info.settings.slaHours, this.i18n.lang()) : '';
  });
  /** Amb qui parla el pacient: el seu fisioterapeuta o, si no en té cap d'assignat, l'equip. */
  protected readonly partner = computed(
    () => this.store.conversation()?.physio?.fullName ?? this.i18n.t('chat.page.team'),
  );
  protected readonly maxLength = MESSAGE_MAX_LENGTH;
  protected readonly isGuardian = computed(() => this.auth.user()?.role === 'GUARDIAN');
  readonly text = signal('');
  private sessionId: string | null = null;
  protected readonly uploading = signal(false);

  protected readonly wards = signal<ConversationView[]>([]);
  protected readonly wardView = signal<ConversationView | null>(null);
  protected readonly wardMessages = signal<ChatItem[]>([]);

  constructor() {
    addIcons({ alertCircleOutline, attachOutline, sendOutline });
    // Missatges nous: es baixa fins al final.
    effect(() => {
      this.store.messages();
      untracked(() => setTimeout(() => void this.content().scrollToBottom(200), 0));
    });
    // «Observacions» (RF-08): el text preparat passa al redactor.
    effect(() => {
      const draft = this.store.draft();
      if (!draft) return;
      untracked(() => {
        this.text.set(draft.text);
        this.sessionId = draft.sessionId;
        this.store.draft.set(null);
      });
    });
  }

  async ionViewWillEnter(): Promise<void> {
    if (this.isGuardian()) {
      this.wards.set(
        await firstValueFrom(this.http.get<ConversationView[]>(`${this.api}/conversations/wards`)),
      );
      return;
    }
    try {
      await this.store.open();
    } catch (error) {
      await this.notify(errorMessage(error));
    }
  }

  ionViewWillLeave(): void {
    this.store.close();
  }

  protected newDay(index: number): boolean {
    const list = this.store.messages();
    if (index === 0) return true;
    const day = (iso: string) => todayLocal(new Date(iso));
    return day(list[index]!.sentAt) !== day(list[index - 1]!.sentAt);
  }

  protected day(iso: string): string {
    return dayLabel(iso);
  }

  protected onInput(event: Event): void {
    const value = (event.target as HTMLTextAreaElement).value;
    this.text.set(value);
    this.store.typingChanged(value.length > 0);
  }

  /** Intro envia; Maj+Intro fa un salt de línia. */
  protected onEnter(event: Event): void {
    if ((event as KeyboardEvent).shiftKey) return;
    event.preventDefault();
    void this.send();
  }

  async send(): Promise<void> {
    const text = this.text();
    if (!text.trim()) return;
    this.text.set('');
    const sessionId = this.sessionId;
    this.sessionId = null;
    try {
      await this.store.sendText(text, sessionId);
    } catch (error) {
      await this.notify(errorMessage(error));
    }
  }

  protected async attach(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.uploading.set(true);
    try {
      await this.store.sendAttachment(file, this.text());
      this.text.set('');
    } catch (error) {
      await this.notify(
        error instanceof Error && !('status' in error) ? error.message : errorMessage(error),
      );
    } finally {
      this.uploading.set(false);
    }
  }

  protected async retry(id: string): Promise<void> {
    try {
      await this.store.retry(id);
    } catch (error) {
      await this.notify(errorMessage(error));
    }
  }

  protected async openWard(ward: ConversationView): Promise<void> {
    const page = await firstValueFrom(
      this.http.get<MessagesPage>(`${this.api}/conversations/${ward.id}/messages`),
    );
    this.wardMessages.set(page.messages);
    this.wardView.set(ward);
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: 3500,
      position: 'top',
      color: 'danger',
    });
    await toast.present();
  }
}
