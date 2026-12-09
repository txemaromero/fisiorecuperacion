import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonHeader,
  IonIcon,
  IonRouterLink,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { personCircleOutline } from 'ionicons/icons';
import { TranslatePipe } from '@ngx-translate/core';
import { NetworkBannerComponent } from '../offline/network-banner.component';

/**
 * Capçalera de les pantalles interiors: fletxa enrere a l'esquerra, títol en majúscules
 * i icona de perfil a la dreta. Base de l'`ErScreenHeader` del sistema de disseny (Fase 2). Les
 * pantalles hi poden afegir accions abans del perfil (`erHeaderAction`, p. ex., la campaneta del
 * calendari) i a sota hi ha l'indicador de connexió (Fase 6).
 */
@Component({
  selector: 'er-screen-header',
  imports: [
    IonHeader,
    IonToolbar,
    IonButtons,
    IonBackButton,
    IonTitle,
    IonButton,
    IonIcon,
    RouterLink,
    IonRouterLink,
    NetworkBannerComponent,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        @if (backHref()) {
          <ion-buttons slot="start">
            <ion-back-button
              [defaultHref]="backHref()"
              text=""
              [attr.aria-label]="'common.header.back' | translate"
            />
          </ion-buttons>
        }
        <ion-title class="er-screen-title">{{ title() }}</ion-title>
        <ion-buttons slot="end">
          <ng-content select="[erHeaderAction]" />
          @if (showProfile()) {
            <ion-button
              routerLink="/perfil"
              [attr.aria-label]="'common.header.profile' | translate"
            >
              <ion-icon slot="icon-only" name="person-circle-outline" aria-hidden="true" />
            </ion-button>
          }
        </ion-buttons>
      </ion-toolbar>
      <er-network-banner />
    </ion-header>
  `,
})
export class ScreenHeaderComponent {
  readonly title = input.required<string>();
  /** Ruta per defecte de la fletxa enrere (si no hi ha historial). Buida = sense fletxa. */
  readonly backHref = input<string>('/tabs/inici');
  readonly showProfile = input(true);

  constructor() {
    addIcons({ personCircleOutline });
  }
}
