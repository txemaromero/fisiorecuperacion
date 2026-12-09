import { HttpClient } from '@angular/common/http';
import { Component, inject, input, type OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
import { ScreenHeaderComponent } from '../ui/screen-header.component';

/** Destí de l'enllaç de confirmació del correu (`/verificar-email?token=…`). */
@Component({
  selector: 'er-verify-email',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    IonRouterLink,
    IonContent,
    IonButton,
    IonInput,
    IonNote,
    IonSpinner,
    ScreenHeaderComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header
      [title]="'auth.verify.title' | translate"
      [showProfile]="false"
      backHref="/login"
    />
    <ion-content class="ion-padding">
      <div class="er-form" role="status" aria-live="polite">
        @switch (state()) {
          @case ('verifying') {
            <ion-spinner [attr.aria-label]="'auth.verify.verifying' | translate" />
          }
          @case ('ok') {
            <h1>{{ 'auth.verify.okTitle' | translate }}</h1>
            <p>{{ 'auth.verify.okText' | translate }}</p>
            <ion-button expand="block" routerLink="/login">{{
              'auth.signIn' | translate
            }}</ion-button>
          }
          @case ('error') {
            <h1>{{ 'auth.verify.errorTitle' | translate }}</h1>
            <ion-note color="danger" role="alert">{{ error() }}</ion-note>
            <p>{{ 'auth.verify.errorText' | translate }}</p>
            <ion-input
              [label]="'auth.fields.email' | translate"
              labelPlacement="stacked"
              fill="outline"
              type="email"
              [formControl]="email"
            />
            <ion-button expand="block" (click)="resend()" [disabled]="email.invalid">{{
              'auth.verify.resend' | translate
            }}</ion-button>
            @if (resent()) {
              <p>{{ 'auth.verify.resent' | translate }}</p>
            }
          }
        }
      </div>
    </ion-content>
  `,
})
export class VerifyEmailPage implements OnInit {
  readonly token = input<string>('');

  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  protected readonly state = signal<'verifying' | 'ok' | 'error'>('verifying');
  protected readonly error = signal<string | null>(null);
  protected readonly resent = signal(false);
  protected readonly email = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email],
  });

  async ngOnInit(): Promise<void> {
    try {
      await firstValueFrom(
        this.http.post(`${this.api}/auth/verify-email`, { token: this.token() }),
      );
      this.state.set('ok');
    } catch (error) {
      this.error.set(errorMessage(error));
      this.state.set('error');
    }
  }

  protected async resend(): Promise<void> {
    await firstValueFrom(
      this.http.post(`${this.api}/auth/verify-email/resend`, { email: this.email.value }),
    ).catch(() => undefined);
    this.resent.set(true);
  }
}
