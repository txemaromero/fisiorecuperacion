import { Component, computed, inject, signal } from '@angular/core';
import { AlertController, IonButton } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n, tr } from '../i18n/i18n.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { NetworkStatus } from './network-status';
import { OfflineCoordinator } from './offline-coordinator';
import { formatBytes, OfflineMedia } from './offline-media';

/** «2 vídeos (1,2 MB)». */
export function mediaSizeText(videos: number, bytes: number): string {
  const count = tr(`offline.download.videos.${videos === 1 ? 'one' : 'other'}`, { count: videos });
  return bytes > 0 ? `${count} (${formatBytes(bytes)})` : count;
}

/**
 * «Fer el pla sense connexió» (RF-07, ADR-047): els textos del pla es desen sols; els vídeos, només si el
 * pacient ho demana (n'indica la mida), i es poden esborrar.
 */
@Component({
  selector: 'er-offline-download',
  imports: [IonButton, ErButtonDirective, TranslatePipe],
  template: `
    @if (summary().total > 0) {
      <section class="card" aria-labelledby="offline-title" data-testid="offline-download">
        <h2 class="card-title" id="offline-title">{{ 'offline.download.title' | translate }}</h2>
        @if (media.progress(); as progress) {
          <p role="status">
            {{
              'offline.download.progress'
                | translate: { done: progress.done, total: progress.total }
            }}
          </p>
          <progress
            [max]="progress.total"
            [value]="progress.done"
            [attr.aria-label]="'offline.download.progressLabel' | translate"
          ></progress>
        } @else if (complete()) {
          <p role="status">{{ 'offline.download.done' | translate }}</p>
          <ion-button erButton expand="block" [disabled]="busy()" (click)="remove()">{{
            'offline.download.remove' | translate
          }}</ion-button>
        } @else {
          <p>{{ 'offline.download.intro' | translate: { size: size() } }}</p>
          @if (!network.online()) {
            <p class="hint">{{ 'offline.download.needsNetwork' | translate }}</p>
          }
          <ion-button
            erButton
            expand="block"
            [disabled]="busy() || !network.online()"
            (click)="download()"
          >
            {{
              (media.enabled() ? 'offline.download.downloadNew' : 'offline.download.download')
                | translate
            }}
          </ion-button>
        }
        @if (media.error(); as error) {
          <p class="error" role="alert">{{ error }}</p>
        }
      </section>
    }
  `,
  styles: `
    .card {
      display: grid;
      gap: 0.75rem;
      padding: 1rem;
      border-radius: 16px;
      background: rgb(11 18 32 / 35%);
    }
    .card-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    p {
      margin: 0;
    }
    .hint {
      font-size: 0.9rem;
    }
    .error {
      font-weight: 700;
    }
    progress {
      width: 100%;
      accent-color: #ffffff;
    }
  `,
})
export class OfflineDownloadComponent {
  protected readonly media = inject(OfflineMedia);
  protected readonly network = inject(NetworkStatus);
  private readonly coordinator = inject(OfflineCoordinator);
  private readonly alerts = inject(AlertController);
  private readonly i18n = inject(I18n);

  protected readonly summary = this.media.summary;
  protected readonly complete = computed(() => this.summary().missing === 0);
  protected readonly size = computed(() => {
    // Es torna a calcular en canviar d'idioma.
    this.i18n.lang();
    return mediaSizeText(
      this.summary().videos || this.summary().missing,
      this.summary().missingBytes,
    );
  });
  protected readonly busy = signal(false);

  protected async download(): Promise<void> {
    this.busy.set(true);
    try {
      await this.coordinator.downloadMedia();
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('offline.download.confirm.header'),
      message: this.i18n.t('offline.download.confirm.message'),
      buttons: [
        { text: this.i18n.t('common.actions.cancel'), role: 'cancel' },
        { text: this.i18n.t('common.actions.delete'), role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role !== 'destructive') return;
    this.busy.set(true);
    try {
      await this.media.remove();
    } finally {
      this.busy.set(false);
    }
  }
}
