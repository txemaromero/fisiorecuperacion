import { Component, computed, inject, input, signal } from '@angular/core';
import { LOW_RATING_THRESHOLD, RATING_MAX, type BoFeedbackView } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { shortDate } from './plan-labels';

const WIDTH = 640;
const HEIGHT = 200;
const PAD = { top: 12, right: 72, bottom: 28, left: 28 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
const MAX_BAR = 24;
const RADIUS = 4;

const y = (value: number) => PAD.top + PLOT_H - (value / RATING_MAX) * PLOT_H;

/** Columna amb el cap arrodonit (4 px) i la base recta. */
function columnPath(x: number, width: number, value: number): string {
  const top = y(value);
  const bottom = y(0);
  const r = Math.min(RADIUS, width / 2, bottom - top);
  return (
    `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} ` +
    `H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${bottom} Z`
  );
}

/**
 * Valoracions de les sessions (1–10) en columnes, amb el llindar d'alerta (≤ 4). Una sola sèrie: el
 * títol la nomena i no cal llegenda. Cada columna té el seu tooltip en passar-hi el ratolí o el focus;
 * la taula de feedback de la mateixa pàgina en té tots els valors.
 */
@Component({
  selector: 'er-ratings-chart',
  imports: [TranslatePipe],
  template: `
    <figure>
      <figcaption>{{ 'plans.chart.caption' | translate }}</figcaption>
      @if (bars().length === 0) {
        <p>{{ 'plans.chart.empty' | translate }}</p>
      } @else {
        <div class="plot">
          <svg
            [attr.viewBox]="'0 0 ' + width + ' ' + height"
            role="group"
            [attr.aria-label]="'plans.chart.label' | translate"
          >
            @for (tick of ticks; track tick) {
              <line
                class="grid"
                [attr.x1]="pad.left"
                [attr.x2]="width - pad.right"
                [attr.y1]="y(tick)"
                [attr.y2]="y(tick)"
              />
              <text class="axis" [attr.x]="pad.left - 6" [attr.y]="y(tick) + 4" text-anchor="end">
                {{ tick }}
              </text>
            }
            <line
              class="threshold"
              [attr.x1]="pad.left"
              [attr.x2]="width - pad.right"
              [attr.y1]="y(threshold)"
              [attr.y2]="y(threshold)"
            />
            <text class="axis" [attr.x]="width - pad.right + 6" [attr.y]="y(threshold) + 4">
              {{ 'plans.chart.threshold' | translate: { threshold: threshold } }}
            </text>

            @for (bar of bars(); track bar.key; let i = $index) {
              <g
                class="bar"
                [class.active]="active() === i"
                tabindex="0"
                role="img"
                [attr.aria-label]="bar.label"
                (pointerenter)="active.set(i)"
                (pointerleave)="active.set(null)"
                (focus)="active.set(i)"
                (blur)="active.set(null)"
              >
                <rect
                  class="hit"
                  [attr.x]="bar.bandX"
                  [attr.y]="pad.top"
                  [attr.width]="bar.bandW"
                  [attr.height]="plotH"
                />
                <path class="column" [attr.d]="bar.path" />
              </g>
            }

            @for (edge of edges(); track edge.key) {
              <text
                class="axis"
                [attr.x]="edge.x"
                [attr.y]="height - 8"
                [attr.text-anchor]="edge.anchor"
              >
                {{ edge.text }}
              </text>
            }
          </svg>

          @if (tooltip(); as tip) {
            <div
              class="tooltip"
              [style.left.%]="tip.left"
              [style.top.%]="tip.top"
              aria-hidden="true"
            >
              <strong>{{ tip.rating }}/10</strong>
              <span>{{ tip.date }} · {{ tip.treatment }}</span>
              @if (tip.hasDoubt) {
                <span>{{ 'plans.chart.doubt' | translate }}</span>
              }
            </div>
          }
        </div>
      }
    </figure>
  `,
  styles: `
    figure {
      margin: 0;
    }
    figcaption {
      font: var(--mat-sys-title-small);
      margin-bottom: 0.5rem;
    }
    .plot {
      position: relative;
      max-width: 40rem;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
      overflow: visible;
    }
    .grid {
      stroke: var(--mat-sys-outline-variant);
      stroke-width: 1;
    }
    .threshold {
      stroke: var(--mat-sys-on-surface-variant);
      stroke-width: 1;
    }
    .axis {
      fill: var(--mat-sys-on-surface-variant);
      font-size: 12px;
    }
    .hit {
      fill: transparent;
    }
    .column {
      fill: var(--mat-sys-primary);
    }
    .bar {
      cursor: default;
      outline: none;
    }
    .bar.active .column {
      opacity: 0.75;
    }
    .bar:focus-visible .hit {
      stroke: var(--mat-sys-primary);
      stroke-width: 2;
    }
    .tooltip {
      position: absolute;
      transform: translate(-50%, calc(-100% - 8px));
      display: grid;
      gap: 0.1rem;
      padding: 0.4rem 0.6rem;
      border-radius: 8px;
      background: var(--mat-sys-inverse-surface);
      color: var(--mat-sys-inverse-on-surface);
      font: var(--mat-sys-body-small);
      white-space: nowrap;
      pointer-events: none;
    }
    .tooltip strong {
      font: var(--mat-sys-title-small);
    }
  `,
})
export class RatingsChartComponent {
  readonly feedback = input.required<readonly BoFeedbackView[]>();
  private readonly i18n = inject(I18n);

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;
  protected readonly pad = PAD;
  protected readonly plotH = PLOT_H;
  protected readonly ticks = [0, 5, 10];
  protected readonly threshold = LOW_RATING_THRESHOLD;
  protected readonly y = y;
  protected readonly active = signal<number | null>(null);

  protected readonly bars = computed(() => {
    const items = this.feedback();
    const locale = this.i18n.lang();
    const band = PLOT_W / Math.max(items.length, 1);
    const barW = Math.max(2, Math.min(MAX_BAR, band - 2));
    return items.map((f, i) => {
      const bandX = PAD.left + i * band;
      const x = bandX + (band - barW) / 2;
      const date = shortDate(f.localDate, locale);
      return {
        key: f.sessionId,
        bandX,
        bandW: band,
        center: x + barW / 2,
        path: columnPath(x, barW, f.rating),
        label: this.i18n.t(f.hasDoubt ? 'plans.chart.barWithDoubt' : 'plans.chart.bar', {
          date,
          rating: f.rating,
        }),
        date,
        feedback: f,
      };
    });
  });

  /** Només la primera i la darrera data a l'eix: la resta, al tooltip i a la taula. */
  protected readonly edges = computed(() => {
    const bars = this.bars();
    if (bars.length === 0) return [];
    const first = bars[0]!;
    const last = bars.at(-1)!;
    const edges = [{ key: 'first', x: first.center, anchor: 'start', text: first.date }];
    if (bars.length > 1) {
      edges.push({
        key: 'last',
        x: last.center,
        anchor: 'end',
        text: last.date,
      });
    }
    return edges;
  });

  protected readonly tooltip = computed(() => {
    const index = this.active();
    const bar = index === null ? null : this.bars()[index];
    if (!bar) return null;
    return {
      left: (bar.center / WIDTH) * 100,
      top: (y(bar.feedback.rating) / HEIGHT) * 100,
      rating: bar.feedback.rating,
      date: bar.date,
      treatment: bar.feedback.treatmentName,
      hasDoubt: bar.feedback.hasDoubt,
    };
  });
}
