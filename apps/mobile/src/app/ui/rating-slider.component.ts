import { Component, computed, inject, input, model } from '@angular/core';
import { I18n } from '../i18n/i18n.service';

let nextId = 0;

/**
 * Valoració de 1 a 10 (RF-08, RF-15). És un `input type="range"` natiu (teclat, lectors de pantalla i
 * mòbil sense codi extra) amb el valor en gran. Comença sense valor, perquè no es doni per bona una
 * valoració que el pacient no ha triat.
 */
@Component({
  selector: 'er-rating-slider',
  template: `
    <div class="rating">
      <label [for]="id" class="label">{{ label() }}</label>
      <p class="value" aria-hidden="true">{{ value() ?? '–' }}</p>
      <input
        type="range"
        step="1"
        [id]="id"
        [min]="min()"
        [max]="max()"
        [value]="value() ?? middle()"
        [class.empty]="value() === null"
        [attr.aria-valuetext]="valueText()"
        [attr.aria-describedby]="hintId"
        (input)="read($event)"
        (pointerup)="read($event)"
      />
      <div class="ends" [id]="hintId">
        <span>{{ min() }} · {{ minText() }}</span>
        <span>{{ max() }} · {{ maxText() }}</span>
      </div>
    </div>
  `,
  styles: `
    .rating {
      display: grid;
      gap: 0.25rem;
      color: #ffffff;
    }
    .label {
      font-weight: 700;
      font-size: 1.1rem;
    }
    .value {
      margin: 0;
      text-align: center;
      font-size: 3rem;
      font-weight: 800;
      line-height: 1;
    }
    input {
      width: 100%;
      min-height: 44px;
      accent-color: #ffffff;
      cursor: pointer;
    }
    input.empty {
      opacity: 0.6;
    }
    input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    .ends {
      display: flex;
      justify-content: space-between;
      font-size: 0.9rem;
    }
  `,
})
export class RatingSliderComponent {
  readonly label = input.required<string>();
  readonly value = model<number | null>(null);
  readonly min = input(1);
  readonly max = input(10);
  /** Etiquetes dels extrems (per defecte, «Molt malament» i «Molt bé» en l'idioma de la app). */
  readonly minLabel = input<string>();
  readonly maxLabel = input<string>();

  private readonly i18n = inject(I18n);
  protected readonly minText = computed(() => this.minLabel() ?? this.i18n.t('ui.rating.min'));
  protected readonly maxText = computed(() => this.maxLabel() ?? this.i18n.t('ui.rating.max'));

  protected readonly id = `er-rating-${nextId++}`;
  protected readonly hintId = `${this.id}-hint`;
  protected readonly middle = computed(() => Math.round((this.min() + this.max()) / 2));
  protected readonly valueText = computed(() => {
    const value = this.value();
    if (value === null) return this.i18n.t('ui.rating.none');
    const max = this.max();
    const label =
      value === this.min() ? this.minText() : value === max ? this.maxText() : undefined;
    return label === undefined
      ? this.i18n.t('ui.rating.value', { value, max })
      : this.i18n.t('ui.rating.valueExtreme', { value, max, label });
  });

  protected read(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (Number.isInteger(value) && value !== this.value()) this.value.set(value);
  }
}
