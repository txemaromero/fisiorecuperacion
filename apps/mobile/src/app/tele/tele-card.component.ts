import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  APP_TIMEZONE,
  canJoin,
  INTL_LOCALE,
  joinWindow,
  type Locale,
  MEETING_PROVIDER_LABELS,
  SLOT_PERIOD_LABELS,
  type SlotPeriod,
  TELECONSULTATION_STATUS_LABELS,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { IonButton } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { activeLocale, I18n, tr } from '../i18n/i18n.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ErExternalLinkDirective } from '../ui/external-link.directive';

/** "16:50" en hora de Madrid. */
export function clockTime(date: Date, locale: Locale = activeLocale()): string {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Text de l'estat de «Unir-se» quan encara no es pot. */
export function joinHint(consultation: TeleconsultationView, now: Date): string | null {
  if (consultation.status !== 'SCHEDULED' || !consultation.scheduledAt) return null;
  const { opensAt, closesAt } = joinWindow(consultation.scheduledAt, consultation.durationMinutes);
  if (now < opensAt) return tr('tele.join.opensAt', { time: clockTime(opensAt) });
  if (now > closesAt) return tr('tele.join.over');
  return consultation.meetingUrl ? null : tr('tele.join.noLink');
}

/**
 * Tele-consulta a la pestanya Tele Fisio (RF-11): data, hora, fisioterapeuta i proveïdor, «Unir-se»
 * (un enllaç que s'obre fora de l'app, actiu 10 minuts abans) i cancel·lar amb confirmació.
 */
@Component({
  selector: 'er-tele-card',
  imports: [IonButton, ErButtonDirective, ErExternalLinkDirective, TranslatePipe],
  template: `
    @let c = consultation();
    <article class="card" [attr.aria-labelledby]="'tele-' + c.id">
      <h3 [id]="'tele-' + c.id">{{ title() }}</h3>
      <p class="status">{{ statusText() }}</p>
      @if (c.physio) {
        <p>{{ 'tele.card.with' | translate: { name: c.physio.fullName } }}</p>
      }
      @if (c.provider && c.status === 'SCHEDULED') {
        <p>
          {{ 'tele.card.call' | translate: { provider: provider(), minutes: c.durationMinutes } }}
        </p>
      }
      @if (c.status === 'REQUESTED') {
        <p>{{ 'tele.card.proposedSlots' | translate }}</p>
        <ul class="slots">
          @for (slot of c.preferredSlots; track slot.date + slot.period) {
            <li>{{ slotText(slot.date, slot.period) }}</li>
          }
        </ul>
      }
      <p class="reason">{{ 'tele.card.reason' | translate: { reason: c.reason } }}</p>
      @if (c.status === 'CANCELLED' && c.cancelReason) {
        <p>{{ 'tele.card.cancelReason' | translate: { reason: c.cancelReason } }}</p>
      }

      @if (joinable()) {
        <ion-button
          erButton
          erExternalLink
          expand="block"
          [href]="c.meetingUrl!"
          target="_blank"
          rel="noopener noreferrer"
          >{{ 'tele.card.join' | translate }}</ion-button
        >
        <p class="hint">{{ 'tele.card.opensOutside' | translate: { provider: provider() } }}</p>
      } @else if (hint(); as text) {
        <p class="hint">{{ text }}</p>
      }

      @if (cancellable()) {
        @if (!confirming()) {
          <button type="button" class="link" (click)="confirming.set(true)">
            {{ (c.status === 'REQUESTED' ? 'tele.card.withdraw' : 'tele.card.cancel') | translate }}
          </button>
        } @else {
          <div
            class="confirm"
            role="group"
            [attr.aria-label]="'tele.card.confirmGroup' | translate"
          >
            <p>{{ 'tele.card.confirmQuestion' | translate }}</p>
            <ion-button erButton (click)="cancelled.emit(c.id); confirming.set(false)">{{
              'tele.card.confirmYes' | translate
            }}</ion-button>
            <ion-button erButton (click)="confirming.set(false)">{{
              'common.no' | translate
            }}</ion-button>
          </div>
        }
      }
    </article>
  `,
  styles: `
    .card {
      display: grid;
      gap: 0.35rem;
      padding: 1rem;
      border-radius: 18px;
      background: rgb(11 18 32 / 30%);
    }
    h3 {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 800;
    }
    p {
      margin: 0;
    }
    .status {
      font-weight: 700;
    }
    .slots {
      margin: 0;
      padding-left: 1.25rem;
    }
    .hint {
      font-size: 0.9rem;
      font-style: italic;
    }
    .link {
      justify-self: start;
      min-height: 44px;
      border: 0;
      background: none;
      color: #ffffff;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    .confirm {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }
    .confirm p {
      grid-column: 1 / -1;
    }
  `,
})
export class TeleCardComponent {
  private readonly i18n = inject(I18n);
  readonly consultation = input.required<TeleconsultationView>();
  readonly now = input(new Date());
  readonly cancelled = output<string>();
  protected readonly confirming = signal(false);

  protected readonly title = computed(() => {
    const c = this.consultation();
    return c.localDate && c.localTime
      ? `${this.i18n.longDate(c.localDate)}, ${c.localTime}`
      : this.i18n.t('tele.card.requestedTitle');
  });
  protected readonly statusText = computed(
    () => TELECONSULTATION_STATUS_LABELS[this.i18n.lang()][this.consultation().status],
  );
  protected readonly provider = computed(() => {
    const provider = this.consultation().provider;
    return provider ? MEETING_PROVIDER_LABELS[this.i18n.lang()][provider] : '';
  });
  protected readonly joinable = computed(() => canJoin(this.consultation(), this.now()));
  protected readonly hint = computed(() => {
    // Es torna a calcular en canviar d'idioma.
    this.i18n.lang();
    return joinHint(this.consultation(), this.now());
  });
  /** Es pot retirar la petició, o cancel·lar abans que comenci. */
  protected readonly cancellable = computed(() => {
    const c = this.consultation();
    if (c.status === 'REQUESTED') return true;
    return c.status === 'SCHEDULED' && !!c.scheduledAt && new Date(c.scheduledAt) > this.now();
  });

  protected slotText(date: string, period: SlotPeriod): string {
    return `${this.i18n.longDate(date)} · ${SLOT_PERIOD_LABELS[this.i18n.lang()][period]}`;
  }
}
