import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  type ConsentStatus,
  type ConsentType,
  DataRightsRequestType,
  type DataRightsRequestView,
  DELETE_CONFIRMATION_WORD,
  isRequiredConsent,
} from '@e-rehab/shared';
import {
  AlertController,
  IonButton,
  IonContent,
  IonRouterLink,
  ToastController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { apiErrorCode, errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { saveFile } from '../core/native';
import { I18n } from '../i18n/i18n.service';
import { LegalService } from '../legal/legal.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { AccountApi } from './account.api';

/**
 * Els meus drets (RF-13, RGPD; ADR-054 a ADR-056): descarregar les dades, rectificar, consentiments,
 * oposició i limitació, i suprimir el compte.
 */
@Component({
  selector: 'er-settings-rights',
  imports: [
    IonContent,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.rights.title' | translate" backHref="/tabs/configuracio" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <p>{{ 'settings.rights.intro' | translate }}</p>

        <section aria-labelledby="download-title" class="er-stack">
          <h2 class="er-section-title" id="download-title">
            {{ 'settings.rights.download.title' | translate }}
          </h2>
          <p>{{ 'settings.rights.download.text' | translate }}</p>
          <div class="pair">
            <ion-button erButton [disabled]="busy()" (click)="download('json')">{{
              'settings.rights.download.json' | translate
            }}</ion-button>
            <ion-button erButton [disabled]="busy()" (click)="download('pdf')">{{
              'settings.rights.download.pdf' | translate
            }}</ion-button>
          </div>
        </section>

        <section aria-labelledby="rectify-title" class="er-stack">
          <h2 class="er-section-title" id="rectify-title">
            {{ 'settings.rights.rectify.title' | translate }}
          </h2>
          <p>{{ 'settings.rights.rectify.text' | translate }}</p>
          <ion-button erButton expand="block" routerLink="/perfil">{{
            'settings.rights.rectify.profile' | translate
          }}</ion-button>
        </section>

        <section aria-labelledby="consents-title" class="er-stack">
          <h2 class="er-section-title" id="consents-title">
            {{ 'settings.rights.consents.title' | translate }}
          </h2>
          <p>{{ 'settings.rights.consents.text' | translate }}</p>
          <ul class="list">
            @for (consent of consents(); track consent.type) {
              <li class="item" [attr.data-consent]="consent.type">
                <span class="info">
                  <span class="name">{{
                    'settings.rights.consents.types.' + consent.type | translate
                  }}</span>
                  <span class="meta">{{
                    (consent.granted
                      ? 'settings.rights.consents.granted'
                      : 'settings.rights.consents.revoked'
                    ) | translate
                  }}</span>
                </span>
                <ion-button erButton [disabled]="busy()" (click)="toggle(consent)">{{
                  (consent.granted
                    ? 'settings.rights.consents.revoke'
                    : 'settings.rights.consents.grant'
                  ) | translate
                }}</ion-button>
              </li>
            }
          </ul>
        </section>

        <section aria-labelledby="requests-title" class="er-stack">
          <h2 class="er-section-title" id="requests-title">
            {{ 'settings.rights.requests.title' | translate }}
          </h2>
          <p>{{ 'settings.rights.requests.text' | translate }}</p>
          <form class="er-stack" (submit)="$event.preventDefault(); sendRequest()">
            <fieldset>
              <legend>{{ 'settings.rights.requests.type' | translate }}</legend>
              @for (type of requestTypes; track type) {
                <label class="option">
                  <input
                    type="radio"
                    name="requestType"
                    [value]="type"
                    [checked]="requestType() === type"
                    (change)="requestType.set(type)"
                  />
                  {{ 'settings.rights.requests.types.' + type | translate }}
                </label>
              }
            </fieldset>
            <label class="field">
              <span>{{ 'settings.rights.requests.message' | translate }}</span>
              <textarea
                name="message"
                rows="3"
                maxlength="2000"
                [value]="requestMessage()"
                (input)="requestMessage.set(textOf($event))"
              ></textarea>
            </label>
            <ion-button erButton expand="block" type="submit" [disabled]="busy()">{{
              'settings.rights.requests.send' | translate
            }}</ion-button>
          </form>
          @if (requests().length) {
            <h3 class="subtitle">{{ 'settings.rights.requests.list' | translate }}</h3>
            <ul class="list">
              @for (request of requests(); track request.id) {
                <li class="item">
                  <span class="info">
                    <span class="name">{{
                      'settings.rights.requests.types.' + request.type | translate
                    }}</span>
                    <span class="meta"
                      >{{ date(request.createdAt) }} ·
                      {{ 'settings.rights.requests.status.' + request.status | translate }}</span
                    >
                  </span>
                </li>
              }
            </ul>
          }
        </section>

        <section aria-labelledby="delete-title" class="er-stack">
          <h2 class="er-section-title" id="delete-title">
            {{ 'settings.rights.delete.title' | translate }}
          </h2>
          <p>{{ 'settings.rights.delete.text' | translate }}</p>
          <ion-button erButton expand="block" [disabled]="busy()" (click)="deleteAccount()">{{
            'settings.rights.delete.button' | translate
          }}</ion-button>
        </section>
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }
    .list {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 30%);
    }
    .info {
      display: grid;
    }
    .name {
      font-weight: 700;
    }
    .meta {
      font-size: 0.9rem;
    }
    .item ion-button {
      flex-shrink: 0;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
      display: grid;
    }
    legend,
    .subtitle {
      margin: 0 0 0.25rem;
      font-weight: 700;
      font-size: 1rem;
    }
    .option {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 44px;
    }
    .option input {
      width: 1.25rem;
      height: 1.25rem;
      accent-color: #ffffff;
    }
    .field {
      display: grid;
      gap: 0.35rem;
      font-weight: 600;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.75rem;
      border: 0;
      border-radius: 12px;
      background: rgb(255 255 255 / 94%);
      color: var(--er-near-black);
      font: inherit;
      font-weight: 400;
    }
    textarea:focus-visible,
    .option input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
  `,
})
export class RightsPage implements OnInit {
  private readonly account = inject(AccountApi);
  private readonly legal = inject(LegalService);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  protected readonly consents = signal<ConsentStatus[]>([]);
  protected readonly requests = signal<DataRightsRequestView[]>([]);
  protected readonly requestTypes = Object.values(DataRightsRequestType);
  protected readonly requestType = signal<DataRightsRequestType>('OBJECTION');
  protected readonly requestMessage = signal('');
  protected readonly busy = signal(false);
  private readonly hasPassword = computed(() => this.auth.me()?.hasPassword ?? true);

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadConsents(), this.loadRequests()]);
  }

  private async loadConsents(): Promise<void> {
    try {
      this.consents.set((await this.account.consents()).consents);
    } catch {
      // Sense connexió.
    }
  }

  private async loadRequests(): Promise<void> {
    try {
      this.requests.set(await this.account.rightsRequests());
    } catch {
      // Sense connexió.
    }
  }

  protected textOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  protected date(iso: string): string {
    return new Date(iso).toLocaleDateString(this.i18n.intl(), { timeZone: 'Europe/Madrid' });
  }

  protected async download(format: 'json' | 'pdf'): Promise<void> {
    await this.run(async () => {
      const blob = await this.account.exportData(format);
      await saveFile(blob, `fisiorecuperacion-dades.${format}`);
      await this.notify(this.i18n.t('settings.rights.download.done'));
    });
  }

  protected async toggle(consent: ConsentStatus): Promise<void> {
    if (consent.granted && isRequiredConsent(consent.type)) {
      const alert = await this.alerts.create({
        header: this.i18n.t('settings.rights.consents.requiredTitle'),
        message: this.i18n.t('settings.rights.consents.required'),
        buttons: [
          { text: this.i18n.t('common.actions.cancel'), role: 'cancel' },
          { text: this.i18n.t('settings.rights.consents.confirmRevoke'), role: 'destructive' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'destructive') return;
    }
    await this.run(async () => {
      const decision = consent.granted
        ? [{ type: consent.type, granted: false }]
        : this.legal.decisions(
            { [consent.type]: true } as Partial<Record<ConsentType, boolean>>,
            await this.legal.current(),
          );
      this.consents.set((await this.account.updateConsents(decision)).consents);
      await this.auth.loadMe();
      await this.notify(this.i18n.t('settings.rights.consents.saved'));
    });
  }

  protected async sendRequest(): Promise<void> {
    await this.run(async () => {
      await this.account.createRightsRequest({
        type: this.requestType(),
        message: this.requestMessage().trim() || undefined,
      });
      this.requestMessage.set('');
      await this.loadRequests();
      await this.notify(this.i18n.t('settings.rights.requests.sent'));
    });
  }

  protected async deleteAccount(): Promise<void> {
    const withPassword = this.hasPassword();
    const alert = await this.alerts.create({
      header: this.i18n.t('settings.rights.delete.title'),
      message: withPassword
        ? this.i18n.t('settings.rights.delete.confirmPassword')
        : this.i18n.t('settings.rights.delete.confirmWord', { word: DELETE_CONFIRMATION_WORD }),
      inputs: [
        withPassword
          ? {
              name: 'value',
              type: 'password',
              placeholder: this.i18n.t('settings.rights.delete.password'),
              attributes: { 'aria-label': this.i18n.t('settings.rights.delete.password') },
            }
          : {
              name: 'value',
              type: 'text',
              placeholder: DELETE_CONFIRMATION_WORD,
              attributes: { 'aria-label': this.i18n.t('settings.rights.delete.word') },
            },
      ],
      buttons: [
        { text: this.i18n.t('common.actions.cancel'), role: 'cancel' },
        { text: this.i18n.t('settings.rights.delete.confirm'), role: 'destructive' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: { value?: string } }>();
    if (role !== 'destructive') return;
    const value = data?.values?.value ?? '';
    await this.run(async () => {
      try {
        await this.account.deleteAccount(
          withPassword ? { password: value } : { confirmation: value },
        );
      } catch (error) {
        if (apiErrorCode(error) === 'CONFLICT') {
          throw new Error(this.i18n.t('settings.rights.delete.wardsFirst'), { cause: error });
        }
        throw error;
      }
      // El servidor ja ha tancat la sessió: fora també les dades del dispositiu.
      await this.auth.logout();
      await this.router.navigateByUrl('/tabs/inici', { replaceUrl: true });
      await this.notify(this.i18n.t('settings.rights.delete.done'));
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.notify(
        error instanceof Error && !('status' in error) ? error.message : errorMessage(error),
        'danger',
      );
    } finally {
      this.busy.set(false);
    }
  }

  private async notify(message: string, color: 'dark' | 'danger' = 'dark'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3500, position: 'top', color });
    await toast.present();
  }
}
