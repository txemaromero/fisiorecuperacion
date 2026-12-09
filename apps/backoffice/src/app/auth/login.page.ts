import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { AuthStore, NotProfessionalError } from '../core/auth/auth.store';
import { ApiStatusComponent } from '../home/api-status.component';
import { I18n } from '../i18n/i18n.service';

@Component({
  selector: 'er-login',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    TranslatePipe,
    ApiStatusComponent,
  ],
  template: `
    <mat-card appearance="outlined" class="er-auth-card">
      <mat-card-header>
        <mat-card-title
          ><h1>{{ 'auth.login.title' | translate }}</h1></mat-card-title
        >
        <mat-card-subtitle>{{ 'auth.login.subtitle' | translate }}</mat-card-subtitle>
      </mat-card-header>
      <mat-card-content>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <mat-form-field appearance="outline">
            <mat-label>{{ 'auth.fields.email' | translate }}</mat-label>
            <input matInput type="email" autocomplete="username" formControlName="email" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>{{ 'auth.fields.password' | translate }}</mat-label>
            <input
              matInput
              type="password"
              autocomplete="current-password"
              formControlName="password"
            />
          </mat-form-field>
          @if (error()) {
            <p class="er-error" role="alert">{{ error() }}</p>
          }
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ 'auth.login.submit' | translate }}
          </button>
          <a mat-button routerLink="/contrasenya-oblidada">{{ 'auth.login.forgot' | translate }}</a>
        </form>
      </mat-card-content>
    </mat-card>
    <er-api-status />
  `,
})
export class LoginPage {
  readonly redirect = input<string>('');

  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.error.set(this.i18n.t('auth.login.missing'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      await this.store.login(email, password);
      await this.router.navigate(['/login/segon-factor'], {
        queryParams: this.redirect() ? { redirect: this.redirect() } : {},
      });
    } catch (error) {
      this.error.set(
        error instanceof NotProfessionalError
          ? this.i18n.t('auth.login.notProfessional')
          : errorMessage(error),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
