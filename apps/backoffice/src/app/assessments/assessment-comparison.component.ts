import { Component, computed, inject, input } from '@angular/core';
import type { AssessmentComparison } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { shortDate } from '../plans/plan-labels';
import {
  comparisonChange,
  comparisonChangeLabel,
  comparisonDelta,
  comparisonRowLabel,
  comparisonValue,
} from './assessment-labels';

/**
 * Comparativa de la valoració inicial amb l'última (final o, si no n'hi ha, de seguiment), RF-BO-5:
 * diferència i evolució de cada mesura, amb text («Millora», «Empitjora») i no només amb color.
 */
@Component({
  selector: 'er-assessment-comparison',
  imports: [TranslatePipe],
  template: `
    <section data-testid="assessment-comparison" aria-labelledby="assessment-comparison-title">
      <h3 id="assessment-comparison-title">{{ 'assessments.comparison.title' | translate }}</h3>
      @if (!comparison()?.initial) {
        <p role="status">{{ 'assessments.comparison.needInitial' | translate }}</p>
      } @else if (!comparison()?.latest) {
        <p role="status">{{ 'assessments.comparison.needLatest' | translate }}</p>
      } @else if (rows().length === 0) {
        <p role="status">{{ 'assessments.comparison.noRows' | translate }}</p>
      } @else {
        <div
          class="er-table-scroll"
          role="region"
          tabindex="0"
          aria-labelledby="assessment-comparison-title"
        >
          <table class="er-table">
            <caption>
              {{
                caption()
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">{{ 'assessments.comparison.columns.metric' | translate }}</th>
                <th scope="col">{{ 'assessments.comparison.columns.initial' | translate }}</th>
                <th scope="col">{{ 'assessments.comparison.columns.latest' | translate }}</th>
                <th scope="col">{{ 'assessments.comparison.columns.delta' | translate }}</th>
                <th scope="col">{{ 'assessments.comparison.columns.change' | translate }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track $index) {
                <tr>
                  <th scope="row">{{ row.label }}</th>
                  <td>{{ row.initial }}</td>
                  <td>{{ row.latest }}</td>
                  <td>{{ row.delta }}</td>
                  <td [class]="'change ' + row.change" [attr.data-change]="row.change">
                    @if (row.change === 'better') {
                      <span aria-hidden="true">▲</span>
                    } @else if (row.change === 'worse') {
                      <span aria-hidden="true">▼</span>
                    }
                    {{ row.changeLabel }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    h3 {
      margin: 1rem 0 0.5rem;
      font: var(--mat-sys-title-small);
    }
    .er-table {
      border-collapse: collapse;
      width: 100%;
      max-width: 60rem;
    }
    caption {
      text-align: left;
      padding-bottom: 0.5rem;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .er-table th,
    .er-table td {
      padding: 0.5rem 0.75rem;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    .er-table tbody th {
      font-weight: 500;
    }
    .change {
      font-weight: 600;
      white-space: nowrap;
    }
    .change.better {
      color: var(--mat-sys-primary);
    }
    .change.worse {
      color: var(--mat-sys-error);
    }
    .change.same,
    .change.none {
      color: var(--mat-sys-on-surface-variant);
      font-weight: 400;
    }
  `,
})
export class AssessmentComparisonComponent {
  readonly comparison = input<AssessmentComparison | null | undefined>(null);

  private readonly i18n = inject(I18n);

  protected readonly caption = computed(() => {
    const c = this.comparison();
    if (!c?.initial || !c.latest) return '';
    const locale = this.i18n.lang();
    return this.i18n.t('assessments.comparison.caption', {
      initial: shortDate(c.initial.assessedOn, locale),
      latest: this.i18n.t(`assessments.comparison.latestKind.${c.latest.kind}`),
      date: shortDate(c.latest.assessedOn, locale),
    });
  });

  /** Files amb algun valor (les mètriques que no s'han valorat a cap de les dues no es mostren). */
  protected readonly rows = computed(() => {
    const c = this.comparison();
    if (!c?.initial || !c.latest) return [];
    const locale = this.i18n.lang();
    const scaleMax = c.latest.data.specificScale?.max ?? c.initial.data.specificScale?.max ?? null;
    return c.rows
      .filter((row) => row.initial !== null || row.latest !== null)
      .map((row) => {
        const max = row.metric === 'specificScale' ? scaleMax : null;
        return {
          label: comparisonRowLabel(row),
          initial: comparisonValue(row, row.initial, max, locale),
          latest: comparisonValue(row, row.latest, max, locale),
          delta: comparisonDelta(row, locale),
          change: comparisonChange(row),
          changeLabel: comparisonChangeLabel(row),
        };
      });
  });
}
