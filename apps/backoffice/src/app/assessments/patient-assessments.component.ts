import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { AssessmentView } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { shortDate } from '../plans/plan-labels';
import { AssessmentComparisonComponent } from './assessment-comparison.component';
import { assessmentKindLongLabel } from './assessment-labels';
import { BoAssessmentsApi, NEW_ASSESSMENT } from './bo-assessments.api';

/** De la més recent a la més antiga (per data de la valoració i, el mateix dia, per creació). */
export function newestFirst(list: readonly AssessmentView[]): AssessmentView[] {
  return [...list].sort(
    (a, b) => b.assessedOn.localeCompare(a.assessedOn) || b.createdAt.localeCompare(a.createdAt),
  );
}

/** Valoracions clíniques a la fitxa del pacient (RF-BO-5): llista, «Nova valoració» i comparativa. */
@Component({
  selector: 'er-patient-assessments',
  imports: [
    RouterLink,
    MatButtonModule,
    MatProgressSpinnerModule,
    AssessmentComparisonComponent,
    TranslatePipe,
  ],
  template: `
    <section aria-labelledby="assessments-title">
      <div class="title-row">
        <h2 id="assessments-title">{{ 'assessments.section.title' | translate }}</h2>
        <a mat-flat-button [routerLink]="['/pacients', patientId(), 'valoracions', newId]">{{
          'assessments.section.new' | translate
        }}</a>
      </div>
      @if (list.isLoading() && !list.value()) {
        <mat-spinner diameter="32" [attr.aria-label]="'assessments.section.loading' | translate" />
      } @else if (list.error()) {
        <p class="er-error" role="alert">{{ errorText() }}</p>
      } @else if (items().length === 0) {
        <p>{{ 'assessments.section.empty' | translate }}</p>
      } @else {
        <ul class="list" [attr.aria-label]="'assessments.section.listLabel' | translate">
          @for (item of items(); track item.id) {
            <li>
              <a [routerLink]="['/pacients', patientId(), 'valoracions', item.id]">{{
                item.title
              }}</a>
              @if (item.physio) {
                <span class="muted"> · {{ item.physio }}</span>
              }
            </li>
          }
        </ul>
        @if (comparison.error()) {
          <p class="er-error" role="alert">{{ comparisonError() }}</p>
        } @else if (comparison.isLoading() && !comparison.value()) {
          <mat-spinner
            diameter="32"
            [attr.aria-label]="'assessments.comparison.loading' | translate"
          />
        } @else {
          <er-assessment-comparison [comparison]="comparison.value()" />
        }
      }
    </section>
  `,
  styles: `
    .title-row {
      display: flex;
      align-items: center;
      gap: 1rem;
      max-width: 60rem;
    }
    h2 {
      font: var(--mat-sys-title-large);
      flex: 1;
    }
    .list {
      margin: 0;
      padding-left: 1.25rem;
      display: grid;
      gap: 0.35rem;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PatientAssessmentsComponent {
  readonly patientId = input.required<string>();

  private readonly api = inject(BoAssessmentsApi);
  private readonly i18n = inject(I18n);
  protected readonly newId = NEW_ASSESSMENT;

  protected readonly list = this.api.list(this.patientId);
  protected readonly comparison = this.api.comparison(this.patientId);
  protected readonly errorText = computed(() => errorMessage(this.list.error()));
  protected readonly comparisonError = computed(() => errorMessage(this.comparison.error()));

  protected readonly items = computed(() => {
    const locale = this.i18n.lang();
    return newestFirst(this.list.value() ?? []).map((a) => ({
      id: a.id,
      title: this.i18n.t('assessments.section.open', {
        kind: assessmentKindLongLabel(a.kind),
        date: shortDate(a.assessedOn, locale),
      }),
      physio: a.physio ? this.i18n.t('assessments.section.by', { name: a.physio.fullName }) : null,
    }));
  });
}
