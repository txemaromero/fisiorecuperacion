import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { BoMetrics } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoMetricsApi } from './bo-metrics.api';
import { MetricTileComponent } from './metric-tile.component';
import { metricTiles, SUMMARY_KEYS } from './metrics-format';

/**
 * Resum de les mètriques dels últims 30 dies (adherència, SLA, temps de primera resposta i pacients
 * actius) per a la safata de l'administració, amb l'enllaç al tauler complet.
 */
@Component({
  selector: 'er-metrics-summary',
  imports: [RouterLink, MatProgressSpinnerModule, MetricTileComponent, TranslatePipe],
  template: `
    <section class="summary" aria-labelledby="metrics-summary-title" data-testid="inbox-metrics">
      <div class="head">
        <h2 id="metrics-summary-title">{{ 'metrics.summary.title' | translate }}</h2>
        <a routerLink="/metriques">{{ 'metrics.summary.all' | translate }}</a>
      </div>
      @if (loading()) {
        <mat-spinner diameter="28" [attr.aria-label]="'metrics.loading' | translate" />
      } @else if (error(); as message) {
        <p class="er-error" role="alert">{{ message }}</p>
      } @else {
        <div class="tiles">
          @for (tile of tiles(); track tile.key) {
            <er-metric-tile
              [label]="tile.label"
              [value]="tile.value"
              [detail]="tile.detail"
              [testId]="tile.testId"
            />
          }
        </div>
      }
    </section>
  `,
  styles: `
    .summary {
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      background: var(--mat-sys-surface-container-lowest);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.25rem 1rem;
    }
    h2 {
      margin: 0 0 0.75rem;
      font: var(--mat-sys-title-large);
    }
    a {
      color: var(--mat-sys-primary);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
      gap: 0.75rem;
    }
  `,
})
export class MetricsSummaryComponent implements OnInit {
  private readonly api = inject(BoMetricsApi);
  private readonly i18n = inject(I18n);

  protected readonly metrics = signal<BoMetrics | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly tiles = computed(() => {
    const metrics = this.metrics();
    if (!metrics) return [];
    const all = metricTiles(metrics, this.i18n.lang());
    return SUMMARY_KEYS.map((key) => all.find((tile) => tile.key === key)!);
  });

  async ngOnInit(): Promise<void> {
    try {
      this.metrics.set(await this.api.get());
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }
}
