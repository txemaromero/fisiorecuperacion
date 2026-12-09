import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { PlanView } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoPlansApi } from './bo-plans.api';
import { adherenceLabel, planStatusLabel, shortDate } from './plan-labels';

/** Plans del pacient a la seva fitxa (RF-BO-1/2): estat, fase actual i adherència. */
@Component({
  selector: 'er-patient-plans',
  imports: [RouterLink, MatCardModule, MatButtonModule, MatProgressSpinnerModule, TranslatePipe],
  template: `
    <section aria-labelledby="plans-title">
      <div class="title-row">
        <h2 id="plans-title">{{ 'plans.list.title' | translate }}</h2>
        <a mat-flat-button [routerLink]="['/pacients', patientId(), 'nou-pla']">{{
          'plans.list.newPlan' | translate
        }}</a>
      </div>
      @if (plans.isLoading()) {
        <mat-spinner diameter="32" [attr.aria-label]="'plans.list.loading' | translate" />
      } @else if (plans.error()) {
        <p class="er-error" role="alert">{{ errorText() }}</p>
      } @else {
        @for (plan of plans.value() ?? []; track plan.id) {
          <mat-card appearance="outlined">
            <mat-card-content>
              <h3>
                <a [routerLink]="['/plans', plan.id]">{{ title(plan) }}</a>
                <span class="status">{{ status(plan) }}</span>
              </h3>
              <p>{{ dates(plan) }}</p>
              @if (plan.currentPhase; as phase) {
                <p>
                  {{
                    'plans.list.currentPhase'
                      | translate: { current: phase.order + 1, total: plan.phases.length }
                  }}
                </p>
              }
              <p>
                {{
                  'plans.list.progress'
                    | translate
                      : {
                          done: plan.progress.done,
                          total: plan.progress.total,
                          missed: plan.progress.missed,
                          adherence: adherence(plan),
                        }
                }}
              </p>
              <p>{{ 'plans.list.streak' | translate: { streak: streak(plan) } }}</p>
              @if (plan.finalQuestionnaire.requested) {
                <p class="final">
                  {{
                    (plan.finalQuestionnaire.answered
                      ? 'plans.list.finalAnswered'
                      : 'plans.list.finalPending'
                    ) | translate
                  }}
                </p>
              }
            </mat-card-content>
          </mat-card>
        } @empty {
          <p>{{ 'plans.list.empty' | translate }}</p>
        }
      }
    </section>
  `,
  styles: `
    .title-row {
      display: flex;
      align-items: center;
      gap: 1rem;
      max-width: 40rem;
    }
    h2 {
      font: var(--mat-sys-title-large);
      flex: 1;
    }
    h3 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    .status {
      margin-left: 0.75rem;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
    }
    mat-card {
      max-width: 40rem;
      margin-bottom: 0.75rem;
    }
    p {
      margin: 0.25rem 0;
    }
    .final {
      font-weight: 600;
    }
  `,
})
export class PatientPlansComponent {
  readonly patientId = input.required<string>();
  private readonly i18n = inject(I18n);
  protected readonly plans = inject(BoPlansApi).patientPlans(this.patientId);
  protected readonly errorText = computed(() => errorMessage(this.plans.error()));

  protected title(plan: PlanView): string {
    return plan.phases.map((p) => p.treatment.name).join(' → ');
  }

  protected status(plan: PlanView): string {
    return planStatusLabel(plan.status);
  }

  protected dates(plan: PlanView): string {
    const locale = this.i18n.lang();
    return this.i18n.t('plans.period', {
      start: shortDate(plan.startDate, locale),
      end: shortDate(plan.endDate, locale),
      physio: plan.physio.fullName,
    });
  }

  protected adherence(plan: PlanView): string {
    return adherenceLabel(plan);
  }

  /** «3 dies»: dies seguits amb totes les sessions fetes. */
  protected streak(plan: PlanView): string {
    return this.i18n.plural('plans.detail.stats.streakDays', plan.progress.streak);
  }
}
