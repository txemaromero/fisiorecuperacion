import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Targeta d'un indicador: nom, valor i detall. Sense dades, el valor és «—» i els lectors de pantalla
 * en llegeixen «sense dades». El nom és un `h3` (les targetes van dins d'una secció amb `h2`).
 */
@Component({
  selector: 'er-metric-tile',
  imports: [TranslatePipe],
  template: `
    <h3 class="label">{{ label() }}</h3>
    <p class="value" [attr.data-testid]="testId()">
      @if (value(); as text) {
        {{ text }}
      } @else {
        <span aria-hidden="true">— </span>
        <span class="er-visually-hidden">{{ 'metrics.noData' | translate }}</span>
      }
    </p>
    @if (detail()) {
      <p class="detail">{{ detail() }}</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      gap: 0.25rem;
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .label {
      margin: 0;
      font: var(--mat-sys-title-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .value {
      margin: 0;
      font: var(--mat-sys-headline-medium);
      color: var(--mat-sys-on-surface);
    }
    .detail {
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class MetricTileComponent {
  readonly label = input.required<string>();
  /** Valor ja formatat; null si no n'hi ha dades. */
  readonly value = input<string | null>(null);
  readonly detail = input<string>('');
  readonly testId = input<string | null>(null);
}
