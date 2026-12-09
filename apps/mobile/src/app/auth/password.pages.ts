import { HttpClient } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@e-rehab/shared';
import { IonButton, IonContent, IonInput, IonNote, IonRouterLink } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PasswordToggleComponent } from '../ui/password-toggle.component';

/** `/contrasenya-oblidada`: sempre la mateixa resposta, tant si l'email existeix com si no. */
@Component({
  selector: 'er-forgot-password',
  imports: [
    ReactiveFormsModule,
    IonContent,
    IonInput,
    IonButton,
    ScreenHeaderComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header
      [title]="'auth.forgot.title' | translate"
      [showProfile]="false"
      backHref="/login"
    />
    <ion-content class="ion-padding">
      <form class="er-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        @if (!sent()) {
          <p>{{ 'auth.forgot.intro' | translate }}</p>
          <ion-input
            [label]="'auth.fields.email' | translate"
            labelPlacement="stacked"
            fill="outline"
            type="email"
            autocomplete="email"
            formControlName="email"
          />
          <ion-button expand="block" type="submit" [disabled]="form.invalid || busy()">{{
            'auth.forgot.submit' | translate
          }}</ion-button>
        } @else {
          <p role="status">{{ 'auth.forgot.sent' | translate }}</p>
        }
      </form>
    </ion-content>
  `,
})
export class ForgotPasswordPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });
  protected readonly busy = signal(false);
  protected readonly sent = signal(false);

  protected async submit(): Promise<void> {
    if (this.form.invalid) return;
    this.busy.set(true);
    await firstValueFrom(
      this.http.post(`${this.api}/auth/password/forgot`, this.form.getRawValue()),
    ).catch(() => undefined);
    this.busy.set(false);
    this.sent.set(true);
  }
}

/** `/restablir-contrasenya?token=…`: contrasenya nova. Tanca totes les sessions obertes. */
@Component({
  selector: 'er-reset-password',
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
    TranslatePipe,
  ],
  template: `
    <er-screen-header
      [title]="'auth.reset.newPassword' | translate"
      [showProfile]="false"
      backHref="/login"
    />
    <ion-content class="ion-padding">
      @if (!done()) {
        <form class="er-form" [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <ion-input
            [label]="'auth.reset.newPassword' | translate"
            labelPlacement="stacked"
            fill="outline"
            type="password"
            autocomplete="new-password"
            [helperText]="'auth.passwordHint' | translate: { min: minPassword }"
            formControlName="password"
          >
            <er-password-toggle slot="end" />
          </ion-input>
          <ion-input
            [label]="'auth.reset.repeat' | translate"
            labelPlacement="stacked"
            fill="outline"
            type="password"
            autocomplete="new-password"
            formControlName="repeat"
          />
          @if (error()) {
            <ion-note color="danger" role="alert">{{ error() }}</ion-note>
          }
          <ion-button expand="block" type="submit" [disabled]="busy()">{{
            'auth.reset.submit' | translate
          }}</ion-button>
        </form>
      } @else {
        <div class="er-form" role="status">
          <p>{{ 'auth.reset.done' | translate }}</p>
          <ion-button expand="block" routerLink="/login">{{
            'auth.signIn' | translate
          }}</ion-button>
        </div>
      }
    </ion-content>
  `,
})
export class ResetPasswordPage {
  readonly token = input<string>('');

  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);
  protected readonly minPassword = PASSWORD_MIN_LENGTH;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(PASSWORD_MIN_LENGTH),
        Validators.maxLength(PASSWORD_MAX_LENGTH),
      ],
    ],
    repeat: [''],
  });
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    const { password, repeat } = this.form.getRawValue();
    if (this.form.controls.password.invalid) {
      this.error.set(this.i18n.t('auth.passwordTooShort', { min: PASSWORD_MIN_LENGTH }));
      return;
    }
    if (password !== repeat) {
      this.error.set(this.i18n.t('auth.reset.mismatch'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.http.post(`${this.api}/auth/password/reset`, { token: this.token(), password }),
      );
      this.done.set(true);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
