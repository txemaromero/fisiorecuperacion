import { Component, computed, inject, type OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { LOCALE_NAMES, type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';
import { IonButton, IonContent, IonRouterLink, ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ErExternalLinkDirective } from '../ui/external-link.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { AccountApi } from './account.api';

/**
 * Configuració (RF-13, ADR-057): idioma (s'aplica a l'instant), xarxes de confiança, ressenya, ajuda,
 * textos legals i, amb sessió, el perfil, les notificacions, l'historial de lesions, els drets i els
 * menors a càrrec.
 */
@Component({
  selector: 'er-settings',
  imports: [
    IonContent,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    ErExternalLinkDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.title' | translate" backHref="" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <fieldset class="languages">
          <legend class="er-section-title">{{ 'settings.language.title' | translate }}</legend>
          @for (locale of locales; track locale) {
            <label class="option" [attr.lang]="locale">
              <input
                type="radio"
                name="locale"
                [value]="locale"
                [checked]="i18n.lang() === locale"
                (change)="setLocale(locale)"
              />
              {{ names[locale] }}
            </label>
          }
        </fieldset>

        <nav class="er-stack" [attr.aria-label]="'settings.menuLabel' | translate">
          @if (signedIn()) {
            <ion-button erButton expand="block" routerLink="/perfil">{{
              'settings.menu.profile' | translate
            }}</ion-button>
            @if (isPatient()) {
              <ion-button erButton expand="block" routerLink="/configuracio/notificacions">{{
                'settings.menu.notifications' | translate
              }}</ion-button>
              <ion-button erButton expand="block" routerLink="/configuracio/historial">{{
                'settings.menu.history' | translate
              }}</ion-button>
            }
            @if (isGuardian()) {
              <ion-button erButton expand="block" routerLink="/configuracio/menors">{{
                'settings.menu.wards' | translate
              }}</ion-button>
            }
            <ion-button erButton expand="block" routerLink="/configuracio/drets">{{
              'settings.menu.rights' | translate
            }}</ion-button>
          }
          <ion-button erButton expand="block" routerLink="/configuracio/xarxes">{{
            'settings.menu.social' | translate
          }}</ion-button>
          @for (store of stores(); track store.url) {
            <ion-button
              erButton
              erExternalLink
              expand="block"
              [href]="store.url"
              target="_blank"
              rel="noopener noreferrer"
              >{{ store.label | translate }}
              <span class="er-visually-hidden">{{
                'settings.newTab' | translate
              }}</span></ion-button
            >
          }
          <ion-button erButton expand="block" routerLink="/configuracio/ajuda">{{
            'settings.menu.help' | translate
          }}</ion-button>
          <ion-button erButton expand="block" routerLink="/configuracio/privadesa">{{
            'settings.menu.legal' | translate
          }}</ion-button>
        </nav>

        @if (!signedIn()) {
          <p>{{ 'settings.anonymous' | translate }}</p>
          <ion-button erButton expand="block" routerLink="/login">{{
            'settings.login' | translate
          }}</ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .languages {
      margin: 0;
      padding: 0;
      border: 0;
      display: grid;
      gap: 0.25rem;
    }
    .option {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 44px;
      font-weight: 600;
    }
    .option input {
      width: 1.25rem;
      height: 1.25rem;
      accent-color: #ffffff;
    }
    .option input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    p {
      margin: 0;
    }
  `,
})
export class SettingsPage implements OnInit {
  protected readonly i18n = inject(I18n);
  private readonly auth = inject(AuthStore);
  private readonly account = inject(AccountApi);
  private readonly toasts = inject(ToastController);

  protected readonly locales = SUPPORTED_LOCALES;
  protected readonly names = LOCALE_NAMES;
  protected readonly signedIn = computed(() => this.auth.user() !== null);
  protected readonly isPatient = computed(() => this.auth.user()?.role === 'PATIENT');
  protected readonly isGuardian = computed(() => this.auth.user()?.role === 'GUARDIAN');

  /** La botiga de la plataforma (a la web, totes dues). */
  protected readonly stores = computed(() => {
    const links = this.account.links();
    const platform = Capacitor.getPlatform();
    const all = [
      { url: links?.appStore, label: 'settings.review.appStore', platform: 'ios' },
      { url: links?.googlePlay, label: 'settings.review.googlePlay', platform: 'android' },
    ].filter((store): store is { url: string; label: string; platform: string } => !!store.url);
    if (platform === 'web') return all;
    // En natiu, només la botiga del dispositiu: «Escriure una ressenya».
    return all
      .filter((store) => store.platform === platform)
      .map((store) => ({ ...store, label: 'settings.menu.review' }));
  });

  ngOnInit(): void {
    void this.account.loadLinks();
  }

  protected async setLocale(locale: Locale): Promise<void> {
    this.i18n.use(locale);
    const toast = await this.toasts.create({
      message: this.i18n.t('settings.language.changed'),
      duration: 2000,
      position: 'top',
      color: 'dark',
    });
    await toast.present();
  }
}
