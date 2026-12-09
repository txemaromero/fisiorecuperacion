import {
  type AfterViewInit,
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import type { CatalogZone } from '@e-rehab/shared';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonRouterLink,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { debounceTime } from 'rxjs';
import { I18n } from '../i18n/i18n.service';
import { BodyMapComponent } from '../ui/body-map/body-map.component';
import { ErButtonDirective } from '../ui/er-button.directive';
import { CatalogApi } from './catalog.api';

/**
 * Exercicis: selecció de la zona (RF-04, RF-05). Mapa corporal per defecte; el camp "Buscar per llistat"
 * passa a la llista de zones (l'alternativa accessible al mapa) i, en escriure, cerca en zones,
 * tractaments i exercicis.
 */
@Component({
  selector: 'er-zones',
  imports: [
    RouterLink,
    IonRouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonSearchbar,
    IonButton,
    IonSpinner,
    BodyMapComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title class="er-screen-title">{{ 'catalog.zones.title' | translate }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <ion-searchbar
          #searchbar
          [placeholder]="'catalog.zones.search' | translate"
          [attr.aria-label]="'catalog.zones.search' | translate"
          [value]="query()"
          (ionFocus)="mode.set('list')"
          (ionInput)="onQuery($event.detail.value ?? '')"
          (ionClear)="onQuery('')"
        />

        @if (zones.isLoading()) {
          <ion-spinner name="crescent" [attr.aria-label]="'catalog.zones.loading' | translate" />
        } @else if (zones.error()) {
          <p role="alert">{{ 'catalog.zones.error' | translate }}</p>
        } @else if (mode() === 'map') {
          <er-body-map [zones]="zoneList()" [selected]="selected()" (zoneSelected)="open($event)" />
          <ion-button erButton expand="block" (click)="mode.set('list')">{{
            'catalog.zones.showList' | translate
          }}</ion-button>
        } @else if (debouncedQuery().length < 2) {
          <nav [attr.aria-label]="'catalog.zones.nav' | translate" class="er-stack">
            @for (zone of zoneList(); track zone.id) {
              <ion-button erButton expand="block" [routerLink]="['zona', zone.slug]">{{
                zone.name
              }}</ion-button>
            }
          </nav>
          <ion-button fill="clear" color="light" (click)="mode.set('map')">{{
            'catalog.zones.backToMap' | translate
          }}</ion-button>
        } @else {
          <section aria-live="polite" class="results">
            @if (results.isLoading()) {
              <ion-spinner
                name="crescent"
                [attr.aria-label]="'catalog.zones.searching' | translate"
              />
            } @else if (results.value(); as found) {
              @if (!found.zones.length && !found.treatments.length && !found.exercises.length) {
                <p>{{ 'catalog.zones.noResults' | translate: { query: debouncedQuery() } }}</p>
              }
              @if (found.zones.length) {
                <h2 class="er-section-title">{{ 'catalog.zones.results.zones' | translate }}</h2>
                @for (zone of found.zones; track zone.id) {
                  <ion-button erButton expand="block" [routerLink]="['zona', zone.slug]">{{
                    zone.name
                  }}</ion-button>
                }
              }
              @if (found.treatments.length) {
                <h2 class="er-section-title">
                  {{ 'catalog.zones.results.treatments' | translate }}
                </h2>
                @for (treatment of found.treatments; track treatment.id) {
                  <ion-button erButton expand="block" [routerLink]="['tractament', treatment.id]">
                    {{ treatment.name }}
                  </ion-button>
                }
              }
              @if (found.exercises.length) {
                <h2 class="er-section-title">
                  {{ 'catalog.zones.results.exercises' | translate }}
                </h2>
                @for (exercise of found.exercises; track exercise.id) {
                  @if (exercise.treatments[0]; as first) {
                    <ion-button
                      erButton
                      expand="block"
                      [routerLink]="['tractament', first.id]"
                      [queryParams]="{ exercici: exercise.id }"
                    >
                      {{ exercise.title }}
                    </ion-button>
                  }
                }
              }
            }
          </section>
        }
      </div>
    </ion-content>
  `,
  styles: `
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
    .results {
      display: grid;
      gap: 0.75rem;
    }
  `,
})
export class ZonesPage implements AfterViewInit {
  private readonly catalog = inject(CatalogApi);
  private readonly searchbar = viewChild.required<IonSearchbar>('searchbar');
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  private readonly searchInput = signal<HTMLInputElement | null>(null);

  protected readonly mode = signal<'map' | 'list'>('map');
  protected readonly query = signal('');
  protected readonly selected = signal<string | null>(null);
  protected readonly debouncedQuery = toSignal(toObservable(this.query).pipe(debounceTime(250)), {
    initialValue: '',
  });

  protected readonly zones = this.catalog.zones();
  protected readonly zoneList = computed(() => this.zones.value() ?? []);
  protected readonly results = this.catalog.search(this.debouncedQuery);

  constructor() {
    // Ionic posa "search text" com a nom de l'input intern: s'hi posa el de l'etiqueta visible (i es
    // canvia amb l'idioma).
    effect(() => {
      this.searchInput()?.setAttribute('aria-label', this.i18n.t('catalog.zones.search'));
    });
  }

  async ngAfterViewInit(): Promise<void> {
    this.searchInput.set(await this.searchbar().getInputElement());
  }

  protected onQuery(value: string): void {
    this.mode.set('list');
    this.query.set(value);
  }

  protected async open(zone: CatalogZone): Promise<void> {
    this.selected.set(zone.slug);
    await this.router.navigate(['/tabs/exercicis/zona', zone.slug]);
  }
}
