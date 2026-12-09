import { Directive, input } from '@angular/core';

/**
 * Botons de marca sobre els fons blaus (ADR-028). S'aplica a `ion-button` perquè conservi
 * la semàntica i l'accessibilitat d'Ionic:
 *
 *   <ion-button erButton>GENOLL</ion-button>                 translúcid (blanc al 18 %)
 *   <ion-button erButton [selected]="true">GENOLL</ion-button>  seleccionat: fons blanc i text blau
 *
 * El text translúcid és gran i en negreta (≥ 18,66 px): així el contrast amb el fons compleix l'AA per a
 * text gran (3:1) fins i tot a l'inici del degradat (ADR-008). L'estat seleccionat és opac (> 7:1).
 */
@Directive({
  selector: 'ion-button[erButton]',
  host: {
    class: 'er-button',
    '[class.er-button--selected]': 'selected()',
    '[attr.aria-pressed]': 'pressed() ? selected() : null',
  },
})
export class ErButtonDirective {
  /** Estat seleccionat (p. ex., la zona triada). */
  readonly selected = input(false);
  /** Si el botó és un commutador, n'exposa l'estat amb aria-pressed. */
  readonly pressed = input(false);
}
