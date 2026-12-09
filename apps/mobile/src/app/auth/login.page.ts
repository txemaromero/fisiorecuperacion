import { HttpClient } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { type ApiErrorCode } from '@e-rehab/shared';
import { IonButton, IonContent, IonInput, IonNote, IonRouterLink } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { apiErrorCode, errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PasswordToggleComponent } from '../ui/password-toggle.component';
import { GoogleButtonComponent } from './google-button.component';

@Component({
  selector: 'er-login',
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
    GoogleButtonComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'auth.signIn' | translate" [showProfile]="false" />
    <ion-content class="ion-padding">
      <form class="er-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <ion-input
          [label]="'auth.fields.email' | translate"
          labelPlacement="stacked"
          fill="outline"
          type="email"
          inputmode="email"
          autocomplete="email"
          formControlName="email"
        />
        <ion-input
          [label]="'auth.fields.password' | translate"
          labelPlacement="stacked"
          fill="outline"
          type="password"
          autocomplete="current-password"
          formControlName="password"
        >
          <er-password-toggle slot="end" />
        </ion-input>

        @if (error()) {
          <ion-note color="danger" role="alert">{{ error() }}</ion-note>
        }
        @if (errorCode() === 'EMAIL_NOT_VERIFIED') {
          <ion-button fill="clear" (click)="resend()">{{
            'auth.login.resend' | translate
          }}</ion-button>
        }
        @if (resent()) {
          <ion-note role="status">{{ 'auth.login.resent' | translate }}</ion-note>
        }

        <ion-button expand="block" type="submit" [disabled]="busy()">{{
          'auth.signIn' | translate
        }}</ion-button>
        <a class="er-link" routerLink="/contrasenya-oblidada">{{
          'auth.login.forgot' | translate
        }}</a>
      </form>

      <div class="er-form">
        <er-google-button
          [label]="'auth.signInWithGmail' | translate"
          [redirect]="redirect() || '/tabs/inici'"
        />
        <ion-button expand="block" fill="outline" routerLink="/registre">{{
          'auth.createAccount' | translate
        }}</ion-button>
      </div>
    </ion-content>
  `,
})
export class LoginPage {
  /** Ruta on tornar després d'entrar (query param `redirect`). */
  readonly redirect = input<string>('');

  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly errorCode = signal<ApiErrorCode | null>(null);
  protected readonly resent = signal(false);

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.error.set(this.i18n.t('auth.login.missing'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.errorCode.set(null);
    this.resent.set(false);
    try {
      const { email, password } = this.form.getRawValue();
      const res = await this.store.login(email, password);
      if (res.kind === 'mfa') {
        this.error.set(this.i18n.t('auth.professionalAccount'));
        return;
      }
      await this.router.navigateByUrl(this.redirect() || '/tabs/inici', { replaceUrl: true });
    } catch (error) {
      this.errorCode.set(apiErrorCode(error));
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async resend(): Promise<void> {
    await firstValueFrom(
      this.http.post(`${this.api}/auth/verify-email/resend`, {
        email: this.form.controls.email.value,
      }),
    ).catch(() => undefined);
    this.resent.set(true);
  }
}
