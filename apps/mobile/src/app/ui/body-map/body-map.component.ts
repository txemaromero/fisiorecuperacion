import { Component, computed, input, output, signal } from '@angular/core';
import type { CatalogZone } from '@e-rehab/shared';
import { IonLabel, IonSegment, IonSegmentButton } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { BACK_REGIONS, type BodyRegion, FRONT_REGIONS, SILHOUETTE } from './body-map.regions';

type View = 'front' | 'back';

interface DrawnRegion extends BodyRegion {
  zone: CatalogZone;
  /** Només la primera regió de cada zona entra a l'ordre de tabulació i al lector de pantalla. */
  primary: boolean;
}

/**
 * Mapa corporal interactiu (RF-04, ADR-028): figura humana anterior i posterior en SVG. Només són
 * actives les regions de les zones que arriben de l'API (les que tenen tractaments publicats).
 * Cada zona és un botó amb nom accessible, usable amb el teclat (Enter o Espai); la vista de llista
 * n'és l'alternativa accessible completa.
 */
@Component({
  selector: 'er-body-map',
  imports: [IonSegment, IonSegmentButton, IonLabel, TranslatePipe],
  template: `
    <ion-segment
      [value]="view()"
      (ionChange)="view.set($any($event.detail.value))"
      [attr.aria-label]="'catalog.bodyMap.view' | translate"
    >
      <ion-segment-button value="front">
        <ion-label>{{ 'catalog.bodyMap.front' | translate }}</ion-label>
      </ion-segment-button>
      <ion-segment-button value="back">
        <ion-label>{{ 'catalog.bodyMap.back' | translate }}</ion-label>
      </ion-segment-button>
    </ion-segment>

    <svg
      viewBox="0 0 200 420"
      class="figure"
      role="group"
      [attr.aria-label]="
        (view() === 'front' ? 'catalog.bodyMap.figureFront' : 'catalog.bodyMap.figureBack')
          | translate
      "
    >
      <g class="silhouette" aria-hidden="true">
        <circle [attr.cx]="shape.head.cx" [attr.cy]="shape.head.cy" [attr.r]="shape.head.r" />
        <rect
          [attr.x]="shape.neck.x"
          [attr.y]="shape.neck.y"
          [attr.width]="shape.neck.width"
          [attr.height]="shape.neck.height"
          rx="6"
        />
        <path [attr.d]="shape.torso" />
        @for (limb of shape.limbs; track $index) {
          <path class="limb" [attr.d]="limb" />
        }
        @for (part of shape.hands; track $index) {
          <ellipse
            [attr.cx]="part.cx"
            [attr.cy]="part.cy"
            [attr.rx]="part.rx"
            [attr.ry]="part.ry"
          />
        }
        @for (part of shape.feet; track $index) {
          <ellipse
            [attr.cx]="part.cx"
            [attr.cy]="part.cy"
            [attr.rx]="part.rx"
            [attr.ry]="part.ry"
          />
        }
      </g>

      @for (region of regions(); track region.id) {
        <ellipse
          class="region"
          [class.selected]="region.zone.slug === selected()"
          [attr.data-region]="region.id"
          [attr.data-zone]="region.zone.slug"
          [attr.cx]="region.cx"
          [attr.cy]="region.cy"
          [attr.rx]="region.rx"
          [attr.ry]="region.ry"
          [attr.role]="region.primary ? 'button' : null"
          [attr.tabindex]="region.primary ? 0 : -1"
          [attr.aria-label]="region.primary ? region.zone.name : null"
          [attr.aria-hidden]="region.primary ? null : 'true'"
          [attr.aria-pressed]="region.primary ? region.zone.slug === selected() : null"
          (click)="select(region.zone)"
          (keydown.enter)="select(region.zone)"
          (keydown.space)="$event.preventDefault(); select(region.zone)"
        />
      }
    </svg>

    @if (hiddenZones().length) {
      <p class="hint">
        {{
          (view() === 'front' ? 'catalog.bodyMap.hintBack' : 'catalog.bodyMap.hintFront')
            | translate: { zones: hiddenZones().join(', ') }
        }}
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
    }
    ion-segment {
      max-width: 16rem;
      --background: var(--er-surface-translucent);
    }
    ion-segment-button {
      --color: #ffffff;
      --color-checked: var(--er-blue-dark);
      --indicator-color: #ffffff;
      font-weight: 700;
    }
    .figure {
      width: min(70vw, 260px);
      height: auto;
      overflow: visible;
    }
    .silhouette {
      fill: rgb(255 255 255 / 22%);
      stroke: rgb(255 255 255 / 70%);
      stroke-width: 1.5;
    }
    .silhouette .limb {
      fill: none;
      stroke: rgb(255 255 255 / 30%);
      stroke-width: 20;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .region {
      fill: rgb(255 255 255 / 12%);
      stroke: #ffffff;
      stroke-width: 2;
      stroke-dasharray: 4 3;
      cursor: pointer;
      transition: fill 150ms ease;
    }
    .region:hover {
      fill: rgb(255 255 255 / 35%);
    }
    .region:focus-visible {
      outline: none;
      stroke-width: 4;
      stroke-dasharray: none;
    }
    .region.selected {
      fill: var(--er-selection);
      stroke: #ffffff;
      stroke-dasharray: none;
    }
    .hint {
      margin: 0;
      font-size: 0.95rem;
      text-align: center;
    }
  `,
})
export class BodyMapComponent {
  /** Zones disponibles (amb tractaments publicats). */
  readonly zones = input.required<readonly CatalogZone[]>();
  /** Zona seleccionada (slug). */
  readonly selected = input<string | null>(null);
  readonly zoneSelected = output<CatalogZone>();

  protected readonly view = signal<View>('front');
  protected readonly shape = SILHOUETTE;

  protected readonly regions = computed<DrawnRegion[]>(() => {
    const drawn = this.view() === 'front' ? FRONT_REGIONS : BACK_REGIONS;
    const seen = new Set<string>();
    const result: DrawnRegion[] = [];
    for (const region of drawn) {
      const zone = this.zones().find((z) => z.svgRegionIds.includes(region.id));
      if (!zone) continue;
      result.push({ ...region, zone, primary: !seen.has(zone.slug) });
      seen.add(zone.slug);
    }
    return result;
  });

  /** Zones que només es veuen a l'altra vista (p. ex., Cervicals i Lumbar, a darrere). */
  protected readonly hiddenZones = computed(() => {
    const visible = new Set(this.regions().map((r) => r.zone.slug));
    return this.zones()
      .filter((zone) => !visible.has(zone.slug))
      .map((zone) => zone.name);
  });

  protected select(zone: CatalogZone): void {
    this.zoneSelected.emit(zone);
  }
}
