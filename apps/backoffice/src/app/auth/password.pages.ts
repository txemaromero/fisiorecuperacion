import { HttpClient } from '@angular/common/http';
import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';

const MATERIAL = [
  ReactiveFormsModule,
  RouterLink,
  MatCardModule,
  MatFormFieldModule,
  MatInputModule,
  MatButtonModule,
  TranslatePipe,
];

@Component({
  selector: 'er-forgot-password',
  imports: MATERIAL,
  template: `
    <mat-card appearance="outlined" class="er-auth-card">
      <mat-card-header>
        <mat-card-title
          ><h1>{{ 'auth.forgot.title' | translate }}</h1></mat-card-title
        >
      </mat-card-header>
      <mat-card-content>
        @if (!sent()) {
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <p>{{ 'auth.forgot.intro' | translate }}</p>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.fields.email' | translate }}</mat-label>
              <input matInput type="email" autocomplete="username" formControlName="email" />
            </mat-form-field>
            <button mat-flat-button type="submit" [disabled]="form.invalid">
              {{ 'auth.forgot.submit' | translate }}
            </button>
          </form>
        } @else {
          <p role="status">{{ 'auth.forgot.sent' | translate }}</p>
          <a mat-button routerLink="/login">{{ 'auth.forgot.backToLogin' | translate }}</a>
        }
      </mat-card-content>
    </mat-card>
  `,
})
export class ForgotPasswordPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });
  protected readonly sent = signal(false);

  protected async submit(): Promise<void> {
    await firstValueFrom(
      this.http.post(`${this.api}/auth/password/forgot`, this.form.getRawValue()),
    ).catch(() => undefined);
    this.sent.set(true);
  }
}

@Component({
  selector: 'er-reset-password',
  imports: MATERIAL,
  template: `
    <mat-card appearance="outlined" class="er-auth-card">
      <mat-card-header>
        <mat-card-title
          ><h1>{{ 'auth.reset.title' | translate }}</h1></mat-card-title
        >
      </mat-card-header>
      <mat-card-content>
        @if (!done()) {
          <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.newPassword' | translate }}</mat-label>
              <input
                matInput
                type="password"
                autocomplete="new-password"
                formControlName="password"
              />
              <mat-hint>{{ 'auth.reset.hint' | translate: { min: minPassword } }}</mat-hint>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'auth.reset.repeat' | translate }}</mat-label>
              <input
                matInput
                type="password"
                autocomplete="new-password"
                formControlName="repeat"
              />
            </mat-form-field>
            @if (error()) {
              <p class="er-error" role="alert">{{ error() }}</p>
            }
            <button mat-flat-button type="submit">{{ 'auth.reset.submit' | translate }}</button>
          </form>
        } @else {
          <p role="status">{{ 'auth.reset.done' | translate }}</p>
          <a mat-flat-button routerLink="/login">{{ 'auth.reset.signIn' | translate }}</a>
        }
      </mat-card-content>
    </mat-card>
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
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    const { password, repeat } = this.form.getRawValue();
    if (this.form.controls.password.invalid) {
      this.error.set(this.i18n.t('auth.reset.tooShort', { min: PASSWORD_MIN_LENGTH }));
      return;
    }
    if (password !== repeat) {
      this.error.set(this.i18n.t('auth.reset.mismatch'));
      return;
    }
    try {
      await firstValueFrom(
        this.http.post(`${this.api}/auth/password/reset`, { token: this.token(), password }),
      );
      this.done.set(true);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
