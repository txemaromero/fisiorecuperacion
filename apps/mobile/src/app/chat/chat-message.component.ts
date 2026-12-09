import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { APP_TIMEZONE, INTL_LOCALE, type Locale } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { activeLocale, I18n } from '../i18n/i18n.service';
import { ErExternalLinkDirective } from '../ui/external-link.directive';
import { type ChatItem, deliveryState } from './chat.store';

/** Clau del text de cada estat d'enviament (RF-09). */
const STATE_KEY = {
  PENDING: 'chat.message.state.pending',
  FAILED: 'chat.message.state.failed',
  SENT: 'chat.message.state.sent',
  DELIVERED: 'chat.message.state.delivered',
  READ: 'chat.message.state.read',
} as const;

/** "18:40" en hora de Madrid. */
export function timeOf(iso: string, locale: Locale = activeLocale()): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/**
 * Bombolla d'un missatge (RF-09): els del pacient a la dreta i els de l'equip a l'esquerra (amb el
 * nom); el sistema i la resposta automàtica, al mig. Adjunts, targetes d'exercici i d'enllaç, la
 * sessió de la qual es parla i, als propis, l'estat (enviat, lliurat, llegit) en text.
 */
@Component({
  selector: 'er-chat-message',
  imports: [RouterLink, ErExternalLinkDirective, TranslatePipe],
  host: {
    '[class.mine]': 'mine()',
    '[class.theirs]': '!mine() && !system()',
    '[class.system]': 'system()',
  },
  template: `
    @let m = message();
    <div class="bubble">
      @if (!mine() && !system()) {
        <p class="sender">{{ m.sender?.fullName ?? ('chat.message.team' | translate) }}</p>
      }
      @if (system()) {
        <p class="sender">{{ 'chat.message.autoReply' | translate }}</p>
      }
      @if (m.session; as session) {
        <p class="context">
          {{ 'chat.message.session' | translate: { date: date(session.localDate) } }} ·
          {{ session.treatmentName
          }}{{ session.rating !== null ? ' · ' + session.rating + '/10' : '' }}
        </p>
      }
      @if (m.attachment; as file) {
        @if (file.kind === 'IMAGE') {
          <img
            [src]="file.url"
            [alt]="
              m.body
                ? ('chat.message.photoWithCaption' | translate: { caption: m.body })
                : ('chat.message.photo' | translate)
            "
            loading="lazy"
          />
        } @else {
          <video
            [src]="file.url"
            controls
            preload="metadata"
            [attr.aria-label]="'chat.message.video' | translate"
          ></video>
        }
      }
      @if (m.exercise; as exercise) {
        <a class="card" [routerLink]="['/exercici', exercise.id]">
          @if (exercise.thumbnailUrl) {
            <img [src]="exercise.thumbnailUrl" alt="" loading="lazy" />
          }
          <span class="card-title">{{ exercise.title }}</span>
          <span class="card-action">{{ 'chat.message.viewExercise' | translate }}</span>
        </a>
      }
      @if (m.link; as link) {
        <a class="card" erExternalLink [href]="link.url" target="_blank" rel="noopener noreferrer">
          <span class="card-title">{{ link.title }}</span>
          <span class="card-action">{{ 'chat.message.openLink' | translate }}</span>
        </a>
      }
      @if (m.body) {
        <p class="body">{{ m.body }}</p>
      }
      <p class="meta">
        <time [attr.datetime]="m.sentAt">{{ time() }}</time>
        @if (mine()) {
          · <span [class.failed]="state() === 'FAILED'">{{ stateText() }}</span>
        }
      </p>
      @if (state() === 'FAILED') {
        <button type="button" class="retry" (click)="retry.emit(m.id)">
          {{ 'common.actions.retry' | translate }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
    }
    :host(.mine) {
      justify-content: flex-end;
    }
    :host(.system) {
      justify-content: center;
    }
    .bubble {
      max-width: 82%;
      padding: 0.5rem 0.75rem;
      border-radius: 16px;
      background: #ffffff;
      color: var(--er-near-black);
      overflow-wrap: anywhere;
    }
    :host(.mine) .bubble {
      background: var(--er-blue-dark);
      color: #ffffff;
      border-bottom-right-radius: 4px;
    }
    :host(.theirs) .bubble {
      border-bottom-left-radius: 4px;
    }
    :host(.system) .bubble {
      max-width: 92%;
      background: rgb(11 18 32 / 55%);
      color: #ffffff;
      font-size: 0.95rem;
    }
    p {
      margin: 0;
    }
    .sender {
      font-weight: 800;
      font-size: 0.85rem;
      margin-bottom: 0.15rem;
    }
    .context {
      font-size: 0.85rem;
      font-style: italic;
      margin-bottom: 0.25rem;
    }
    .body {
      white-space: pre-wrap;
      line-height: 1.4;
    }
    .meta {
      margin-top: 0.25rem;
      font-size: 0.8rem;
      text-align: right;
    }
    .failed {
      font-weight: 800;
    }
    img,
    video {
      display: block;
      max-width: 100%;
      max-height: 18rem;
      border-radius: 10px;
      margin-bottom: 0.25rem;
    }
    .card {
      display: grid;
      gap: 0.15rem;
      padding: 0.5rem;
      margin-bottom: 0.25rem;
      border-radius: 10px;
      background: #e8f0fe;
      color: var(--er-blue-dark);
      text-decoration: none;
      min-height: 44px;
    }
    .card-title {
      font-weight: 800;
    }
    .card-action {
      font-size: 0.85rem;
      text-decoration: underline;
    }
    .retry {
      margin-top: 0.25rem;
      min-height: 44px;
      border: 1px solid currentColor;
      border-radius: 10px;
      background: none;
      color: inherit;
      font: inherit;
      font-weight: 700;
    }
  `,
})
export class ChatMessageComponent {
  readonly message = input.required<ChatItem>();
  readonly mine = input(false);
  readonly retry = output<string>();
  private readonly i18n = inject(I18n);

  protected readonly system = computed(
    () => this.message().kind === 'AUTO_REPLY' || this.message().kind === 'SYSTEM',
  );
  protected readonly state = computed(() => deliveryState(this.message()));
  protected readonly stateText = computed(() => this.i18n.t(STATE_KEY[this.state()]));
  protected readonly time = computed(() => timeOf(this.message().sentAt, this.i18n.lang()));

  protected date(localDate: string): string {
    return this.i18n.longDate(localDate);
  }
}
