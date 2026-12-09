import { Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n, tr } from '../i18n/i18n.service';
import { NetworkStatus } from './network-status';
import { SyncQueue } from './sync-queue';

/** «1 canvi pendent d'enviar», «3 canvis pendents d'enviar». */
export function pendingText(count: number): string {
  return tr(`offline.banner.pending.${count === 1 ? 'one' : 'other'}`, { count });
}

/**
 * Indicador de la connexió (ADR-045): sense connexió, què es pot continuar fent; amb canvis a
 * la cua, quants n'hi ha i si s'estan enviant. Amb connexió i sense res pendent, no ocupa lloc.
 */
@Component({
  selector: 'er-network-banner',
  imports: [TranslatePipe],
  template: `
    <div role="status" aria-live="polite" aria-atomic="true">
      @if (visible()) {
        <p class="banner" data-testid="network-banner">
          @if (!network.online()) {
            <strong>{{ 'offline.banner.offline' | translate }}</strong>
            {{ 'offline.banner.keepGoing' | translate }}
            @if (queue.count() > 0) {
              <span class="count">{{ pending() }}.</span>
            }
          } @else if (queue.syncing() || queue.uploading()) {
            {{ 'offline.banner.sending' | translate: { pending: pending() } }}
          } @else {
            {{ pending() }}.
            <button type="button" class="retry" (click)="retry()">
              {{ 'common.actions.retry' | translate }}
            </button>
          }
        </p>
      }
    </div>
  `,
  styles: `
    .banner {
      margin: 0;
      padding: 0.5rem 1rem;
      background: var(--er-near-black, #0b1220);
      color: #ffffff;
      font-size: 0.9rem;
      line-height: 1.35;
      text-align: center;
    }
    .count {
      display: block;
      font-weight: 700;
    }
    .retry {
      min-height: 44px;
      padding: 0 0.5rem;
      border: 0;
      background: none;
      color: #ffffff;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    .retry:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
  `,
})
export class NetworkBannerComponent {
  private readonly i18n = inject(I18n);
  protected readonly network = inject(NetworkStatus);
  protected readonly queue = inject(SyncQueue);
  protected readonly visible = computed(() => !this.network.online() || this.queue.count() > 0);
  protected readonly pending = computed(() =>
    this.i18n.plural('offline.banner.pending', this.queue.count()),
  );

  protected retry(): void {
    void this.queue.flush(true);
  }
}
