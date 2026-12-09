import { Component, computed, inject, input, type OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  calculateAge,
  type ConsentType,
  type MeSummary,
  TELECONSULTATION_STATUS_LABELS,
  type TeleconsultationView,
  type WardSummary,
} from '@e-rehab/shared';
import {
  AlertController,
  IonButton,
  IonContent,
  IonRouterLink,
  IonSpinner,
  ToastController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { saveFile } from '../core/native';
import { I18n } from '../i18n/i18n.service';
import { LegalService } from '../legal/legal.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { AccountApi } from './account.api';

/** «Els meus menors» (RF-LEG-2, ADR-058): els menors a càrrec del tutor. */
@Component({
  selector: 'er-settings-wards',
  imports: [
    IonContent,
    IonButton,
    IonSpinner,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.wards.title' | translate" backHref="/tabs/configuracio" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <p>{{ 'settings.wards.intro' | translate }}</p>
        @if (wards() === null) {
          <ion-spinner name="crescent" [attr.aria-label]="'common.actions.loading' | translate" />
        } @else {
          @for (ward of wards(); track ward.id) {
            <article class="card" [attr.aria-labelledby]="'ward-' + ward.id">
              <h2 class="card-title" [id]="'ward-' + ward.id">{{ ward.fullName }}</h2>
              <p>{{ 'settings.wards.age' | translate: { years: age(ward) } }}</p>
              @if (ward.pendingConsents?.length) {
                <p class="pending">{{ 'settings.wards.pending' | translate }}</p>
              }
              <ion-button
                erButton
                expand="block"
                [routerLink]="['/configuracio/menors', ward.id]"
                >{{ 'settings.wards.open' | translate: { name: ward.fullName } }}</ion-button
              >
            </article>
          } @empty {
            <p>{{ 'settings.wards.empty' | translate }}</p>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
    }
    .card {
      display: grid;
      gap: 0.5rem;
      padding: 1rem;
      border-radius: 16px;
      background: rgb(11 18 32 / 35%);
    }
    .card-title {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 800;
    }
    .pending {
      font-weight: 700;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class WardsPage implements OnInit {
  private readonly account = inject(AccountApi);
  protected readonly wards = signal<WardSummary[] | null>(null);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /** Ionic conserva la pàgina: en tornar-hi, es refà la llista. */
  ionViewWillEnter(): void {
    if (this.wards() !== null) void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.wards.set(await this.account.wards());
    } catch {
      this.wards.set([]);
    }
  }

  protected age(ward: WardSummary): number {
    return calculateAge(new Date(`${ward.birthDate}T00:00:00Z`));
  }
}

/** Un menor a càrrec: textos pendents, activitat, tele-consultes, xat, dades i supressió. */
@Component({
  selector: 'er-settings-ward',
  imports: [
    IonContent,
    IonButton,
    IonSpinner,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="ward()?.fullName ?? ''" backHref="/configuracio/menors" />
    <ion-content class="er-brand-bg ion-padding">
      @if (ward(); as current) {
        <div class="er-stack">
          @if (pending().length) {
            <section aria-labelledby="pending-title" class="card">
              <h2 class="card-title" id="pending-title">
                {{ 'settings.wards.consentsTitle' | translate }}
              </h2>
              <p>{{ 'settings.wards.consentsText' | translate: { name: current.fullName } }}</p>
              <ul>
                @for (type of pending(); track type) {
                  <li>{{ 'settings.rights.consents.types.' + type | translate }}</li>
                }
              </ul>
              <ion-button erButton expand="block" [disabled]="busy()" (click)="acceptPending()">{{
                'settings.wards.accept' | translate
              }}</ion-button>
            </section>
          }

          <section aria-labelledby="activity-title" class="card">
            <h2 class="card-title" id="activity-title">
              {{ 'settings.wards.activityTitle' | translate }}
            </h2>
            @if (summary(); as data) {
              <h3 class="subtitle">{{ 'settings.wards.today' | translate }}</h3>
              @for (session of data.today; track session.id) {
                <p>
                  {{ session.localTime }} · {{ session.treatment.name }} ·
                  {{ 'settings.wards.sessionStatus.' + session.status | translate }}
                </p>
              } @empty {
                <p>{{ 'settings.wards.noToday' | translate }}</p>
              }
              @if (data.next; as next) {
                <p>
                  {{
                    'settings.wards.next'
                      | translate: { date: longDate(next.localDate), time: next.localTime }
                  }}
                </p>
              }
              @for (plan of data.plans; track plan.id) {
                <p>
                  {{
                    'settings.wards.progress'
                      | translate: { done: plan.progress.done, total: plan.progress.total }
                  }}
                </p>
              } @empty {
                <p>{{ 'settings.wards.noPlan' | translate }}</p>
              }
            } @else {
              <ion-spinner
                name="crescent"
                [attr.aria-label]="'common.actions.loading' | translate"
              />
            }
          </section>

          <section aria-labelledby="tele-title" class="card">
            <h2 class="card-title" id="tele-title">{{ 'settings.wards.teleTitle' | translate }}</h2>
            @for (tele of teleconsultations(); track tele.id) {
              <p>
                {{
                  tele.localDate ? longDate(tele.localDate) + ' · ' + tele.localTime + ' · ' : ''
                }}
                {{ teleStatus(tele) }}
              </p>
            } @empty {
              <p>{{ 'settings.wards.noTele' | translate }}</p>
            }
          </section>

          <ion-button erButton expand="block" routerLink="/tabs/xat">{{
            'settings.wards.chat' | translate
          }}</ion-button>

          <section aria-labelledby="export-title" class="er-stack">
            <h2 class="er-section-title" id="export-title">
              {{ 'settings.wards.exportTitle' | translate }}
            </h2>
            <div class="pair">
              <ion-button erButton [disabled]="busy()" (click)="download('json')">{{
                'settings.rights.download.json' | translate
              }}</ion-button>
              <ion-button erButton [disabled]="busy()" (click)="download('pdf')">{{
                'settings.rights.download.pdf' | translate
              }}</ion-button>
            </div>
          </section>

          <section aria-labelledby="delete-ward-title" class="er-stack">
            <h2 class="er-section-title" id="delete-ward-title">
              {{ 'settings.wards.deleteTitle' | translate }}
            </h2>
            <p>{{ 'settings.wards.deleteText' | translate: { name: current.fullName } }}</p>
            <ion-button erButton expand="block" [disabled]="busy()" (click)="deleteWard()">{{
              'settings.rights.delete.button' | translate
            }}</ion-button>
          </section>
        </div>
      } @else {
        <ion-spinner name="crescent" [attr.aria-label]="'common.actions.loading' | translate" />
      }
    </ion-content>
  `,
  styles: `
    p,
    ul {
      margin: 0;
    }
    .card {
      display: grid;
      gap: 0.5rem;
      padding: 1rem;
      border-radius: 16px;
      background: rgb(11 18 32 / 35%);
    }
    .card-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
    }
    .subtitle {
      margin: 0;
      font-size: 1rem;
      font-weight: 700;
    }
    .pair {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }
    ion-spinner {
      display: block;
      margin: 0 auto;
      color: #ffffff;
    }
  `,
})
export class WardPage implements OnInit {
  /** Id del menor (paràmetre de la ruta). */
  readonly id = input.required<string>();

  private readonly account = inject(AccountApi);
  private readonly legal = inject(LegalService);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);

  protected readonly ward = signal<WardSummary | null>(null);
  protected readonly summary = signal<MeSummary | null>(null);
  protected readonly teleconsultations = signal<TeleconsultationView[]>([]);
  protected readonly pending = computed<ConsentType[]>(() => this.ward()?.pendingConsents ?? []);
  protected readonly busy = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      const wards = await this.account.wards();
      this.ward.set(wards.find((w) => w.id === this.id()) ?? null);
      if (!this.ward()) {
        await this.router.navigateByUrl('/configuracio/menors', { replaceUrl: true });
        return;
      }
      const [summary, teles] = await Promise.all([
        this.account.wardSummary(this.id()),
        this.account.wardTeleconsultations(this.id()),
      ]);
      this.summary.set(summary);
      this.teleconsultations.set(teles);
    } catch (error) {
      await this.notify(errorMessage(error), 'danger');
    }
  }

  protected longDate(localDate: string): string {
    return this.i18n.longDate(localDate);
  }

  protected teleStatus(tele: TeleconsultationView): string {
    return TELECONSULTATION_STATUS_LABELS[this.i18n.lang()][tele.status];
  }

  protected async acceptPending(): Promise<void> {
    await this.run(async () => {
      const accepted = Object.fromEntries(this.pending().map((type) => [type, true]));
      const decisions = this.legal.decisions(accepted, await this.legal.current());
      const response = await this.account.updateWardConsents(this.id(), decisions);
      this.ward.update((ward) => ward && { ...ward, pendingConsents: response.pending });
      await this.notify(this.i18n.t('settings.wards.accepted'));
    });
  }

  protected async download(format: 'json' | 'pdf'): Promise<void> {
    await this.run(async () => {
      await saveFile(
        await this.account.exportData(format, this.id()),
        `fisiorecuperacion-dades.${format}`,
      );
      await this.notify(this.i18n.t('settings.rights.download.done'));
    });
  }

  protected async deleteWard(): Promise<void> {
    const alert = await this.alerts.create({
      header: this.i18n.t('settings.wards.deleteTitle'),
      message: this.i18n.t('settings.rights.delete.confirmPassword'),
      inputs: [
        {
          name: 'value',
          type: 'password',
          placeholder: this.i18n.t('settings.rights.delete.password'),
          attributes: { 'aria-label': this.i18n.t('settings.rights.delete.password') },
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
    await this.run(async () => {
      await this.account.deleteWard(this.id(), { password: data?.values?.value ?? '' });
      await this.router.navigateByUrl('/configuracio/menors', { replaceUrl: true });
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.notify(errorMessage(error), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  private async notify(message: string, color: 'dark' | 'danger' = 'dark'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3500, position: 'top', color });
    await toast.present();
  }
}
