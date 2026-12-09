import { Component, computed, inject, input, signal } from '@angular/core';
import type { BoMetrics } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { shortDate } from '../plans/plan-labels';
import { dailyTotals, formatCount, niceTicks } from './metrics-format';

const WIDTH = 640;
const HEIGHT = 220;
const PAD = { top: 12, right: 12, bottom: 28, left: 36 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
const MAX_BAR = 24;
const RADIUS = 4;
/** Separació (color de la superfície) entre els dos segments d'una columna. */
const GAP = 2;

/** Rectangle amb el cap arrodonit (si `round`) i la base recta. */
function segmentPath(x: number, width: number, top: number, bottom: number, round: boolean) {
  const r = round ? Math.min(RADIUS, width / 2, bottom - top) : 0;
  if (r <= 0) return `M${x},${bottom} V${top} H${x + width} V${bottom} Z`;
  return (
    `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} ` +
    `H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${bottom} Z`
  );
}

/**
 * Sessions fetes i perdudes per dia, en columnes apilades (fetes a baix, perdudes a sobre). El SVG és
 * una imatge amb un resum al nom accessible; el detail de cada dia és al tooltip (ratolí) i a la taula
 * alternativa, que és el camí per al teclat i els lectors de pantalla.
 */
@Component({
  selector: 'er-daily-chart',
  imports: [TranslatePipe],
  template: `
    @if (!hasData()) {
      <p class="muted" role="status">{{ 'metrics.daily.empty' | translate }}</p>
    } @else {
      <ul class="legend">
        <li>
          <span class="swatch completed" aria-hidden="true"></span>
          {{ 'metrics.daily.completed' | translate }}
        </li>
        <li>
          <span class="swatch missed" aria-hidden="true"></span>
          {{ 'metrics.daily.missed' | translate }}
        </li>
      </ul>
      <div class="plot">
        <svg
          [attr.viewBox]="'0 0 ' + width + ' ' + height"
          role="img"
          [attr.aria-label]="summary()"
        >
          @for (tick of ticks(); track tick) {
            <line
              class="grid"
              [class.baseline]="tick === 0"
              [attr.x1]="pad.left"
              [attr.x2]="width - pad.right"
              [attr.y1]="y(tick)"
              [attr.y2]="y(tick)"
            />
            <text class="axis" [attr.x]="pad.left - 6" [attr.y]="y(tick) + 4" text-anchor="end">
              {{ tick }}
            </text>
          }
          @for (bar of bars(); track bar.date; let i = $index) {
            <g (pointerenter)="active.set(i)" (pointerleave)="active.set(null)">
              <rect
                class="hit"
                [class.active]="active() === i"
                [attr.x]="bar.bandX"
                [attr.y]="pad.top"
                [attr.width]="bar.bandW"
                [attr.height]="plotH"
              />
              @if (bar.completedPath) {
                <path class="completed" [attr.d]="bar.completedPath" />
              }
              @if (bar.missedPath) {
                <path class="missed" [attr.d]="bar.missedPath" />
              }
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
          <div class="tooltip" [style.left.%]="tip.left" aria-hidden="true">
            <strong>{{ tip.date }}</strong>
            <span>
              <span class="swatch completed"></span>
              {{ 'metrics.daily.tipCompleted' | translate: { count: tip.completed } }}
            </span>
            <span>
              <span class="swatch missed"></span>
              {{ 'metrics.daily.tipMissed' | translate: { count: tip.missed } }}
            </span>
          </div>
        }
      </div>

      <details>
        <summary>{{ 'metrics.daily.table' | translate }}</summary>
        <table [attr.aria-label]="'metrics.daily.tableLabel' | translate">
          <thead>
            <tr>
              <th scope="col">{{ 'metrics.daily.day' | translate }}</th>
              <th scope="col" class="num">{{ 'metrics.daily.completed' | translate }}</th>
              <th scope="col" class="num">{{ 'metrics.daily.missed' | translate }}</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.date) {
              <tr>
                <th scope="row">{{ row.label }}</th>
                <td class="num">{{ row.completed }}</td>
                <td class="num">{{ row.missed }}</td>
              </tr>
            }
          </tbody>
        </table>
      </details>
    }
  `,
  styles: `
    :host {
      display: block;
      /* Paleta categòrica validada (blau i taronja) amb el pas per al tema fosc. */
      --er-series-completed: light-dark(#257de0, #338ced);
      --er-series-missed: light-dark(#f47230, #e76624);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1.25rem;
      margin: 0 0 0.5rem;
      padding: 0;
      list-style: none;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .legend li {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }
    .swatch {
      display: inline-block;
      width: 0.75rem;
      height: 0.75rem;
      border-radius: 3px;
    }
    .swatch.completed {
      background: var(--er-series-completed);
    }
    .swatch.missed {
      background: var(--er-series-missed);
    }
    .plot {
      position: relative;
      max-width: 48rem;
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
    .grid.baseline {
      stroke: var(--mat-sys-outline);
    }
    .axis {
      fill: var(--mat-sys-on-surface-variant);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .hit {
      fill: transparent;
    }
    .hit.active {
      fill: var(--mat-sys-surface-container-high);
    }
    path.completed {
      fill: var(--er-series-completed);
    }
    path.missed {
      fill: var(--er-series-missed);
    }
    .tooltip {
      position: absolute;
      top: 0;
      transform: translate(-50%, calc(-100% - 4px));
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
    .tooltip > span {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    details {
      margin-top: 0.75rem;
    }
    summary {
      cursor: pointer;
      color: var(--mat-sys-primary);
    }
    table {
      margin-top: 0.5rem;
      border-collapse: collapse;
      font: var(--mat-sys-body-medium);
    }
    th,
    td {
      padding: 0.25rem 0.75rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
    }
    thead th {
      font-weight: 600;
    }
    tbody th {
      font-weight: normal;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class DailyChartComponent {
  readonly daily = input.required<BoMetrics['daily']>();
  private readonly i18n = inject(I18n);

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;
  protected readonly pad = PAD;
  protected readonly plotH = PLOT_H;
  protected readonly active = signal<number | null>(null);

  private readonly totals = computed(() => dailyTotals(this.daily()));
  protected readonly hasData = computed(() => {
    const { completed, missed } = this.totals();
    return completed + missed > 0;
  });
  protected readonly ticks = computed(() =>
    niceTicks(Math.max(0, ...this.daily().map((d) => d.completed + d.missed))),
  );
  private readonly top = computed(() => this.ticks().at(-1) || 1);

  protected y(value: number): number {
    return PAD.top + PLOT_H - (value / this.top()) * PLOT_H;
  }

  protected readonly bars = computed(() => {
    const days = this.daily();
    const band = PLOT_W / Math.max(days.length, 1);
    const barW = Math.max(1, Math.min(MAX_BAR, band - GAP));
    const base = this.y(0);
    return days.map((day, i) => {
      const bandX = PAD.left + i * band;
      const x = bandX + (band - barW) / 2;
      const completedTop = this.y(day.completed);
      // Les perdudes van a sobre, separades de les fetes pel buit de la superfície.
      const missedBottom = day.completed > 0 ? completedTop - GAP : base;
      const missedTop = Math.min(missedBottom, this.y(day.completed + day.missed));
      return {
        date: day.date,
        bandX,
        bandW: band,
        center: x + barW / 2,
        completedPath:
          day.completed > 0 ? segmentPath(x, barW, completedTop, base, day.missed === 0) : null,
        missedPath:
          day.missed > 0 && missedBottom - missedTop > 0
            ? segmentPath(x, barW, missedTop, missedBottom, true)
            : null,
      };
    });
  });

  /** Només la primera i la darrera data a l'eix; la resta, al tooltip i a la taula. */
  protected readonly edges = computed(() => {
    const bars = this.bars();
    const locale = this.i18n.lang();
    if (bars.length === 0) return [];
    const first = bars[0]!;
    const edges = [
      { key: 'first', x: first.center, anchor: 'start', text: shortDate(first.date, locale) },
    ];
    const last = bars.at(-1)!;
    if (bars.length > 1) {
      edges.push({
        key: 'last',
        x: last.center,
        anchor: 'end',
        text: shortDate(last.date, locale),
      });
    }
    return edges;
  });

  /** Nom accessible de la gràfica: període, totals i el dia amb més sessions perdudes. */
  protected readonly summary = computed(() => {
    const days = this.daily();
    const locale = this.i18n.lang();
    const { completed, missed, peakMissed } = this.totals();
    if (days.length === 0) return '';
    const text = this.i18n.t('metrics.daily.label', {
      from: shortDate(days[0]!.date, locale),
      to: shortDate(days.at(-1)!.date, locale),
      completed: formatCount(completed, locale),
      missed: formatCount(missed, locale),
    });
    if (!peakMissed) return text;
    const peak = this.i18n.t('metrics.daily.peak', {
      date: shortDate(peakMissed.date, locale),
      count: formatCount(peakMissed.count, locale),
    });
    return `${text} ${peak}`;
  });

  protected readonly rows = computed(() => {
    const locale = this.i18n.lang();
    return this.daily().map((day) => ({
      date: day.date,
      label: shortDate(day.date, locale),
      completed: formatCount(day.completed, locale),
      missed: formatCount(day.missed, locale),
    }));
  });

  protected readonly tooltip = computed(() => {
    const index = this.active();
    const bar = index === null ? null : this.bars()[index];
    const day = index === null ? null : this.daily()[index];
    if (!bar || !day) return null;
    const locale = this.i18n.lang();
    return {
      left: (bar.center / WIDTH) * 100,
      date: this.i18n.longDate(day.date),
      completed: formatCount(day.completed, locale),
      missed: formatCount(day.missed, locale),
    };
  });
}
