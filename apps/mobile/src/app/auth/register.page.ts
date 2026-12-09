import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  CONSENT_TYPES,
  type ConsentType,
  type GoogleCompleteResponse,
  type GoogleSignupResponse,
  MEDICAL_DISCLAIMER,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  requiresGuardian,
} from '@e-rehab/shared';
import { IonButton, IonContent, IonInput, IonNote, IonRouterLink } from '@ionic/angular';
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

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Cert si la data (AAAA-MM-DD) correspon a algú de menys de 16 anys (RF-LEG-2). */
export function isMinorBirthDate(value: string, now = new Date()): boolean {
  return DATE.test(value) && requiresGuardian(new Date(`${value}T00:00:00Z`), now);
}

/**
 * Registre (RF-02) en dos passos: dades personals i consentiments. Amb menys de 16 anys es demana
 * l'email del tutor, que és qui accepta els consentiments. També completa el registre iniciat amb Google.
 */
@Component({
  selector: 'er-register',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonRouterLink,
    IonContent,
    IonInput,
    PasswordToggleComponent,
    IonButton,
    IonNote,
    ScreenHeaderComponent,
    ConsentChecklistComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header
      [title]="'auth.register.title' | translate"
      [showProfile]="false"
      backHref="/login"
    />
    <ion-content class="ion-padding">
      @switch (step()) {
        @case ('data') {
          <form class="er-form" [formGroup]="form" (ngSubmit)="next()" novalidate>
            <p class="er-step">{{ 'auth.register.stepData' | translate }}</p>
            @if (google) {
              <p>
                {{ 'auth.register.googleAccount' | translate }}
                <strong>{{ google.email }}</strong>.
              </p>
            }
            <ion-input
              [label]="'auth.fields.fullName' | translate"
              labelPlacement="stacked"
              fill="outline"
              autocomplete="name"
              formControlName="fullName"
            />
            @if (!google) {
              <ion-input
                [label]="'auth.fields.email' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="email"
                inputmode="email"
                autocomplete="email"
                formControlName="email"
              />
            }
            <ion-input
              [label]="'auth.fields.birthDate' | translate"
              labelPlacement="stacked"
              fill="outline"
              type="date"
              autocomplete="bday"
              formControlName="birthDate"
            />
            @if (!google) {
              <ion-input
                [label]="'auth.fields.password' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="password"
                autocomplete="new-password"
                [helperText]="'auth.register.passwordHint' | translate: { min: minPassword }"
                formControlName="password"
              >
                <er-password-toggle slot="end" />
              </ion-input>
            }

            @if (minor()) {
              <div class="er-callout" role="note" data-testid="minor-notice">
                <p>{{ 'auth.register.minorNotice' | translate }}</p>
              </div>
              <ion-input
                [label]="'auth.register.guardianEmail' | translate"
                labelPlacement="stacked"
                fill="outline"
                type="email"
                inputmode="email"
                formControlName="guardianEmail"
              />
            }

            @if (error()) {
              <ion-note color="danger" role="alert">{{ error() }}</ion-note>
            }
            <ion-button expand="block" type="submit">{{
              'auth.register.continue' | translate
            }}</ion-button>
          </form>
        }
        @case ('consents') {
          <div class="er-form">
            <p class="er-step">{{ 'auth.register.stepConsents' | translate }}</p>
            @if (minor()) {
              <p>
                {{ 'auth.register.minorEmailTo' | translate }}
                <strong>{{ form.controls.guardianEmail.value }}</strong>.
                {{ 'auth.register.minorEmailNext' | translate }}
              </p>
            } @else {
              <p>{{ 'auth.register.consentsIntro' | translate }}</p>
              <er-consent-checklist [types]="consentTypes" [(value)]="consents" />
              <p class="er-disclaimer">{{ disclaimer() }}</p>
            }
            @if (error()) {
              <ion-note color="danger" role="alert">{{ error() }}</ion-note>
            }
            <ion-button
              expand="block"
              [disabled]="busy() || (!minor() && !canSubmit())"
              (click)="submit()"
            >
              {{ 'auth.register.submit' | translate }}
            </ion-button>
            <ion-button expand="block" fill="clear" (click)="step.set('data')">{{
              'common.actions.back' | translate
            }}</ion-button>
          </div>
        }
        @case ('done') {
          <div class="er-form" role="status">
            <h1>{{ 'auth.register.doneTitle' | translate }}</h1>
            <p>{{ 'auth.register.doneText' | translate }}</p>
            @if (minor()) {
              <p>{{ 'auth.register.doneGuardian' | translate }}</p>
            }
            <ion-button expand="block" routerLink="/login">{{
              'auth.register.goToLogin' | translate
            }}</ion-button>
          </div>
        }
        @case ('guardian-pending') {
          <div class="er-form" role="status">
            <h1>{{ 'auth.register.pendingTitle' | translate }}</h1>
            <p>{{ 'auth.register.pendingText' | translate }}</p>
            <ion-button expand="block" routerLink="/tabs/inici">{{
              'auth.register.ok' | translate
            }}</ion-button>
          </div>
        }
      }
    </ion-content>
  `,
})
export class RegisterPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly legal = inject(LegalService);
  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);

  /** Registre iniciat amb Google (ve de l'estat de la navegació). */
  protected readonly google: GoogleSignupResponse | null =
    ((this.router.currentNavigation()?.extras.state?.['google'] ??
      (history.state as { google?: unknown } | null)?.google) as
      GoogleSignupResponse | undefined) ?? null;

  protected readonly minPassword = PASSWORD_MIN_LENGTH;
  protected readonly consentTypes = CONSENT_TYPES;
  protected readonly disclaimer = computed(() => MEDICAL_DISCLAIMER[this.i18n.lang()]);

  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: [this.google?.fullName ?? '', [Validators.required, Validators.maxLength(120)]],
    email: [this.google?.email ?? '', [Validators.required, Validators.email]],
    birthDate: ['', [Validators.required, Validators.pattern(DATE)]],
    // Amb Google no hi ha contrasenya.
    password: [
      '',
      this.google
        ? []
        : [
            Validators.required,
            Validators.minLength(PASSWORD_MIN_LENGTH),
            Validators.maxLength(PASSWORD_MAX_LENGTH),
          ],
    ],
    guardianEmail: [''],
  });

  private readonly birthDate = toSignal(this.form.controls.birthDate.valueChanges, {
    initialValue: '',
  });
  readonly minor = computed(() => isMinorBirthDate(this.birthDate()));

  readonly step = signal<'data' | 'consents' | 'done' | 'guardian-pending'>('data');
  readonly consents = signal<Partial<Record<ConsentType, boolean>>>({});
  protected readonly canSubmit = computed(() => requiredAccepted(CONSENT_TYPES, this.consents()));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  next(): void {
    this.error.set(null);
    const { controls } = this.form;
    if (controls.fullName.invalid || controls.email.invalid || controls.birthDate.invalid) {
      this.error.set(this.i18n.t('auth.register.invalidData'));
      return;
    }
    if (controls.password.invalid) {
      this.error.set(this.i18n.t('auth.passwordTooShort', { min: PASSWORD_MIN_LENGTH }));
      return;
    }
    if (this.minor()) {
      const guardian = controls.guardianEmail.value.trim().toLowerCase();
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardian) ||
        guardian === controls.email.value.trim().toLowerCase()
      ) {
        this.error.set(this.i18n.t('auth.register.invalidGuardian'));
        return;
      }
    }
    this.step.set('consents');
  }

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const value = this.form.getRawValue();
      const consents = this.minor()
        ? []
        : this.legal.decisions(this.consents(), await this.legal.current());
      const common = {
        fullName: value.fullName,
        birthDate: value.birthDate,
        // L'idioma de la app: correus i avisos en el mateix idioma (ADR-052).
        locale: this.i18n.lang(),
        consents,
        ...(this.minor() && { guardianEmail: value.guardianEmail.trim() }),
      };

      if (this.google) {
        const res = await firstValueFrom(
          this.http.post<GoogleCompleteResponse>(`${this.api}/auth/google/complete`, {
            ...common,
            signupToken: this.google.signupToken,
          }),
        );
        if (res.kind === 'session') {
          await this.store.setSession(res);
          await this.router.navigateByUrl('/tabs/inici', { replaceUrl: true });
        } else {
          this.step.set('guardian-pending');
        }
        return;
      }

      await firstValueFrom(
        this.http.post(`${this.api}/auth/register`, {
          ...common,
          email: value.email,
          password: value.password,
        }),
      );
      this.step.set('done');
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
