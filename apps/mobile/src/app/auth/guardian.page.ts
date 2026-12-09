import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, type OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CONSENT_TYPES,
  type ConsentType,
  type GuardianAcceptResponse,
  type GuardianInvitationPreview,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@e-rehab/shared';
import {
  IonButton,
  IonContent,
  IonInput,
  IonNote,
  IonRouterLink,
  IonSpinner,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { ConsentChecklistComponent, requiredAccepted } from '../legal/consent-checklist.component';
import { LegalService } from '../legal/legal.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PasswordToggleComponent } from '../ui/password-toggle.component';

/**
 * Destí de la invitació al tutor (`/tutor?token=…`, RF-LEG-2): el tutor crea el seu compte (o inicia
 * sessió amb el que ja té) i accepta els consentiments en nom del menor.
 */
@Component({
  selector: 'er-guardian',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonRouterLink,
    IonContent,
    IonInput,
    PasswordToggleComponent,
    IonButton,
    IonNote,
    IonSpinner,
    ScreenHeaderComponent,
    ConsentChecklistComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header
      [title]="'auth.guardian.title' | translate"
      [showProfile]="false"
      backHref="/tabs/inici"
    />
    <ion-content class="ion-padding">
      <div class="er-form">
        @if (loading()) {
          <ion-spinner [attr.aria-label]="'auth.guardian.loading' | translate" />
        } @else if (done(); as result) {
          <div role="status">
            <h1>{{ 'auth.guardian.thanks' | translate }}</h1>
            @if (result.minorActive) {
              <p>{{ 'auth.guardian.minorActive' | translate: { name: preview()?.minorName } }}</p>
            } @else {
              <p>{{ 'auth.guardian.minorPending' | translate: { name: preview()?.minorName } }}</p>
            }
            <ion-button expand="block" routerLink="/tabs/inici">{{
              'auth.guardian.goHome' | translate
            }}</ion-button>
          </div>
        } @else if (preview(); as invitation) {
          <p>
            <strong>{{ invitation.minorName }}</strong>
            {{ 'auth.guardian.intro' | translate }}
          </p>

          @if (invitation.guardianHasAccount && !loggedInAsGuardian()) {
            <p>
              {{ 'auth.guardian.hasAccount' | translate }}
              <strong>{{ invitation.guardianEmail }}</strong>.
              {{ 'auth.guardian.signInToContinue' | translate }}
            </p>
            <ion-button
              expand="block"
              routerLink="/login"
              [queryParams]="{ redirect: returnUrl() }"
            >
              {{ 'auth.signIn' | translate }}
            </ion-button>
          } @else {
            @if (!invitation.guardianHasAccount) {
              <form [formGroup]="account" class="er-form" novalidate>
                <p>
                  {{ 'auth.guardian.createAccount' | translate }}
                  <strong>{{ invitation.guardianEmail }}</strong>.
                </p>
                <ion-input
                  [label]="'auth.guardian.fullName' | translate"
                  labelPlacement="stacked"
                  fill="outline"
                  autocomplete="name"
                  formControlName="fullName"
                />
                <ion-input
                  [label]="'auth.fields.password' | translate"
                  labelPlacement="stacked"
                  fill="outline"
                  type="password"
                  autocomplete="new-password"
                  [helperText]="'auth.passwordHint' | translate: { min: minPassword }"
                  formControlName="password"
                >
                  <er-password-toggle slot="end" />
                </ion-input>
              </form>
            }
            <h2>{{ 'auth.guardian.consentsFor' | translate: { name: invitation.minorName } }}</h2>
            <er-consent-checklist
              [types]="consentTypes"
              [onBehalfOf]="invitation.minorName"
              [(value)]="consents"
            />
            @if (error()) {
              <ion-note color="danger" role="alert">{{ error() }}</ion-note>
            }
            <ion-button expand="block" [disabled]="busy() || !canSubmit()" (click)="accept()">
              {{ 'auth.guardian.submit' | translate }}
            </ion-button>
          }
        } @else {
          <ion-note color="danger" role="alert">{{ error() }}</ion-note>
        }
      </div>
    </ion-content>
  `,
})
export class GuardianPage implements OnInit {
  readonly token = input<string>('');

  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly legal = inject(LegalService);
  private readonly store = inject(AuthStore);
  private readonly i18n = inject(I18n);

  protected readonly minPassword = PASSWORD_MIN_LENGTH;
  protected readonly consentTypes = CONSENT_TYPES;
  protected readonly loading = signal(true);
  protected readonly preview = signal<GuardianInvitationPreview | null>(null);
  protected readonly done = signal<GuardianAcceptResponse | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  readonly consents = signal<Partial<Record<ConsentType, boolean>>>({});

  protected readonly account = inject(FormBuilder).nonNullable.group({
    fullName: ['', [Validators.required, Validators.maxLength(120)]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(PASSWORD_MIN_LENGTH),
        Validators.maxLength(PASSWORD_MAX_LENGTH),
      ],
    ],
  });

  protected readonly loggedInAsGuardian = computed(
    () => this.store.user()?.email === this.preview()?.guardianEmail,
  );
  protected readonly returnUrl = computed(() => `/tutor?token=${encodeURIComponent(this.token())}`);
  protected readonly canSubmit = computed(() => requiredAccepted(CONSENT_TYPES, this.consents()));

  async ngOnInit(): Promise<void> {
    await this.store.restore();
    try {
      this.preview.set(
        await firstValueFrom(
          this.http.get<GuardianInvitationPreview>(
            `${this.api}/guardian/invitations/${encodeURIComponent(this.token())}`,
          ),
        ),
      );
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  protected async accept(): Promise<void> {
    const invitation = this.preview();
    if (!invitation) return;
    if (!invitation.guardianHasAccount && this.account.invalid) {
      this.error.set(this.i18n.t('auth.guardian.invalid', { min: PASSWORD_MIN_LENGTH }));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const consents = this.legal.decisions(this.consents(), await this.legal.current());
      const res = await firstValueFrom(
        this.http.post<GuardianAcceptResponse>(
          `${this.api}/guardian/invitations/${encodeURIComponent(this.token())}/accept`,
          { consents, ...(!invitation.guardianHasAccount && this.account.getRawValue()) },
        ),
      );
      if (res.session) await this.store.setSession(res.session);
      this.done.set(res);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
