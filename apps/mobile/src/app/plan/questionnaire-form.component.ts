import { Component, input, model, output, signal } from '@angular/core';
import {
  type Answers,
  type AnswerValue,
  type QuestionView,
  validateAnswers,
} from '@e-rehab/shared';
import { IonButton } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { ErButtonDirective } from '../ui/er-button.directive';
import { RatingSliderComponent } from '../ui/rating-slider.component';

/**
 * Renderitzador genèric d'un qüestionari (RF-15, ADR-034): escala, sí/no, text i opció única. Valida
 * amb la mateixa funció que l'API i, si falta alguna resposta, ho diu a cada pregunta.
 */
@Component({
  selector: 'er-questionnaire-form',
  imports: [IonButton, RatingSliderComponent, ErButtonDirective, TranslatePipe],
  template: `
    <form class="er-stack" novalidate (submit)="$event.preventDefault(); submit()">
      @for (question of questions(); track question.id; let i = $index) {
        <div class="question" [class.invalid]="invalid().includes(question.id)">
          @switch (question.type) {
            @case ('SCALE') {
              <er-rating-slider
                [label]="number(i) + question.label"
                [min]="question.min ?? 1"
                [max]="question.max ?? 10"
                [minLabel]="question.minLabel ?? ''"
                [maxLabel]="question.maxLabel ?? ''"
                [value]="scale(question.id)"
                (valueChange)="set(question.id, $event)"
              />
            }
            @case ('YES_NO') {
              <fieldset>
                <legend>{{ number(i) + question.label }}</legend>
                <div class="choices">
                  <ion-button
                    erButton
                    [pressed]="true"
                    [selected]="answers()[question.id] === true"
                    (click)="set(question.id, true)"
                    >{{ 'common.yes' | translate }}</ion-button
                  >
                  <ion-button
                    erButton
                    [pressed]="true"
                    [selected]="answers()[question.id] === false"
                    (click)="set(question.id, false)"
                    >{{ 'common.no' | translate }}</ion-button
                  >
                </div>
              </fieldset>
            }
            @case ('TEXT') {
              <label class="text">
                <span
                  >{{ number(i) + question.label
                  }}{{
                    question.required ? '' : ' ' + ('plan.questionnaire.optional' | translate)
                  }}</span
                >
                <textarea
                  rows="4"
                  [attr.maxlength]="question.maxLength ?? 2000"
                  [value]="answers()[question.id] ?? ''"
                  (input)="set(question.id, textOf($event))"
                ></textarea>
              </label>
            }
            @case ('SINGLE_CHOICE') {
              <fieldset>
                <legend>{{ number(i) + question.label }}</legend>
                @for (option of question.options ?? []; track option.value) {
                  <label class="option">
                    <input
                      type="radio"
                      [name]="question.id"
                      [value]="option.value"
                      [checked]="answers()[question.id] === option.value"
                      (change)="set(question.id, option.value)"
                    />
                    {{ option.label }}
                  </label>
                }
              </fieldset>
            }
          }
          @if (invalid().includes(question.id)) {
            <p class="error">{{ 'plan.questionnaire.required' | translate }}</p>
          }
        </div>
      }

      @if (invalid().length) {
        <p class="error" role="alert">{{ 'plan.questionnaire.missing' | translate }}</p>
      }
      <ion-button erButton expand="block" type="submit" [disabled]="busy()">{{
        submitLabel() ?? ('plan.questionnaire.submit' | translate)
      }}</ion-button>
    </form>
  `,
  styles: `
    .question {
      display: grid;
      gap: 0.25rem;
      padding: 0.75rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 25%);
    }
    .question.invalid {
      box-shadow: 0 0 0 3px #ffd54f inset;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend,
    .text span {
      margin-bottom: 0.5rem;
      font-weight: 700;
      font-size: 1.1rem;
    }
    .choices {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }
    .text {
      display: grid;
      gap: 0.5rem;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.75rem;
      border: 0;
      border-radius: 12px;
      background: rgb(255 255 255 / 94%);
      color: var(--er-near-black);
      font: inherit;
    }
    textarea:focus-visible,
    input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    .option {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 44px;
    }
    .option input {
      width: 1.25rem;
      height: 1.25rem;
      accent-color: #ffffff;
    }
    .error {
      margin: 0;
      font-weight: 700;
      color: #ffd54f;
    }
  `,
})
export class QuestionnaireFormComponent {
  readonly questions = input.required<readonly QuestionView[]>();
  readonly answers = model<Answers>({});
  readonly busy = input(false);
  /** Text del botó d'enviar (per defecte, «Enviar» en l'idioma de la app). */
  readonly submitLabel = input<string | null>(null);
  readonly submitted = output<Answers>();

  /** Ids de les preguntes amb error (després d'intentar enviar). */
  readonly invalid = signal<string[]>([]);

  protected number(i: number): string {
    return `${i + 1}. `;
  }

  protected scale(id: string): number | null {
    const value = this.answers()[id];
    return typeof value === 'number' ? value : null;
  }

  protected textOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  set(id: string, value: AnswerValue | null): void {
    this.answers.update((current) => {
      const next = { ...current };
      if (value === null || value === '') {
        delete next[id];
      } else {
        next[id] = value;
      }
      return next;
    });
    if (this.invalid().includes(id)) this.invalid.update((ids) => ids.filter((x) => x !== id));
  }

  submit(): void {
    const answers = this.answers();
    const invalid = validateAnswers(this.questions(), answers);
    this.invalid.set(invalid);
    if (invalid.length === 0) this.submitted.emit(answers);
  }
}
