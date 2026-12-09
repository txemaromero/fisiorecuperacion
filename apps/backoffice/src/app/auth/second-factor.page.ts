import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, type OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import type { TotpSetupResponse } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';

/**
 * Segon factor obligatori (ADR-018). La primera vegada: QR + codi per activar-lo i codis de
 * recuperació. Després: codi de l'app autenticadora o un codi de recuperació.
 */
@Component({
  selector: 'er-second-factor',
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  template: `
    <mat-card appearance="outlined" class="er-auth-card">
      @if (recoveryCodes(); as codes) {
        <mat-card-header>
          <mat-card-title>
            <h1>{{ 'auth.secondFactor.recoveryTitle' | translate }}</h1>
          </mat-card-title>
        </mat-card-header>
        <mat-card-content>
          <p>{{ 'auth.secondFactor.recoveryIntro' | translate }}</p>
          <ul class="codes" data-testid="recovery-codes">
            @for (code of codes; track code) {
              <li>
                <code>{{ code }}</code>
              </li>
            }
          </ul>
          <button mat-flat-button (click)="continue()">
            {{ 'auth.secondFactor.recoverySaved' | translate }}
          </button>
        </mat-card-content>
      } @else if (enrollment()) {
        <mat-card-header>
          <mat-card-title>
            <h1>{{ 'auth.secondFactor.enrollTitle' | translate }}</h1>
          </mat-card-title>
          <mat-card-subtitle>
            {{ 'auth.secondFactor.enrollSubtitle' | translate }}
          </mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          @if (setup(); as data) {
            <ol>
              <li>{{ 'auth.secondFactor.steps.app' | translate }}</li>
              <li>{{ 'auth.secondFactor.steps.scan' | translate }}</li>
              <li>{{ 'auth.secondFactor.steps.code' | translate }}</li>
            </ol>
            <img
              [src]="data.qrDataUrl"
              width="240"
              height="240"
              [alt]="'auth.secondFactor.qrAlt' | translate"
            />
            <p>
              {{ 'auth.secondFactor.key' | translate }}
              <code data-testid="totp-secret">{{ groupedSecret() }}</code>
            </p>
            <ng-container [ngTemplateOutlet]="codeForm" />
          } @else if (!error()) {
            <mat-spinner
              diameter="32"
              [attr.aria-label]="'auth.secondFactor.preparing' | translate"
            />
          }
        </mat-card-content>
      } @else {
        <mat-card-header>
          <mat-card-title>
            <h1>{{ 'auth.secondFactor.title' | translate }}</h1>
          </mat-card-title>
        </mat-card-header>
        <mat-card-content>
          @if (useRecovery()) {
            <form (submit)="onSubmit($event)" novalidate>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'auth.secondFactor.recoveryCode' | translate }}</mat-label>
                <input matInput autocomplete="off" [formControl]="recovery" />
              </mat-form-field>
              @if (error()) {
                <p class="er-error" role="alert">{{ error() }}</p>
              }
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ 'auth.secondFactor.enter' | translate }}
              </button>
              <button mat-button type="button" (click)="useRecovery.set(false)">
                {{ 'auth.secondFactor.useApp' | translate }}
              </button>
            </form>
          } @else {
            <p>{{ 'auth.secondFactor.codePrompt' | translate }}</p>
            <ng-container [ngTemplateOutlet]="codeForm" />
            <button mat-button type="button" (click)="useRecovery.set(true)">
              {{ 'auth.secondFactor.noPhone' | translate }}
            </button>
          }
        </mat-card-content>
      }
    </mat-card>

    <ng-template #codeForm>
      <form (submit)="onSubmit($event)" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'auth.secondFactor.code' | translate }}</mat-label>
          <input
            matInput
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="7"
            [formControl]="code"
          />
        </mat-form-field>
        @if (error()) {
          <p class="er-error" role="alert">{{ error() }}</p>
        }
        <button mat-flat-button type="submit" [disabled]="busy() || code.invalid">
          {{ 'auth.secondFactor.verify' | translate }}
        </button>
      </form>
    </ng-template>
  `,
  styles: `
    img {
      display: block;
      margin: 1rem auto;
      background: #fff;
    }
    .codes {
      columns: 2;
      padding-left: 1.25rem;
      font-size: 1.1rem;
    }
  `,
})
export class SecondFactorPage implements OnInit {
  readonly redirect = input<string>('');

  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);

  protected readonly enrollment = computed(
    () => this.store.challenge()?.enrollmentRequired ?? false,
  );
  protected readonly setup = signal<TotpSetupResponse | null>(null);
  protected readonly recoveryCodes = signal<string[] | null>(null);
  protected readonly useRecovery = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly groupedSecret = computed(
    () =>
      this.setup()
        ?.secret.match(/.{1,4}/g)
        ?.join(' ') ?? '',
  );

  protected readonly code = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/^\s*\d{3}\s?\d{3}\s*$/)],
  });
  protected readonly recovery = new FormControl('', { nonNullable: true });

  async ngOnInit(): Promise<void> {
    if (!this.enrollment()) return;
    try {
      this.setup.set(await this.store.setupTotp());
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    void this.submit();
  }

  protected async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      if (this.enrollment()) {
        this.recoveryCodes.set(await this.store.enableTotp(this.code.value));
      } else {
        await this.store.verifyTotp(
          this.useRecovery() ? { recoveryCode: this.recovery.value } : { code: this.code.value },
        );
        await this.continue();
      }
    } catch (error) {
      this.error.set(errorMessage(error));
      this.code.reset();
    } finally {
      this.busy.set(false);
    }
  }

  protected async continue(): Promise<void> {
    await this.router.navigateByUrl(this.redirect() || this.store.homeUrl(), { replaceUrl: true });
  }
}
