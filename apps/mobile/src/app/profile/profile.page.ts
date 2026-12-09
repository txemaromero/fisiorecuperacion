import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ALLOWED_MEDIA_TYPES, type MeResponse, PROFILE_LIMITS } from '@e-rehab/shared';
import {
  AlertController,
  IonButton,
  IonContent,
  IonInput,
  IonRouterLink,
  ToastController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { GoogleButtonComponent } from '../auth/google-button.component';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { NetworkStatus } from '../offline/network-status';
import { SyncQueue } from '../offline/sync-queue';
import { AccountApi } from '../settings/account.api';
import { ScreenHeaderComponent } from '../ui/screen-header.component';

/** Valor d'un camp del formulari (els `ion-input` numèrics donen números; els altres, text). */
type FieldValue = string | number | null | undefined;

const asText = (value: FieldValue) =>
  value === null || value === undefined ? '' : String(value).trim();
const asNumber = (value: FieldValue) =>
  asText(value) === '' ? null : Number(asText(value).replace(',', '.'));

/** Valors del formulari a enviar a `PATCH /me` (els camps buits esborren les dades opcionals). */
export function profileChanges(
  form: {
    fullName: FieldValue;
    birthDate: FieldValue;
    heightCm: FieldValue;
    weightKg: FieldValue;
    usualSport: FieldValue;
  },
  me: MeResponse,
): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  if (asText(form.fullName) !== me.user.fullName) changes['fullName'] = asText(form.fullName);
  const patient = me.patient;
  if (patient) {
    const birthDate = asText(form.birthDate);
    if (birthDate && birthDate !== patient.birthDate) changes['birthDate'] = birthDate;
    if (asNumber(form.heightCm) !== patient.heightCm) changes['heightCm'] = asNumber(form.heightCm);
    if (asNumber(form.weightKg) !== patient.weightKg) changes['weightKg'] = asNumber(form.weightKg);
    const sport = asText(form.usualSport) || null;
    if (sport !== patient.usualSport) changes['usualSport'] = sport;
  }
  return changes;
}

const range = (min: number, max: number) => [Validators.min(min), Validators.max(max)];

/**
 * Perfil (RF-12, ADR-053): foto, nom, email (es confirma des de l'adreça nova), data de
 * naixement, estatura, pes i esport habitual, amb «Guardar» i «Tancar la sessió». Sense sessió, els
 * botons per entrar. El fisioterapeuta veu aquestes dades a la fitxa.
 */
@Component({
  selector: 'er-profile',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonRouterLink,
    IonContent,
    IonButton,
    IonInput,
    ScreenHeaderComponent,
    GoogleButtonComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.profile.title' | translate" [showProfile]="false" />
    <ion-content class="ion-padding">
      <div class="er-form">
        @if (store.user(); as user) {
          <section class="identity" aria-labelledby="profile-name">
            @if (me()?.patient?.photoUrl; as photo) {
              <img
                class="photo"
                [src]="photo"
                [alt]="'settings.profile.photoAlt' | translate: { name: user.fullName }"
              />
            } @else {
              <span class="photo initials" aria-hidden="true">{{ initials() }}</span>
            }
            <h1 id="profile-name" data-testid="profile-name">{{ user.fullName }}</h1>
            @if (isPatient()) {
              <input
                #picker
                type="file"
                class="er-visually-hidden"
                accept="image/jpeg,image/png,image/webp"
                tabindex="-1"
                aria-hidden="true"
                data-testid="photo-input"
                (change)="pickPhoto($event)"
              />
              <div class="photo-actions">
                <ion-button
                  fill="outline"
                  size="small"
                  [disabled]="busy() || !network.online()"
                  (click)="picker.click()"
                  >{{
                    (me()?.patient?.photoUrl
                      ? 'settings.profile.changePhoto'
                      : 'settings.profile.addPhoto'
                    ) | translate
                  }}</ion-button
                >
                @if (me()?.patient?.photoUrl) {
                  <ion-button
                    fill="clear"
                    size="small"
                    [disabled]="busy() || !network.online()"
                    (click)="removePhoto()"
                    >{{ 'settings.profile.removePhoto' | translate }}</ion-button
                  >
                }
              </div>
            }
          </section>

          @if (!network.online()) {
            <p class="er-callout" role="status">{{ 'settings.profile.offline' | translate }}</p>
          }

          <form [formGroup]="form" (ngSubmit)="save()" class="er-form">
            <ion-input
              [label]="'settings.profile.name' | translate"
              labelPlacement="stacked"
              fill="outline"
              autocomplete="name"
              formControlName="fullName"
              [errorText]="'settings.profile.errors.name' | translate"
            />
            @if (isPatient()) {
              <ion-input
                [label]="'settings.profile.birthDate' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="date"
                autocomplete="bday"
                formControlName="birthDate"
              />
              <ion-input
                [label]="'settings.profile.height' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="number"
                inputmode="numeric"
                [min]="limits.heightCm.min"
                [max]="limits.heightCm.max"
                formControlName="heightCm"
                [errorText]="'settings.profile.errors.height' | translate"
              />
              <ion-input
                [label]="'settings.profile.weight' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="number"
                inputmode="decimal"
                step="0.1"
                [min]="limits.weightKg.min"
                [max]="limits.weightKg.max"
                formControlName="weightKg"
                [errorText]="'settings.profile.errors.weight' | translate"
              />
              <ion-input
                [label]="'settings.profile.sport' | translate"
                labelPlacement="stacked"
                fill="outline"
                [maxlength]="limits.usualSport.max"
                formControlName="usualSport"
              />
            }
            <ion-button
              expand="block"
              type="submit"
              [disabled]="busy() || form.invalid || !network.online()"
              >{{ 'settings.profile.save' | translate }}</ion-button
            >
          </form>

          <section class="er-form" aria-labelledby="email-title">
            <h2 id="email-title" class="subtitle">{{ 'settings.profile.email' | translate }}</h2>
            <p class="value">{{ user.email }}</p>
            @if (me()?.pendingEmail; as pending) {
              <p class="er-callout" role="status">
                {{ 'settings.profile.pendingEmail' | translate: { email: pending } }}
              </p>
              <ion-button fill="clear" [disabled]="busy()" (click)="cancelEmail()">{{
                'settings.profile.cancelEmail' | translate
              }}</ion-button>
            } @else {
              <form class="er-form" (submit)="$event.preventDefault(); changeEmail()">
                <ion-input
                  [label]="'settings.profile.newEmail' | translate"
                  labelPlacement="stacked"
                  fill="outline"
                  type="email"
                  inputmode="email"
                  autocomplete="email"
                  [formControl]="newEmail"
                  [errorText]="'settings.profile.errors.email' | translate"
                />
                <ion-button
                  expand="block"
                  fill="outline"
                  type="submit"
                  [disabled]="busy() || newEmail.invalid || !network.online()"
                  >{{ 'settings.profile.sendLink' | translate }}</ion-button
                >
              </form>
            }
          </section>

          @if (me()?.patient?.guardian; as guardian) {
            <p>
              <strong>{{ 'settings.profile.guardian' | translate }}:</strong>
              {{ guardian.fullName }}
            </p>
          }

          <ion-button expand="block" fill="outline" color="danger" (click)="logout()">{{
            'settings.profile.logout' | translate
          }}</ion-button>
        } @else {
          <p>{{ 'settings.profile.anonymous' | translate }}</p>
          <er-google-button [label]="'settings.profile.google' | translate" />
          <ion-button expand="block" routerLink="/login">{{
            'settings.profile.manual' | translate
          }}</ion-button>
          <ion-button expand="block" fill="outline" routerLink="/registre">{{
            'settings.profile.register' | translate
          }}</ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .identity {
      display: grid;
      justify-items: center;
      gap: 0.5rem;
    }
    .photo {
      width: 96px;
      height: 96px;
      border-radius: 50%;
      object-fit: cover;
    }
    .initials {
      display: grid;
      place-items: center;
      background: var(--ion-color-primary);
      color: #ffffff;
      font-size: 2rem;
      font-weight: 800;
    }
    h1 {
      margin: 0;
      font-size: 1.4rem;
      text-align: center;
    }
    .photo-actions {
      display: flex;
      gap: 0.5rem;
    }
    .subtitle {
      margin: 0;
      font-size: 1.1rem;
    }
    .value,
    p {
      margin: 0;
    }
  `,
})
export class ProfilePage {
  protected readonly store = inject(AuthStore);
  protected readonly network = inject(NetworkStatus);
  private readonly account = inject(AccountApi);
  private readonly queue = inject(SyncQueue);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);

  protected readonly limits = PROFILE_LIMITS;
  protected readonly me = this.store.me;
  protected readonly busy = signal(false);
  protected readonly isPatient = computed(() => this.store.user()?.role === 'PATIENT');
  protected readonly initials = computed(() =>
    (this.store.user()?.fullName ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]!.toUpperCase())
      .join(''),
  );

  protected readonly form = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(2),
        Validators.maxLength(PROFILE_LIMITS.fullName.max),
      ],
    }),
    birthDate: new FormControl('', { nonNullable: true }),
    heightCm: new FormControl('', {
      nonNullable: true,
      validators: range(PROFILE_LIMITS.heightCm.min, PROFILE_LIMITS.heightCm.max),
    }),
    weightKg: new FormControl('', {
      nonNullable: true,
      validators: range(PROFILE_LIMITS.weightKg.min, PROFILE_LIMITS.weightKg.max),
    }),
    usualSport: new FormControl('', { nonNullable: true }),
  });
  protected readonly newEmail = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email],
  });

  constructor() {
    // El formulari s'omple amb el que diu el servidor (i en tornar-lo a llegir després de desar).
    effect(() => {
      const me = this.me();
      if (!me) return;
      untracked(() => this.fill(me));
    });
  }

  private fill(me: MeResponse): void {
    this.form.reset({
      fullName: me.user.fullName,
      birthDate: me.patient?.birthDate ?? '',
      heightCm: me.patient?.heightCm?.toString() ?? '',
      weightKg: me.patient?.weightKg?.toString() ?? '',
      usualSport: me.patient?.usualSport ?? '',
    });
  }

  protected async save(): Promise<void> {
    const me = this.me();
    if (!me || this.form.invalid) return;
    const changes = profileChanges(this.form.getRawValue(), me);
    await this.run(async () => {
      if (Object.keys(changes).length) await this.account.update(changes);
      await this.store.loadMe();
      await this.notify(this.i18n.t('settings.profile.saved'));
    });
  }

  protected async pickPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!ALLOWED_MEDIA_TYPES.IMAGE.includes(file.type)) {
      await this.notify(this.i18n.t('common.errors.upload'), 'danger');
      return;
    }
    await this.run(async () => {
      await this.account.uploadPhoto(file);
      await this.store.loadMe();
      await this.notify(this.i18n.t('settings.profile.photoSaved'));
    });
  }

  protected async removePhoto(): Promise<void> {
    await this.run(async () => {
      await this.account.deletePhoto();
      await this.store.loadMe();
    });
  }

  protected async changeEmail(): Promise<void> {
    if (this.newEmail.invalid) return;
    await this.run(async () => {
      await this.account.changeEmail(this.newEmail.value.trim());
      this.newEmail.reset('');
      await this.store.loadMe();
      await this.notify(this.i18n.t('settings.profile.emailSent'));
    });
  }

  protected async cancelEmail(): Promise<void> {
    await this.run(async () => {
      await this.account.cancelEmailChange();
      await this.store.loadMe();
    });
  }

  /** Amb canvis a la cua sense enviar, s'avisa abans (es perdrien en esborrar les dades, ADR-045). */
  protected async logout(): Promise<void> {
    if (this.queue.count() > 0) {
      const alert = await this.alerts.create({
        header: this.i18n.t('settings.profile.logoutPending.title'),
        message: this.i18n.t('settings.profile.logoutPending.text'),
        buttons: [
          { text: this.i18n.t('common.actions.cancel'), role: 'cancel' },
          { text: this.i18n.t('settings.profile.logoutPending.confirm'), role: 'destructive' },
        ],
      });
      await alert.present();
      if ((await alert.onDidDismiss()).role !== 'destructive') return;
    }
    await this.store.logout();
    await this.router.navigateByUrl('/tabs/inici', { replaceUrl: true });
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
    const toast = await this.toasts.create({ message, duration: 3000, position: 'top', color });
    await toast.present();
  }
}
