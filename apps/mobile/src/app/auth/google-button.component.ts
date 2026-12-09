import { HttpClient } from '@angular/common/http';
import {
  Component,
  effect,
  type ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { GoogleLoginResponse, Locale } from '@e-rehab/shared';
import { IonButton, IonNote } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { GoogleSignInService } from './google-sign-in.service';

/**
 * "Continuar amb Google". En prémer-lo es carrega Google i es mostra el seu botó oficial; amb l'ID token,
 * l'API obre la sessió o demana completar el registre (data de naixement i consentiments).
 */
@Component({
  selector: 'er-google-button',
  imports: [IonButton, IonNote, TranslatePipe],
  template: `
    @if (google.clientId()) {
      @if (!shown()) {
        <ion-button expand="block" fill="outline" (click)="show()">{{
          label() ?? ('auth.google.continue' | translate)
        }}</ion-button>
      } @else {
        <p class="hint">{{ 'auth.google.hint' | translate }}</p>
      }
      <div #container class="gis"></div>
      @if (error()) {
        <ion-note color="danger" role="alert">{{ error() }}</ion-note>
      }
    }
  `,
  styles: `
    .gis {
      display: flex;
      justify-content: center;
      min-height: 0;
    }
    .hint {
      text-align: center;
    }
  `,
})
export class GoogleButtonComponent {
  /** Text del botó (per defecte, «Continuar amb Google» en l'idioma de la app). */
  readonly label = input<string | null>(null);
  readonly redirect = input('/tabs/inici');

  protected readonly google = inject(GoogleSignInService);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  private readonly container = viewChild<ElementRef<HTMLElement>>('container');

  protected readonly shown = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Idioma amb què s'ha dibuixat el botó de Google. */
  private renderedLocale: Locale | null = null;

  constructor() {
    // El botó de Google no es tradueix sol: es torna a dibuixar en canviar l'idioma de la app.
    effect(() => {
      const locale = this.i18n.lang();
      if (!this.shown() || locale === this.renderedLocale) return;
      const element = untracked(() => this.container()?.nativeElement);
      if (!element) return;
      this.google.renderButton(element, locale);
      this.renderedLocale = locale;
    });
  }

  protected async show(): Promise<void> {
    const element = this.container()?.nativeElement;
    if (!element) return;
    this.error.set(null);
    try {
      const locale = this.i18n.lang();
      await this.google.render(element, (idToken) => void this.signIn(idToken), locale);
      this.renderedLocale = locale;
      this.shown.set(true);
    } catch {
      this.error.set(this.i18n.t('auth.google.connectError'));
    }
  }

  private async signIn(idToken: string): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.post<GoogleLoginResponse>(`${this.api}/auth/google`, { idToken }),
      );
      if (res.kind === 'session') {
        await this.store.setSession(res);
        await this.router.navigateByUrl(this.redirect());
      } else if (res.kind === 'signup') {
        await this.router.navigate(['/registre'], { state: { google: res } });
      } else {
        this.error.set(this.i18n.t('auth.professionalAccount'));
      }
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
