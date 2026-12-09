import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Answers } from '@e-rehab/shared';
import { IonButton, IonContent, IonRouterLink, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PlanApi } from './plan.api';
import { QuestionnaireFormComponent } from './questionnaire-form.component';

/**
 * Qüestionari final del pla (RF-15). S'hi arriba des de l'inici o des de l'enllaç del correu. Funciona
 * sense connexió: les preguntes surten del paquet i les respostes queden a la cua (ADR-086).
 */
@Component({
  selector: 'er-questionnaire',
  imports: [
    IonContent,
    IonSpinner,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    QuestionnaireFormComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'plan.questionnaire.title' | translate" backHref="/tabs/inici" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (outcome(); as done) {
          <h1 class="heading">{{ 'plan.questionnaire.thanks' | translate }}</h1>
          <p role="status">
            {{
              (done === 'queued' ? 'plan.questionnaire.queued' : 'plan.questionnaire.thanksText')
                | translate
            }}
          </p>
          <ion-button erButton expand="block" routerLink="/tabs/inici">{{
            'plan.questionnaire.backHome' | translate
          }}</ion-button>
        } @else if (pending.isLoading()) {
          <ion-spinner
            name="crescent"
            [attr.aria-label]="'plan.questionnaire.loading' | translate"
          />
        } @else if (current(); as item) {
          <h1 class="heading">{{ item.questionnaire.title }}</h1>
          <p>{{ 'plan.questionnaire.intro' | translate: { name: item.treatmentName } }}</p>
          @if (error(); as message) {
            <p class="error" role="alert">{{ message }}</p>
          }
          <er-questionnaire-form
            [questions]="item.questionnaire.questions"
            [busy]="busy()"
            (submitted)="send(item.questionnaire.id, $event)"
          />
        } @else if (loadError(); as message) {
          <p class="error" role="alert">{{ message }}</p>
          <ion-button erButton expand="block" routerLink="/tabs/inici">{{
            'plan.questionnaire.backHome' | translate
          }}</ion-button>
        } @else {
          <p role="status">{{ 'plan.questionnaire.none' | translate }}</p>
          <ion-button erButton expand="block" routerLink="/tabs/inici">{{
            'plan.questionnaire.backHome' | translate
          }}</ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .heading {
      margin: 0;
      text-align: center;
      font-size: 1.5rem;
      font-weight: 800;
    }
    .error {
      margin: 0;
      font-weight: 700;
      color: #ffd54f;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class QuestionnairePage {
  /** Pla al qual correspon (paràmetre de la ruta). */
  readonly planId = input.required<string>();

  private readonly api = inject(PlanApi);
  protected readonly pending = this.api.pendingQuestionnaires();
  protected readonly current = computed(
    () => this.pending.value()?.find((p) => p.planId === this.planId()) ?? null,
  );
  /** No s'han pogut llegir els qüestionaris (ni de la xarxa ni del dispositiu). */
  protected readonly loadError = computed(() => {
    const error = this.pending.error();
    return error ? errorMessage(error) : null;
  });
  protected readonly busy = signal(false);
  /** Enviat ara o desat a la cua per enviar-lo quan hi hagi connexió. */
  protected readonly outcome = signal<'applied' | 'queued' | null>(null);
  protected readonly error = signal<string | null>(null);

  async send(questionnaireId: string, answers: Answers): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await this.api.respond(questionnaireId, this.planId(), answers);
      this.outcome.set(result.status);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
