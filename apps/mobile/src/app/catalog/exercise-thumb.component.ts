import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import type { CatalogMedia } from '@e-rehab/shared';
import { OfflineMedia } from '../offline/offline-media';

/**
 * Miniatura d'un exercici. Si no n'hi ha cap de pujada, es genera al client (número i títol): el seed no
 * porta imatges (ADR-029). Si s'ha descarregat (ADR-047), es fa servir la còpia del dispositiu; si la
 * imatge no es pot carregar (p. ex., sense connexió), també es mostra el número.
 */
@Component({
  selector: 'er-exercise-thumb',
  template: `
    @if (src() && !failed()) {
      <img [src]="src()" alt="" loading="lazy" (error)="failed.set(true)" />
    } @else {
      <span class="number" aria-hidden="true">{{ number() }}</span>
    }
    @if (done()) {
      <span class="done" aria-hidden="true">✓</span>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      aspect-ratio: 4 / 3;
      border-radius: 12px;
      background: linear-gradient(135deg, rgb(255 255 255 / 30%), rgb(255 255 255 / 10%));
      overflow: hidden;
    }
    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .number {
      font-size: 1.75rem;
      font-weight: 800;
      color: #ffffff;
    }
    .done {
      position: absolute;
      top: 4px;
      right: 6px;
      font-weight: 800;
      color: #ffffff;
      background: #1b7a3a;
      border-radius: 999px;
      width: 1.5rem;
      height: 1.5rem;
      display: grid;
      place-items: center;
      font-size: 0.9rem;
    }
  `,
})
export class ExerciseThumbComponent {
  readonly number = input.required<number>();
  readonly url = input<string | null>(null);
  /** La miniatura com a fitxer (per fer servir la còpia descarregada). */
  readonly media = input<CatalogMedia | null | undefined>(null);
  readonly done = input(false);

  private readonly offline = inject(OfflineMedia);
  private readonly local = signal<string | null>(null);
  protected readonly failed = signal(false);
  protected readonly src = computed(() => this.local() ?? this.url());

  constructor() {
    effect(() => {
      const media = this.media();
      this.url();
      this.offline.downloaded();
      untracked(() => {
        this.failed.set(false);
        void this.offline.localUrl(media).then((url) => this.local.set(url));
      });
    });
  }
}
