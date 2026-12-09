import { HttpClient, httpResource } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import {
  type BoQuestionnaireVersion,
  type I18nText,
  type Locale,
  type QuestionnaireVersionInput,
  type QuestionType,
  resolveQuestion,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom, map } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import type { Texts } from '../i18n/define';
import { DICTIONARIES } from '../i18n/dictionaries';
import { I18n } from '../i18n/i18n.service';
import {
  emptyOption,
  emptyQuestion,
  emptyText,
  errorText,
  type I18nDraft,
  MAX_QUESTIONS,
  nextVersion,
  type OptionDraft,
  type QuestionDraft,
  questionErrors,
  QUESTION_TYPES,
  serverErrorPaths,
  textOf,
  toDraft,
  toInput,
  toTemplate,
  validateQuestionnaire,
} from './questionnaire-builder';

type I18nForm = FormGroup<{
  ca: FormControl<string>;
  es: FormControl<string>;
  en: FormControl<string>;
}>;
type OptionForm = FormGroup<{ value: FormControl<string>; label: I18nForm }>;
type QuestionForm = FormGroup<{
  id: FormControl<string>;
  type: FormControl<QuestionType>;
  required: FormControl<boolean>;
  label: I18nForm;
  min: FormControl<number | null>;
  max: FormControl<number | null>;
  minLabel: I18nForm;
  maxLabel: I18nForm;
  maxLength: FormControl<number | null>;
  options: FormArray<OptionForm>;
}>;

const text = (value = '') => new FormControl(value, { nonNullable: true });

function i18nForm(value: I18nDraft): I18nForm {
  return new FormGroup({ ca: text(value.ca), es: text(value.es), en: text(value.en) });
}

function optionForm(option: OptionDraft): OptionForm {
  return new FormGroup({ value: text(option.value), label: i18nForm(option.label) });
}

function questionForm(question: QuestionDraft): QuestionForm {
  return new FormGroup({
    id: text(question.id),
    type: new FormControl<QuestionType>(question.type, { nonNullable: true }),
    required: new FormControl(question.required, { nonNullable: true }),
    label: i18nForm(question.label),
    min: new FormControl<number | null>(question.min),
    max: new FormControl<number | null>(question.max),
    minLabel: i18nForm(question.minLabel),
    maxLabel: i18nForm(question.maxLabel),
    maxLength: new FormControl<number | null>(question.maxLength),
    options: new FormArray(question.options.map(optionForm)),
  });
}

/** Un text de la vista prèvia en l'idioma de la vista prèvia (no el del backoffice). */
function previewText(locale: Locale, key: string, params: Record<string, string | number> = {}) {
  let node: Texts | string | undefined = DICTIONARIES[locale];
  for (const part of ['questionnaires', 'preview', key]) {
    node = typeof node === 'object' ? node[part] : undefined;
  }
  const template = typeof node === 'string' ? node : key;
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params[name] ?? ''));
}

const localizedIn = (value: I18nText, locale: Locale) => value[locale]?.trim() || value.ca;

/**
 * Qüestionaris (ADR-034, ADR-063; només l'administració): la versió vigent del qüestionari final i les
 * anteriors, amb les respostes de cadascuna, i el constructor d'una versió nova a partir d'una altra
 * (preguntes d'escala, sí/no, text i opció única, en tres idiomes), amb vista prèvia. Publicar-la la
 * fa vigent; les respostes antigues continuen lligades a la seva versió.
 */
@Component({
  selector: 'er-questionnaires-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'questionnaires.title' | translate }}</h1>
    <p class="intro">{{ 'questionnaires.intro' | translate }}</p>

    @if (list.isLoading() && !list.hasValue()) {
      <mat-spinner diameter="32" [attr.aria-label]="'questionnaires.loading' | translate" />
    } @else if (list.error()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else {
      <section aria-labelledby="current-version">
        <h2 id="current-version">{{ 'questionnaires.current.title' | translate }}</h2>
        @if (active(); as current) {
          <div class="card" data-testid="questionnaire-current">
            <p class="card-title">{{ localizedText(current.title) }}</p>
            <p class="meta">{{ versionMeta(current) }}</p>
            <ol class="summary">
              @for (question of current.questions; track question.id) {
                <li>
                  {{ localizedText(question.label) }}
                  <span class="type">· {{ typeLabel(question.type) }}</span>
                  @if (!question.required) {
                    <span class="type">· {{ 'questionnaires.optional' | translate }}</span>
                  }
                </li>
              }
            </ol>
          </div>
        } @else {
          <p>{{ 'questionnaires.current.none' | translate }}</p>
        }
        @if (!building()) {
          <button
            mat-flat-button
            type="button"
            data-testid="questionnaire-new"
            (click)="startFrom(active())"
          >
            {{ 'questionnaires.current.newVersion' | translate }}
          </button>
        }
      </section>

      @if (building()) {
        <section class="builder" aria-labelledby="builder-title">
          <h2 id="builder-title" tabindex="-1">
            {{ 'questionnaires.builder.title' | translate }}
          </h2>
          @if (basedOn(); as version) {
            <p class="hint">{{ 'questionnaires.builder.basedOn' | translate: { version } }}</p>
          }
          <form [formGroup]="form" (ngSubmit)="publish()" novalidate class="form">
            <mat-form-field appearance="outline" class="version">
              <mat-label>{{ 'questionnaires.builder.version' | translate }}</mat-label>
              <input matInput formControlName="version" data-testid="questionnaire-version" />
              <mat-hint>{{ 'questionnaires.builder.versionHint' | translate }}</mat-hint>
            </mat-form-field>

            <fieldset formGroupName="title">
              <legend>{{ 'questionnaires.builder.questionnaireTitle' | translate }}</legend>
              <div class="languages">
                @for (locale of locales; track locale) {
                  <mat-form-field appearance="outline">
                    <mat-label>{{ 'questionnaires.languages.' + locale | translate }}</mat-label>
                    <input
                      matInput
                      maxlength="200"
                      [formControlName]="locale"
                      [attr.lang]="locale"
                      [attr.data-testid]="'questionnaire-title-' + locale"
                    />
                  </mat-form-field>
                }
              </div>
            </fieldset>

            <div formArrayName="questions" class="questions">
              @for (
                question of questions.controls;
                track question;
                let i = $index;
                let first = $first;
                let last = $last
              ) {
                <div class="question" [formGroupName]="i">
                  <div class="question-head">
                    <h3 [id]="'question-' + i">
                      {{ 'questionnaires.builder.question' | translate: { number: i + 1 } }}
                    </h3>
                    <span class="move">
                      <button
                        mat-icon-button
                        type="button"
                        [attr.data-question-move]="i + ':up'"
                        [disabled]="first"
                        [attr.aria-label]="
                          'questionnaires.builder.moveUp' | translate: { number: i + 1 }
                        "
                        (click)="moveQuestion(i, -1)"
                      >
                        <span aria-hidden="true">▲</span>
                      </button>
                      <button
                        mat-icon-button
                        type="button"
                        [attr.data-question-move]="i + ':down'"
                        [disabled]="last"
                        [attr.aria-label]="
                          'questionnaires.builder.moveDown' | translate: { number: i + 1 }
                        "
                        (click)="moveQuestion(i, 1)"
                      >
                        <span aria-hidden="true">▼</span>
                      </button>
                      <button
                        mat-button
                        type="button"
                        [attr.aria-label]="
                          'questionnaires.builder.removeQuestion' | translate: { number: i + 1 }
                        "
                        (click)="removeQuestion(i)"
                      >
                        {{ 'common.actions.remove' | translate }}
                      </button>
                    </span>
                  </div>

                  <div class="row">
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'questionnaires.builder.id' | translate }}</mat-label>
                      <input
                        matInput
                        formControlName="id"
                        maxlength="40"
                        [attr.data-testid]="'question-id-' + i"
                      />
                      <mat-hint>{{ 'questionnaires.builder.idHint' | translate }}</mat-hint>
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>{{ 'questionnaires.builder.type' | translate }}</mat-label>
                      <mat-select
                        formControlName="type"
                        [attr.data-testid]="'question-type-' + i"
                        (selectionChange)="typeChanged(i)"
                      >
                        @for (type of types; track type) {
                          <mat-option [value]="type">{{ typeLabel(type) }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>
                    <mat-checkbox formControlName="required">{{
                      'questionnaires.builder.required' | translate
                    }}</mat-checkbox>
                  </div>

                  <fieldset formGroupName="label">
                    <legend>{{ 'questionnaires.builder.label' | translate }}</legend>
                    <div class="languages">
                      @for (locale of locales; track locale) {
                        <mat-form-field appearance="outline">
                          <mat-label>{{
                            'questionnaires.languages.' + locale | translate
                          }}</mat-label>
                          <input
                            matInput
                            maxlength="500"
                            [formControlName]="locale"
                            [attr.lang]="locale"
                            [attr.data-testid]="'question-label-' + i + '-' + locale"
                          />
                        </mat-form-field>
                      }
                    </div>
                  </fieldset>

                  @switch (question.controls.type.value) {
                    @case ('SCALE') {
                      <div class="row">
                        <mat-form-field appearance="outline" class="number">
                          <mat-label>{{ 'questionnaires.builder.min' | translate }}</mat-label>
                          <input matInput type="number" formControlName="min" />
                        </mat-form-field>
                        <mat-form-field appearance="outline" class="number">
                          <mat-label>{{ 'questionnaires.builder.max' | translate }}</mat-label>
                          <input matInput type="number" formControlName="max" />
                        </mat-form-field>
                      </div>
                      @for (end of scaleEnds; track end) {
                        <fieldset [formGroupName]="end">
                          <legend>{{ 'questionnaires.builder.' + end | translate }}</legend>
                          <div class="languages">
                            @for (locale of locales; track locale) {
                              <mat-form-field appearance="outline">
                                <mat-label>{{
                                  'questionnaires.languages.' + locale | translate
                                }}</mat-label>
                                <input
                                  matInput
                                  maxlength="100"
                                  [formControlName]="locale"
                                  [attr.lang]="locale"
                                />
                              </mat-form-field>
                            }
                          </div>
                        </fieldset>
                      }
                    }
                    @case ('TEXT') {
                      <mat-form-field appearance="outline">
                        <mat-label>{{ 'questionnaires.builder.maxLength' | translate }}</mat-label>
                        <input
                          matInput
                          type="number"
                          min="1"
                          max="4000"
                          formControlName="maxLength"
                        />
                        <mat-hint>{{
                          'questionnaires.builder.maxLengthHint' | translate
                        }}</mat-hint>
                      </mat-form-field>
                    }
                    @case ('SINGLE_CHOICE') {
                      <div formArrayName="options" class="options">
                        <h4>{{ 'questionnaires.builder.options' | translate }}</h4>
                        @for (
                          option of question.controls.options.controls;
                          track option;
                          let j = $index;
                          let firstOption = $first;
                          let lastOption = $last
                        ) {
                          <fieldset [formGroupName]="j">
                            <legend>
                              {{ 'questionnaires.builder.option' | translate: { number: j + 1 } }}
                            </legend>
                            <div class="languages">
                              <mat-form-field appearance="outline">
                                <mat-label>{{
                                  'questionnaires.builder.optionValue' | translate
                                }}</mat-label>
                                <input matInput formControlName="value" maxlength="40" />
                              </mat-form-field>
                              <ng-container formGroupName="label">
                                @for (locale of locales; track locale) {
                                  <mat-form-field appearance="outline">
                                    <mat-label>{{
                                      'questionnaires.languages.' + locale | translate
                                    }}</mat-label>
                                    <input
                                      matInput
                                      maxlength="200"
                                      [formControlName]="locale"
                                      [attr.lang]="locale"
                                    />
                                  </mat-form-field>
                                }
                              </ng-container>
                            </div>
                            <span class="move">
                              <button
                                mat-icon-button
                                type="button"
                                [disabled]="firstOption"
                                [attr.aria-label]="
                                  'questionnaires.builder.moveOptionUp'
                                    | translate: { number: j + 1, question: i + 1 }
                                "
                                (click)="moveOption(i, j, -1)"
                              >
                                <span aria-hidden="true">▲</span>
                              </button>
                              <button
                                mat-icon-button
                                type="button"
                                [disabled]="lastOption"
                                [attr.aria-label]="
                                  'questionnaires.builder.moveOptionDown'
                                    | translate: { number: j + 1, question: i + 1 }
                                "
                                (click)="moveOption(i, j, 1)"
                              >
                                <span aria-hidden="true">▼</span>
                              </button>
                              <button
                                mat-button
                                type="button"
                                [attr.aria-label]="
                                  'questionnaires.builder.removeOption'
                                    | translate: { number: j + 1, question: i + 1 }
                                "
                                (click)="removeOption(i, j)"
                              >
                                {{ 'common.actions.remove' | translate }}
                              </button>
                            </span>
                          </fieldset>
                        }
                        <button mat-stroked-button type="button" (click)="addOption(i)">
                          {{ 'questionnaires.builder.addOption' | translate }}
                        </button>
                      </div>
                    }
                  }

                  @if (errorsFor(i); as messages) {
                    @if (messages.length > 0) {
                      <ul class="er-error question-errors">
                        @for (message of messages; track message) {
                          <li>{{ message }}</li>
                        }
                      </ul>
                    }
                  }
                </div>
              }
            </div>

            @if (questions.length < maxQuestions) {
              <button
                mat-stroked-button
                type="button"
                class="add-question"
                data-testid="question-add"
                (click)="addQuestion()"
              >
                {{ 'questionnaires.builder.addQuestion' | translate }}
              </button>
            }
            <p class="er-visually-hidden" role="status">{{ listStatus() }}</p>

            @if (summary().length > 0) {
              <div
                class="er-error error-summary"
                role="alert"
                tabindex="-1"
                data-testid="questionnaire-errors"
              >
                <p>{{ 'questionnaires.builder.fix' | translate }}</p>
                <ul>
                  @for (message of summary(); track message) {
                    <li>{{ message }}</li>
                  }
                </ul>
              </div>
            }
            @if (error(); as message) {
              <p class="er-error" role="alert">{{ message }}</p>
            }
            <p class="hint">{{ 'questionnaires.builder.publishHint' | translate }}</p>
            <div class="actions">
              <button
                mat-flat-button
                type="submit"
                data-testid="questionnaire-publish"
                [disabled]="busy()"
              >
                {{ 'questionnaires.builder.publish' | translate }}
              </button>
              <button
                mat-stroked-button
                type="button"
                data-testid="questionnaire-preview"
                [attr.aria-expanded]="preview()"
                (click)="preview.set(!preview())"
              >
                {{
                  (preview()
                    ? 'questionnaires.builder.hidePreview'
                    : 'questionnaires.builder.showPreview'
                  ) | translate
                }}
              </button>
              <button mat-button type="button" (click)="cancel()">
                {{ 'common.actions.cancel' | translate }}
              </button>
            </div>
          </form>

          @if (preview()) {
            <section
              class="preview"
              aria-labelledby="preview-title"
              data-testid="questionnaire-preview-panel"
            >
              <h3 id="preview-title">{{ 'questionnaires.preview.title' | translate }}</h3>
              <mat-button-toggle-group
                [value]="previewLocale()"
                [attr.aria-label]="'questionnaires.preview.language' | translate"
                (change)="previewLocale.set($event.value)"
              >
                @for (locale of locales; track locale) {
                  <mat-button-toggle [value]="locale">{{
                    'questionnaires.languages.' + locale | translate
                  }}</mat-button-toggle>
                }
              </mat-button-toggle-group>
              <div class="screen" [attr.lang]="previewLocale()">
                <p class="preview-title">{{ previewTitle() }}</p>
                <ol class="preview-questions">
                  @for (question of previewQuestions(); track $index) {
                    <li>
                      <p class="preview-label">
                        {{ question.label || previewEmpty() }}
                        @if (question.required) {
                          <span class="required">({{ question.requiredText }})</span>
                        }
                      </p>
                      @switch (question.type) {
                        @case ('SCALE') {
                          <p class="er-visually-hidden">{{ question.scaleText }}</p>
                          <div class="scale" aria-hidden="true">
                            @for (value of question.values; track value) {
                              <span class="scale-value">{{ value }}</span>
                            }
                          </div>
                          @if (question.minLabel || question.maxLabel) {
                            <p class="ends">
                              <span>{{ question.minLabel }}</span>
                              <span>{{ question.maxLabel }}</span>
                            </p>
                          }
                        }
                        @case ('YES_NO') {
                          <p class="choices">
                            <span class="choice">{{ question.yes }}</span>
                            <span class="choice">{{ question.no }}</span>
                          </p>
                        }
                        @case ('TEXT') {
                          <p class="text-box">{{ question.textHint }}</p>
                        }
                        @case ('SINGLE_CHOICE') {
                          <ul class="options-preview">
                            @for (option of question.options; track $index) {
                              <li>
                                <span aria-hidden="true">○</span>
                                {{ option.label || previewEmpty() }}
                              </li>
                            }
                          </ul>
                        }
                      }
                    </li>
                  }
                </ol>
              </div>
            </section>
          }
        </section>
      }

      <section aria-labelledby="previous-versions">
        <h2 id="previous-versions">{{ 'questionnaires.previous.title' | translate }}</h2>
        @if (previous().length === 0) {
          <p>{{ 'questionnaires.previous.none' | translate }}</p>
        } @else {
          <table
            mat-table
            [dataSource]="previous()"
            [attr.aria-label]="'questionnaires.previous.title' | translate"
          >
            <ng-container matColumnDef="version">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.version' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">{{ v.version }}</td>
            </ng-container>
            <ng-container matColumnDef="title">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.title' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">{{ localizedText(v.title) }}</td>
            </ng-container>
            <ng-container matColumnDef="createdAt">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.createdAt' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">{{ date(v.createdAt) }}</td>
            </ng-container>
            <ng-container matColumnDef="questions">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.questions' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">{{ v.questions.length }}</td>
            </ng-container>
            <ng-container matColumnDef="responses">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.responses' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">{{ v.responses }}</td>
            </ng-container>
            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'questionnaires.columns.actions' | translate }}
              </th>
              <td mat-cell *matCellDef="let v">
                <button
                  mat-button
                  type="button"
                  [disabled]="building()"
                  [attr.aria-label]="
                    'questionnaires.previous.startFromLabel' | translate: { version: v.version }
                  "
                  (click)="startFrom(v)"
                >
                  {{ 'questionnaires.previous.startFrom' | translate }}
                </button>
              </td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
          </table>
        }
      </section>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 1.5rem 0 0.5rem;
      font: var(--mat-sys-title-large);
    }
    h3 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    h4 {
      margin: 0;
      font: var(--mat-sys-title-small);
    }
    .intro,
    .hint {
      max-width: 60rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .card,
    .builder,
    .question,
    .preview {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
      padding: 1rem;
      max-width: 60rem;
    }
    .card {
      margin-bottom: 1rem;
    }
    .card-title {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .meta,
    .type {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .summary {
      margin: 0.5rem 0 0;
      padding-left: 1.5rem;
    }
    .builder {
      margin-top: 1rem;
    }
    .builder h2 {
      margin-top: 0;
    }
    .form,
    .questions {
      display: grid;
      gap: 1rem;
    }
    .version {
      width: 14rem;
    }
    fieldset {
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      margin: 0;
      padding: 0.5rem 1rem 0;
    }
    legend {
      padding: 0 0.25rem;
      font: var(--mat-sys-title-small);
    }
    .languages,
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 1rem;
    }
    .languages mat-form-field {
      flex: 1;
      min-width: 12rem;
    }
    .number {
      width: 8rem;
    }
    .question {
      display: grid;
      gap: 0.75rem;
    }
    .question-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .move {
      display: inline-flex;
      align-items: center;
    }
    .options {
      display: grid;
      gap: 0.75rem;
    }
    .question-errors {
      margin: 0;
      padding-left: 1.25rem;
    }
    .error-summary p {
      margin: 0;
    }
    .error-summary ul {
      margin: 0.25rem 0 0;
    }
    .add-question {
      justify-self: start;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .preview {
      margin-top: 1rem;
      display: grid;
      gap: 0.75rem;
    }
    .screen {
      max-width: 26rem;
      padding: 1rem;
      border-radius: 16px;
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface);
    }
    .preview-title {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    .preview-questions {
      margin: 0;
      padding-left: 1.25rem;
      display: grid;
      gap: 1rem;
    }
    .preview-label {
      margin: 0 0 0.25rem;
      font-weight: 600;
    }
    .required {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .scale {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
    .scale-value,
    .choice {
      min-width: 2rem;
      padding: 0.25rem 0.5rem;
      text-align: center;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
    }
    .choices {
      display: flex;
      gap: 0.5rem;
      margin: 0;
    }
    .ends {
      display: flex;
      justify-content: space-between;
      margin: 0.25rem 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .text-box {
      margin: 0;
      padding: 0.75rem;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
      color: var(--mat-sys-on-surface-variant);
    }
    .options-preview {
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class QuestionnairesPage {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly locales = SUPPORTED_LOCALES;
  protected readonly types = QUESTION_TYPES;
  protected readonly maxQuestions = MAX_QUESTIONS;
  protected readonly scaleEnds = ['minLabel', 'maxLabel'] as const;
  protected readonly columns = [
    'version',
    'title',
    'createdAt',
    'questions',
    'responses',
    'actions',
  ];

  protected readonly list = httpResource<BoQuestionnaireVersion[]>(
    () => `${this.api}/bo/questionnaires`,
  );
  protected readonly loadError = computed(() => errorMessage(this.list.error()));
  /** Versions del qüestionari final, de la més nova a la més antiga. */
  private readonly finals = computed(() =>
    (this.list.hasValue() ? this.list.value() : [])
      .filter((v) => v.kind === 'FINAL')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );
  protected readonly active = computed(() => this.finals().find((v) => v.active) ?? null);
  protected readonly previous = computed(() => this.finals().filter((v) => !v.active));

  readonly form = new FormGroup({
    version: text(),
    title: i18nForm(emptyText()),
    questions: new FormArray<QuestionForm>([]),
  });
  protected get questions(): FormArray<QuestionForm> {
    return this.form.controls.questions;
  }

  /** El formulari com a dades del constructor (es torna a calcular a cada canvi). */
  private readonly draft = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    {
      initialValue: this.form.getRawValue(),
    },
  );

  protected readonly building = signal(false);
  protected readonly basedOn = signal<string | null>(null);
  protected readonly preview = signal(false);
  protected readonly previewLocale = signal<Locale>('ca');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly listStatus = signal('');
  private readonly attempted = signal(false);
  private readonly serverErrors = signal<string[]>([]);

  /** Errades de les regles (les mateixes que l'API), visibles després del primer intent. */
  private readonly errors = computed(() => {
    const versions = this.finals().map((v) => v.version);
    const client = this.attempted() ? validateQuestionnaire(this.draft(), versions) : [];
    return [...new Set([...client, ...this.serverErrors()])];
  });
  protected readonly summary = computed(() => {
    this.i18n.lang();
    return this.errors().map(errorText);
  });

  protected readonly previewTitle = computed(() =>
    localizedIn(textOf(this.draft().title), this.previewLocale()),
  );
  protected readonly previewQuestions = computed(() => {
    const locale = this.previewLocale();
    return this.draft().questions.map((draft) => {
      const question = resolveQuestion(toTemplate(draft), locale);
      const min = question.min ?? 1;
      const max = question.max ?? 10;
      const values =
        question.type === 'SCALE' && Number.isInteger(min) && Number.isInteger(max) && max > min
          ? Array.from({ length: Math.min(max - min, 100) + 1 }, (_, i) => min + i)
          : [];
      return {
        ...question,
        values,
        requiredText: previewText(locale, 'required'),
        scaleText: previewText(locale, 'scale', { min, max }),
        yes: previewText(locale, 'yes'),
        no: previewText(locale, 'no'),
        textHint: question.maxLength
          ? previewText(locale, 'textLimit', { max: question.maxLength })
          : previewText(locale, 'text'),
      };
    });
  });
  protected readonly previewEmpty = computed(() => previewText(this.previewLocale(), 'empty'));

  constructor() {
    // Una errada del servidor deixa de valer quan es canvia el formulari.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.serverErrors().length > 0) this.serverErrors.set([]);
    });
  }

  protected localizedText(value: I18nText): string {
    return localizedIn(value, this.i18n.lang());
  }

  protected typeLabel(type: QuestionType): string {
    return this.i18n.t(`questionnaires.types.${type}`);
  }

  protected date(iso: string): string {
    return new Intl.DateTimeFormat(this.i18n.intl(), {
      dateStyle: 'medium',
      timeZone: 'Europe/Madrid',
    }).format(new Date(iso));
  }

  protected versionMeta(version: BoQuestionnaireVersion): string {
    return this.i18n.t('questionnaires.current.meta', {
      version: version.version,
      date: this.date(version.createdAt),
      questions: this.i18n.plural('questionnaires.questionCount', version.questions.length),
      responses: this.i18n.plural('questionnaires.responseCount', version.responses),
    });
  }

  protected errorsFor(index: number): string[] {
    this.i18n.lang();
    return questionErrors(this.errors(), index).map(errorText);
  }

  /** Obre el constructor amb les preguntes d'una versió (o buit si no n'hi ha cap). */
  startFrom(version: BoQuestionnaireVersion | null): void {
    const latest = this.finals()[0]?.version ?? null;
    this.questions.clear({ emitEvent: false });
    const drafts = version ? version.questions.map(toDraft) : [emptyQuestion()];
    for (const draft of drafts) this.questions.push(questionForm(draft), { emitEvent: false });
    // Per parts: `reset()` del grup deixaria buits els camps numèrics de les preguntes.
    this.form.controls.title.reset(
      version
        ? { ca: version.title.ca, es: version.title.es ?? '', en: version.title.en ?? '' }
        : emptyText(),
    );
    this.form.controls.version.reset(nextVersion(latest));
    this.form.markAsPristine();
    this.basedOn.set(version?.version ?? null);
    this.attempted.set(false);
    this.serverErrors.set([]);
    this.error.set(null);
    this.preview.set(false);
    this.building.set(true);
    this.focus('#builder-title');
  }

  cancel(): void {
    this.building.set(false);
    this.focus('[data-testid="questionnaire-new"]');
  }

  addQuestion(): void {
    if (this.questions.length >= MAX_QUESTIONS) return;
    this.questions.push(questionForm(emptyQuestion()));
    const number = this.questions.length;
    this.listStatus.set(this.i18n.t('questionnaires.builder.added', { number }));
    this.focus(`[data-testid="question-id-${number - 1}"]`);
  }

  removeQuestion(index: number): void {
    this.questions.removeAt(index);
    this.listStatus.set(this.i18n.t('questionnaires.builder.removed', { number: index + 1 }));
    this.focus('[data-testid="question-add"]');
  }

  moveQuestion(index: number, delta: -1 | 1): void {
    const target = index + delta;
    if (target < 0 || target >= this.questions.length) return;
    const control = this.questions.at(index);
    this.questions.removeAt(index, { emitEvent: false });
    this.questions.insert(target, control);
    this.listStatus.set(
      this.i18n.t('questionnaires.builder.moved', { from: index + 1, to: target + 1 }),
    );
    // Moure-la al DOM li fa perdre el focus: es torna al mateix botó (o a l'altre, si ja és a l'extrem).
    const last = this.questions.length - 1;
    const direction = delta < 0 ? (target === 0 ? 'down' : 'up') : target === last ? 'up' : 'down';
    this.focus(`[data-question-move="${target}:${direction}"]`);
  }

  typeChanged(index: number): void {
    const question = this.questions.at(index);
    const type = question.controls.type.value;
    if (type === 'SINGLE_CHOICE' && question.controls.options.length === 0) {
      question.controls.options.push(optionForm(emptyOption()));
      question.controls.options.push(optionForm(emptyOption()));
    }
    if (type === 'SCALE') {
      if (question.controls.min.value === null) question.controls.min.setValue(0);
      if (question.controls.max.value === null) question.controls.max.setValue(10);
    }
  }

  addOption(index: number): void {
    this.questions.at(index).controls.options.push(optionForm(emptyOption()));
  }

  removeOption(index: number, option: number): void {
    this.questions.at(index).controls.options.removeAt(option);
  }

  moveOption(index: number, option: number, delta: -1 | 1): void {
    const options = this.questions.at(index).controls.options;
    const target = option + delta;
    if (target < 0 || target >= options.length) return;
    const control = options.at(option);
    options.removeAt(option, { emitEvent: false });
    options.insert(target, control);
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  /** Cos de la petició (exportat per als tests). */
  input(): QuestionnaireVersionInput {
    return toInput(this.form.getRawValue());
  }

  async publish(): Promise<void> {
    if (this.busy()) return;
    this.attempted.set(true);
    this.error.set(null);
    const versions = this.finals().map((v) => v.version);
    if (validateQuestionnaire(this.form.getRawValue(), versions).length > 0) {
      this.focus('[data-testid="questionnaire-errors"]');
      return;
    }
    this.busy.set(true);
    try {
      const created = await firstValueFrom(
        this.http.post<BoQuestionnaireVersion>(`${this.api}/bo/questionnaires/final`, this.input()),
      );
      this.building.set(false);
      this.list.reload();
      this.snackBar.open(
        this.i18n.t('questionnaires.builder.published', { version: created.version }),
        undefined,
        { duration: 5000 },
      );
    } catch (error) {
      this.serverErrors.set(serverErrorPaths(error));
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
