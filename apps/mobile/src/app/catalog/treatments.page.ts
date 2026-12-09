import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonRouterLink, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { CatalogApi } from './catalog.api';

/**
 * Tractaments d'una zona (RF-06), agrupats per patologia i ordenats per fase. "El teu pla" s'afegirà
 * a la Fase 3, quan hi hagi plans assignats.
 */
@Component({
  selector: 'er-treatments',
  imports: [
    RouterLink,
    IonRouterLink,
    IonContent,
    IonButton,
    IonSpinner,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'catalog.treatments.title' | translate" backHref="/tabs/exercicis" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (data.isLoading()) {
          <ion-spinner
            name="crescent"
            [attr.aria-label]="'catalog.treatments.loading' | translate"
          />
        } @else if (data.error()) {
          <p role="alert">{{ 'catalog.treatments.error' | translate }}</p>
        } @else if (data.value(); as res) {
          <h1 class="zone">{{ res.zone.name }}</h1>
          @for (group of res.groups; track group.pathology) {
            <section [attr.aria-label]="group.pathology" class="er-stack">
              @if (res.groups.length > 1 || group.treatments.length > 1) {
                <h2 class="er-section-title">{{ group.pathology }}</h2>
              }
              @for (treatment of group.treatments; track treatment.id) {
                <ion-button
                  erButton
                  expand="block"
                  [routerLink]="['/tabs/exercicis/tractament', treatment.id]"
                >
                  <span class="name">
                    {{ treatment.name }}
                    <small>{{
                      (treatment.exerciseCount === 1
                        ? 'catalog.treatments.exerciseCount.one'
                        : 'catalog.treatments.exerciseCount.other'
                      ) | translate: { count: treatment.exerciseCount }
                    }}</small>
                  </span>
                </ion-button>
              }
            </section>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .zone {
      margin: 0;
      text-align: center;
      font-size: 1.75rem;
      font-weight: 800;
    }
    .name {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      text-transform: none;
      letter-spacing: normal;
      text-align: left;
      width: 100%;
    }
    small {
      font-size: 0.95rem;
      font-weight: 600;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class TreatmentsPage {
  /** Slug de la zona (paràmetre de la ruta). */
  readonly slug = input.required<string>();
  protected readonly data = inject(CatalogApi).zoneTreatments(this.slug);
}
