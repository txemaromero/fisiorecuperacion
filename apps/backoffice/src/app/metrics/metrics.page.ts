import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  AlertType,
  type BoMetrics,
  TELECONSULTATION_STATUS_LABELS,
  TeleconsultationStatus,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import { type DateValue, isoDate } from '../core/date-fields';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { alertTypeLabel, shortDate, todayLocal } from '../plans/plan-labels';
import { BoMetricsApi } from './bo-metrics.api';
import { DailyChartComponent } from './daily-chart.component';
import { MetricTileComponent } from './metric-tile.component';
import {
  defaultPeriod,
  formatCount,
  hasUsage,
  lastDays,
  metricTiles,
  type Period,
  periodDays,
  periodError,
  type PeriodError,
  PRESET_DAYS,
  presetOf,
  usageRows,
  usageTiles,
} from './metrics-format';

/**
 * Tauler de mètriques (RF-BO-8, ADR-064): el fisioterapeuta veu les dels seus pacients i
 * l'administració, les de tots. Període per dates o amb els accessos ràpids (per defecte, 30 dies).
 */
@Component({
  selector: 'er-metrics-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatInputModule,
    // Les peces soltes: el mòdul porta el seu MatDatepickerIntl i no es traduiria (ADR-092).
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatProgressSpinnerModule,
    DailyChartComponent,
    MetricTileComponent,
    TranslatePipe,
  ],
  // Les etiquetes del calendari, traduïdes (ADR-092).
  providers: [provideDatepickerIntl()],
  template: `
    <h1>{{ 'metrics.title' | translate }}</h1>
    <p class="muted" data-testid="metrics-scope">{{ 'metrics.scope.' + scope() | translate }}</p>

    <section class="period" aria-labelledby="metrics-period-title">
      <h2 id="metrics-period-title">{{ 'metrics.period.title' | translate }}</h2>
      <mat-button-toggle-group
        [attr.aria-label]="'metrics.period.presets' | translate"
        [value]="preset()"
        (change)="applyPreset($event.value)"
      >
        @for (days of presets; track days) {
          <mat-button-toggle [value]="days">{{
            'metrics.period.last' | translate: { days: days }
          }}</mat-button-toggle>
        }
      </mat-button-toggle-group>
      <form [formGroup]="form" (ngSubmit)="apply()" novalidate>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'metrics.period.from' | translate }}</mat-label>
          <input matInput [matDatepicker]="fromPicker" formControlName="from" />
          <mat-datepicker-toggle matIconSuffix [for]="fromPicker" />
          <mat-datepicker #fromPicker />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>{{ 'metrics.period.to' | translate }}</mat-label>
          <input matInput [matDatepicker]="toPicker" formControlName="to" />
          <mat-datepicker-toggle matIconSuffix [for]="toPicker" />
          <mat-datepicker #toPicker />
        </mat-form-field>
        <button mat-flat-button type="submit" [disabled]="loading()">
          {{ 'metrics.period.apply' | translate }}
        </button>
      </form>
      @if (formError(); as message) {
        <p class="er-error" role="alert">{{ message }}</p>
      }
      <p class="muted" role="status" aria-live="polite">{{ periodText() }}</p>
    </section>

    @if (loading() && !metrics()) {
      <mat-spinner diameter="32" [attr.aria-label]="'metrics.loading' | translate" />
    } @else if (error(); as message) {
      <p class="er-error" role="alert">{{ message }}</p>
    }

    @if (metrics(); as m) {
      <section aria-labelledby="metrics-indicators-title" [attr.aria-busy]="loading()">
        <h2 id="metrics-indicators-title">{{ 'metrics.indicators' | translate }}</h2>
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
      </section>

      <section aria-labelledby="metrics-daily-title">
        <h2 id="metrics-daily-title">{{ 'metrics.daily.title' | translate }}</h2>
        <er-daily-chart [daily]="m.daily" />
      </section>

      <div class="tables">
        <section aria-labelledby="metrics-tele-title">
          <h2 id="metrics-tele-title">{{ 'metrics.tele.title' | translate }}</h2>
          <table aria-labelledby="metrics-tele-title" data-testid="metrics-tele">
            <thead>
              <tr>
                <th scope="col">{{ 'metrics.tele.status' | translate }}</th>
                <th scope="col" class="num">{{ 'metrics.count' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of teleRows(); track row.key) {
                <tr>
                  <th scope="row">{{ row.label }}</th>
                  <td class="num">{{ row.count }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{{ 'metrics.total' | translate }}</th>
                <td class="num">{{ teleTotal() }}</td>
              </tr>
            </tfoot>
          </table>
        </section>

        <section aria-labelledby="metrics-alerts-title">
          <h2 id="metrics-alerts-title">{{ 'metrics.alerts.title' | translate }}</h2>
          <table aria-labelledby="metrics-alerts-title" data-testid="metrics-alerts">
            <thead>
              <tr>
                <th scope="col">{{ 'metrics.alerts.type' | translate }}</th>
                <th scope="col" class="num">{{ 'metrics.count' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of alertRows(); track row.key) {
                <tr>
                  <th scope="row">{{ row.label }}</th>
                  <td class="num">{{ row.count }}</td>
                </tr>
              }
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{{ 'metrics.total' | translate }}</th>
                <td class="num">{{ alertTotal() }}</td>
              </tr>
            </tfoot>
          </table>
        </section>
      </div>

      <section aria-labelledby="metrics-usage-title" data-testid="metrics-usage">
        <h2 id="metrics-usage-title">{{ 'metrics.usage.title' | translate }}</h2>
        <p class="muted note">{{ 'metrics.usage.note' | translate }}</p>
        @if (!usageAvailable()) {
          <p data-testid="metrics-usage-empty">{{ 'metrics.usage.empty' | translate }}</p>
        } @else {
          <div class="tiles">
            @for (tile of appTiles(); track tile.key) {
              <er-metric-tile
                [label]="tile.label"
                [value]="tile.value"
                [detail]="tile.detail"
                [testId]="tile.testId"
              />
            }
          </div>
          @if (screenRows().length > 0) {
            <table class="screens" data-testid="metrics-usage-screens">
              <caption>
                {{
                  'metrics.usage.table.caption' | translate
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{{ 'metrics.usage.table.screen' | translate }}</th>
                  <th scope="col" class="num">{{ 'metrics.usage.table.views' | translate }}</th>
                  <th scope="col" class="num">{{ 'metrics.usage.table.users' | translate }}</th>
                </tr>
              </thead>
              <tbody>
                @for (row of screenRows(); track row.screen) {
                  <tr>
                    <th scope="row">
                      @if (row.name) {
                        {{ row.name }}
                      } @else {
                        <code>{{ row.screen }}</code>
                      }
                    </th>
                    <td class="num">{{ row.views }}</td>
                    <td class="num">{{ row.users }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 1.5rem;
      max-width: 72rem;
    }
    h1 {
      margin: 0;
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.75rem;
      font: var(--mat-sys-title-large);
    }
    p {
      margin: 0;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .period form {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 1rem;
      margin-top: 1rem;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
      gap: 0.75rem;
    }
    .tables {
      display: flex;
      flex-wrap: wrap;
      gap: 1.5rem 3rem;
    }
    table {
      border-collapse: collapse;
      min-width: 18rem;
      font: var(--mat-sys-body-medium);
    }
    th,
    td {
      padding: 0.35rem 0.75rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
    }
    thead th,
    tfoot th,
    tfoot td {
      font-weight: 600;
    }
    tbody th {
      font-weight: normal;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .note {
      max-width: 48rem;
      margin-bottom: 0.75rem;
    }
    .screens {
      margin-top: 1rem;
    }
    caption {
      padding: 0 0 0.5rem;
      text-align: left;
      font: var(--mat-sys-title-medium);
    }
  `,
})
export class MetricsPage implements OnInit {
  private readonly api = inject(BoMetricsApi);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(I18n);

  protected readonly presets = PRESET_DAYS;
  readonly metrics = signal<BoMetrics | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Període de les dades que es mostren (el que ha retornat l'API). */
  readonly period = signal<Period>(defaultPeriod(todayLocal()));
  /** Per què no s'ha pogut aplicar el període del formulari. */
  readonly formErrorKey = signal<PeriodError | null>(null);
  private request = 0;

  readonly form = new FormGroup({
    from: new FormControl<DateValue | null>(this.period().from, { nonNullable: true }),
    to: new FormControl<DateValue | null>(this.period().to, { nonNullable: true }),
  });

  readonly preset = computed(() => presetOf(this.period(), todayLocal()));
  protected readonly scope = computed(
    () => this.metrics()?.scope ?? (this.auth.hasRole('ADMIN') ? 'ALL' : 'OWN'),
  );

  protected readonly periodText = computed(() => {
    if (!this.metrics()) return '';
    const period = this.period();
    const locale = this.i18n.lang();
    return this.i18n.plural('metrics.period.summary', periodDays(period), {
      from: shortDate(period.from, locale),
      to: shortDate(period.to, locale),
    });
  });

  protected readonly formError = computed(() => {
    const key = this.formErrorKey();
    return key ? this.i18n.t(`metrics.period.errors.${key}`) : null;
  });

  protected readonly tiles = computed(() => {
    const metrics = this.metrics();
    return metrics ? metricTiles(metrics, this.i18n.lang()) : [];
  });

  protected readonly usageAvailable = computed(() => {
    const metrics = this.metrics();
    return !!metrics && hasUsage(metrics.usage);
  });

  protected readonly appTiles = computed(() => {
    const metrics = this.metrics();
    return metrics ? usageTiles(metrics.usage, this.i18n.lang()) : [];
  });

  protected readonly screenRows = computed(() => {
    const metrics = this.metrics();
    return metrics ? usageRows(metrics.usage, this.i18n.lang()) : [];
  });

  protected readonly teleRows = computed(() => {
    const metrics = this.metrics();
    const locale = this.i18n.lang();
    if (!metrics) return [];
    return Object.values(TeleconsultationStatus).map((status) => ({
      key: status,
      label: TELECONSULTATION_STATUS_LABELS[locale][status],
      count: formatCount(metrics.teleconsultations[status] ?? 0, locale),
    }));
  });

  protected readonly teleTotal = computed(() => {
    const metrics = this.metrics();
    const total = metrics ? Object.values(metrics.teleconsultations).reduce((a, b) => a + b, 0) : 0;
    return formatCount(total, this.i18n.lang());
  });

  protected readonly alertRows = computed(() => {
    const metrics = this.metrics();
    const locale = this.i18n.lang();
    if (!metrics) return [];
    return Object.values(AlertType).map((type) => ({
      key: type,
      label: alertTypeLabel(type),
      count: formatCount(metrics.alerts[type] ?? 0, locale),
    }));
  });

  protected readonly alertTotal = computed(() => {
    const metrics = this.metrics();
    const total = metrics ? Object.values(metrics.alerts).reduce((a, b) => a + b, 0) : 0;
    return formatCount(total, this.i18n.lang());
  });

  ngOnInit(): Promise<void> {
    // Sense període: l'API fa servir els últims 30 dies en hora local i el retorna.
    return this.load();
  }

  /** Accés ràpid: els últims N dies fins avui. */
  applyPreset(days: number): Promise<void> {
    const period = lastDays(days, todayLocal());
    this.form.setValue(period);
    this.formErrorKey.set(null);
    return this.load(period);
  }

  apply(): Promise<void> {
    const value = this.form.getRawValue();
    const period = { from: isoDate(value.from), to: isoDate(value.to) };
    const error = periodError(period);
    this.formErrorKey.set(error);
    return error ? Promise.resolve() : this.load(period);
  }

  private async load(period?: Period): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.error.set(null);
    try {
      const metrics = await this.api.get(period);
      if (request !== this.request) return;
      this.metrics.set(metrics);
      this.period.set({ from: metrics.from, to: metrics.to });
      this.form.setValue({ from: metrics.from, to: metrics.to });
    } catch (error) {
      if (request === this.request) this.error.set(errorMessage(error));
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
