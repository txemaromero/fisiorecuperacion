import { Component, inject, input, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonRouterLink, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthStore } from '../core/auth/auth.store';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { AccountApi } from './account.api';

/** Destí de l'enllaç del correu de canvi d'email (RF-12, ADR-053). */
@Component({
  selector: 'er-confirm-email',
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
    <er-screen-header [title]="'settings.confirmEmail.title' | translate" backHref="/perfil" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack" role="status">
        @switch (state()) {
          @case ('checking') {
            <ion-spinner name="crescent" />
            <p>{{ 'settings.confirmEmail.checking' | translate }}</p>
          }
          @case ('done') {
            <p>{{ 'settings.confirmEmail.done' | translate: { email: email() } }}</p>
          }
          @default {
            <p>{{ 'settings.confirmEmail.error' | translate }}</p>
          }
        }
        @if (state() !== 'checking') {
          <ion-button erButton expand="block" routerLink="/perfil">{{
            'settings.confirmEmail.goProfile' | translate
          }}</ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
      text-align: center;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class ConfirmEmailPage implements OnInit {
  /** `?token=` de l'enllaç. */
  readonly token = input<string>('');

  private readonly account = inject(AccountApi);
  private readonly auth = inject(AuthStore);
  protected readonly state = signal<'checking' | 'done' | 'error'>('checking');
  protected readonly email = signal('');

  async ngOnInit(): Promise<void> {
    try {
      const { email } = await this.account.confirmEmailChange(this.token());
      this.email.set(email);
      this.state.set('done');
      if (this.auth.user()) await this.auth.loadMe();
    } catch {
      this.state.set('error');
    }
  }
}
