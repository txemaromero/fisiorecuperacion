import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  PristineChangeEvent,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  type BoCatalogExercise,
  type BoCatalogTreatment,
  type ContentStatus,
  INTL_LOCALE,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { filter, map } from 'rxjs';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { BoCatalogApi, type TreatmentInput } from './bo-catalog.api';
import { integerValidator, moveItem, NEW_ID, sameOrder, tagsValidator } from './catalog-form';
import { catalogErrorMessage, contentStatusLabel, localized, parseList } from './catalog-labels';
import { canEditCatalog, isEditable } from './editorial-actions';
import { EditorialPanelComponent } from './editorial-panel.component';
import {
  type I18nFieldDef,
  I18nFieldsComponent,
  i18nFieldsForm,
  i18nFormValue,
  i18nValue,
} from './i18n-fields.component';

export const TREATMENT_TEXT_FIELDS: readonly I18nFieldDef[] = [
  { key: 'name', label: 'catalog.treatment.fields.name', maxLength: 200, required: true },
  {
    key: 'pathology',
    label: 'catalog.treatment.fields.pathology',
    maxLength: 200,
    required: true,
  },
  {
    key: 'description',
    label: 'catalog.treatment.fields.description',
    maxLength: 10_000,
    multiline: true,
  },
];

function treatmentForm() {
  return new FormGroup({
    zoneId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    phase: new FormControl<number | null>(null, [
      Validators.min(1),
      Validators.max(10),
      integerValidator,
    ]),
    order: new FormControl<number | null>(0, [Validators.min(0), integerValidator]),
    texts: i18nFieldsForm(TREATMENT_TEXT_FIELDS),
    sources: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(20_000)],
    }),
    tags: new FormControl('', { nonNullable: true, validators: [tagsValidator] }),
  });
}

type TreatmentForm = ReturnType<typeof treatmentForm>;

/** Cos de la petició a partir del valor del formulari. */
export function treatmentInput(value: ReturnType<TreatmentForm['getRawValue']>): TreatmentInput {
  return {
    zoneId: value.zoneId,
    pathology: i18nValue(value.texts, 'pathology'),
    name: i18nValue(value.texts, 'name'),
    description: i18nValue(value.texts, 'description'),
    phase: value.phase === null ? null : Number(value.phase),
    order: value.order === null ? 0 : Number(value.order),
    sources: value.sources.trim() || null,
    tags: parseList(value.tags),
  };
}

interface ListedExercise {
  id: string;
  title: string;
  status: ContentStatus | null;
}

/**
 * Fitxa d'un tractament del catàleg (RF-BO-6, ADR-063): zona, fase, patologia, nom i descripció en
 * tres idiomes, fonts i evidència, i els exercicis en ordre. Només s'edita en esborrany i només
 * l'equip editorial; el flux i l'historial són a `er-editorial-panel`.
 */
@Component({
  selector: 'er-treatment-edit-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    TranslatePipe,
    I18nFieldsComponent,
    EditorialPanelComponent,
  ],
  template: `
    <a mat-button routerLink="/cataleg" [queryParams]="{ seccio: 'tractaments' }">{{
      'catalog.treatment.back' | translate
    }}</a>
    @if (resource.isLoading() && !current()) {
      <mat-spinner diameter="32" [attr.aria-label]="'catalog.treatment.loading' | translate" />
    } @else if (resource.error()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else {
      <h1>{{ heading() }}</h1>
      <div class="layout">
        <form [formGroup]="form" (ngSubmit)="save()" novalidate class="form">
          @if (readOnlyNotice(); as notice) {
            <p class="notice" role="note">{{ notice }}</p>
          }

          <section aria-labelledby="treatment-classification">
            <h2 id="treatment-classification">
              {{ 'catalog.treatment.sections.classification' | translate }}
            </h2>
            <div class="row">
              <mat-form-field appearance="outline" class="grow">
                <mat-label>{{ 'catalog.treatment.fields.zone' | translate }}</mat-label>
                <mat-select formControlName="zoneId" data-testid="treatment-zone">
                  @for (zone of zoneOptions(); track zone.id) {
                    <mat-option [value]="zone.id">{{ zone.label }}</mat-option>
                  }
                </mat-select>
                @if (form.controls.zoneId.hasError('required')) {
                  <mat-error>{{ 'catalog.treatment.zoneRequired' | translate }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline" class="number">
                <mat-label>{{ 'catalog.treatment.fields.phase' | translate }}</mat-label>
                <input
                  matInput
                  type="number"
                  min="1"
                  max="10"
                  formControlName="phase"
                  data-testid="treatment-phase"
                />
                <mat-hint>{{ 'catalog.treatment.phaseHint' | translate }}</mat-hint>
                @if (form.controls.phase.invalid) {
                  <mat-error>{{ 'catalog.treatment.phaseError' | translate }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline" class="number">
                <mat-label>{{ 'catalog.treatment.fields.order' | translate }}</mat-label>
                <input matInput type="number" min="0" formControlName="order" />
                @if (form.controls.order.invalid) {
                  <mat-error>{{ 'catalog.treatment.orderError' | translate }}</mat-error>
                }
              </mat-form-field>
            </div>
          </section>

          <section aria-labelledby="treatment-texts">
            <h2 id="treatment-texts">{{ 'catalog.treatment.sections.texts' | translate }}</h2>
            <er-i18n-fields
              testId="treatment"
              [group]="form.controls.texts"
              [fields]="textFields"
              [label]="'catalog.treatment.sections.texts' | translate"
            />
          </section>

          <section aria-labelledby="treatment-sources">
            <h2 id="treatment-sources">{{ 'catalog.treatment.sections.sources' | translate }}</h2>
            <mat-form-field appearance="outline" class="full">
              <mat-label>{{ 'catalog.treatment.fields.sources' | translate }}</mat-label>
              <textarea
                matInput
                rows="5"
                formControlName="sources"
                maxlength="20000"
                data-testid="treatment-sources"
              ></textarea>
              <mat-hint>{{ 'catalog.treatment.sourcesHint' | translate }}</mat-hint>
            </mat-form-field>
            <mat-form-field appearance="outline" class="full">
              <mat-label>{{ 'catalog.treatment.fields.tags' | translate }}</mat-label>
              <input matInput formControlName="tags" data-testid="treatment-tags" />
              <mat-hint>{{ 'catalog.exercise.tagsHint' | translate }}</mat-hint>
              @if (form.controls.tags.invalid) {
                <mat-error>{{ 'catalog.exercise.tagsError' | translate }}</mat-error>
              }
            </mat-form-field>
          </section>

          <section aria-labelledby="treatment-exercises">
            <h2 id="treatment-exercises">
              {{ 'catalog.treatment.sections.exercises' | translate }}
            </h2>
            <p class="hint">{{ 'catalog.treatment.exercisesHint' | translate }}</p>
            @if (listed().length === 0) {
              <p>{{ 'catalog.treatment.noExercises' | translate }}</p>
            } @else {
              <ol class="exercises" data-testid="treatment-exercises">
                @for (exercise of listed(); track exercise.id; let i = $index; let last = $last) {
                  <li>
                    <span class="exercise-title">{{ exercise.title }}</span>
                    <span class="status">{{ statusText(exercise.status) }}</span>
                    @if (editable()) {
                      <span class="move">
                        <button
                          mat-icon-button
                          type="button"
                          [attr.data-move]="exercise.id + ':up'"
                          [disabled]="i === 0"
                          [attr.aria-label]="
                            'catalog.treatment.moveUp' | translate: { title: exercise.title }
                          "
                          (click)="move(i, -1)"
                        >
                          <span aria-hidden="true">▲</span>
                        </button>
                        <button
                          mat-icon-button
                          type="button"
                          [attr.data-move]="exercise.id + ':down'"
                          [disabled]="last"
                          [attr.aria-label]="
                            'catalog.treatment.moveDown' | translate: { title: exercise.title }
                          "
                          (click)="move(i, 1)"
                        >
                          <span aria-hidden="true">▼</span>
                        </button>
                        <button
                          mat-button
                          type="button"
                          [attr.aria-label]="
                            'catalog.treatment.removeExercise'
                              | translate: { title: exercise.title }
                          "
                          (click)="removeExercise(i)"
                        >
                          {{ 'common.actions.remove' | translate }}
                        </button>
                      </span>
                    }
                  </li>
                }
              </ol>
            }
            @if (editable()) {
              <div class="row add">
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'catalog.treatment.pickExercise' | translate }}</mat-label>
                  <mat-select [formControl]="picker" data-testid="treatment-exercise-picker">
                    @for (option of pickerOptions(); track option.id) {
                      <mat-option [value]="option.id"
                        >{{ option.title }} · {{ statusText(option.status) }}</mat-option
                      >
                    }
                  </mat-select>
                </mat-form-field>
                <button
                  mat-stroked-button
                  type="button"
                  data-testid="treatment-add-exercise"
                  [disabled]="!picker.value"
                  (click)="addExercise()"
                >
                  {{ 'catalog.treatment.addExercise' | translate }}
                </button>
              </div>
            }
            <p class="list-status er-visually-hidden" role="status">{{ listStatus() }}</p>
          </section>

          @if (error(); as message) {
            <p class="er-error" role="alert">{{ message }}</p>
          }
          @if (editable()) {
            <div class="actions">
              <button
                mat-flat-button
                type="submit"
                data-testid="treatment-save"
                [disabled]="busy()"
              >
                {{ 'common.actions.save' | translate }}
              </button>
              @if (isNew()) {
                <a mat-button routerLink="/cataleg" [queryParams]="{ seccio: 'tractaments' }">{{
                  'common.actions.cancel' | translate
                }}</a>
              } @else if (dirty()) {
                <button mat-button type="button" (click)="discard()">
                  {{ 'catalog.form.discard' | translate }}
                </button>
              }
            </div>
          }
        </form>

        @if (current(); as treatment) {
          <er-editorial-panel
            entity="treatments"
            [item]="treatment"
            [blocked]="dirty()"
            (changed)="onTransition($event)"
          />
        }
      </div>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 48rem) minmax(16rem, 24rem);
      gap: 1.5rem;
      align-items: start;
    }
    @media (max-width: 960px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .form {
      display: grid;
      gap: 1.25rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .add {
      align-items: baseline;
    }
    .number {
      width: 10rem;
    }
    .grow,
    .full {
      flex: 1;
      width: 100%;
      min-width: 16rem;
    }
    .hint {
      margin: 0 0 0.5rem;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .notice {
      margin: 0;
      padding: 0.75rem 1rem;
      border-radius: 8px;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .exercises {
      margin: 0 0 0.5rem;
      padding-left: 1.5rem;
      display: grid;
      gap: 0.25rem;
    }
    .exercises li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .exercise-title {
      font-weight: 600;
    }
    .status {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
    .move {
      display: inline-flex;
      align-items: center;
      margin-left: auto;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class TreatmentEditPage {
  /** Id del tractament (paràmetre de la ruta) o `nou`. */
  readonly id = input.required<string>();

  private readonly api = inject(BoCatalogApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly textFields = TREATMENT_TEXT_FIELDS;
  readonly form: TreatmentForm = treatmentForm();
  protected readonly picker = new FormControl('', { nonNullable: true });

  protected readonly isNew = computed(() => this.id() === NEW_ID);
  protected readonly resource = this.api.treatment(
    computed(() => (this.isNew() ? undefined : this.id())),
  );
  protected readonly current = linkedSignal<BoCatalogTreatment | null>(() =>
    this.resource.hasValue() ? this.resource.value() : null,
  );
  protected readonly loadError = computed(() => errorMessage(this.resource.error()));
  private readonly zones = this.api.zones();
  private readonly allExercises = this.api.exercises(signal(''));

  /** Exercicis del tractament, en ordre (es guarden amb el formulari). */
  readonly exerciseIds = linkedSignal<string[]>(() => [...(this.current()?.exerciseIds ?? [])]);

  private readonly viewer = computed(() => {
    const user = this.auth.user();
    return user ? { id: user.id, role: user.role } : null;
  });
  protected readonly editable = computed(() => {
    if (this.isNew()) return canEditCatalog(this.viewer()?.role);
    const treatment = this.current();
    return !!treatment && isEditable(treatment.status, this.viewer());
  });
  protected readonly readOnlyNotice = computed(() => {
    this.i18n.lang();
    if (this.editable()) return null;
    if (!canEditCatalog(this.viewer()?.role)) return this.i18n.t('catalog.form.editorsOnly');
    const treatment = this.current();
    return treatment
      ? this.i18n.t('catalog.form.draftOnly', { status: contentStatusLabel(treatment.status) })
      : null;
  });
  protected readonly heading = computed(() => {
    const treatment = this.current();
    return treatment
      ? localized(treatment.name, this.i18n.lang())
      : this.i18n.t('catalog.treatment.newTitle');
  });

  protected readonly zoneOptions = computed(() => {
    const locale = this.i18n.lang();
    const zones = this.zones.hasValue() ? this.zones.value() : [];
    return zones.map((zone) => ({ id: zone.id, label: localized(zone.name, locale) }));
  });
  private readonly exerciseMap = computed(() => {
    const exercises: BoCatalogExercise[] = this.allExercises.hasValue()
      ? this.allExercises.value()
      : [];
    return new Map(exercises.map((exercise) => [exercise.id, exercise]));
  });
  private describe(id: string): ListedExercise {
    const exercise = this.exerciseMap().get(id);
    return exercise
      ? { id, title: localized(exercise.title, this.i18n.lang()), status: exercise.status }
      : { id, title: this.i18n.t('common.loading'), status: null };
  }
  protected readonly listed = computed(() => this.exerciseIds().map((id) => this.describe(id)));
  /** Exercicis que es poden afegir: els que no hi són i no estan arxivats, per ordre alfabètic. */
  protected readonly pickerOptions = computed(() => {
    const locale = this.i18n.lang();
    const included = new Set(this.exerciseIds());
    return [...this.exerciseMap().values()]
      .filter((exercise) => !included.has(exercise.id) && exercise.status !== 'ARCHIVED')
      .map((exercise) => ({
        id: exercise.id,
        title: localized(exercise.title, locale),
        status: exercise.status,
      }))
      .sort((a, b) => a.title.localeCompare(b.title, INTL_LOCALE[locale]));
  });
  protected readonly listStatus = signal('');

  private readonly formDirty = toSignal(
    this.form.events.pipe(
      filter((event) => event instanceof PristineChangeEvent),
      map(() => this.form.dirty),
    ),
    { initialValue: false },
  );
  /** Hi ha canvis sense guardar (al formulari o a la llista d'exercicis). */
  protected readonly dirty = computed(
    () => this.formDirty() || !sameOrder(this.exerciseIds(), this.current()?.exerciseIds ?? []),
  );

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      const treatment = this.current();
      untracked(() => this.fill(treatment));
    });
    effect(() => {
      const editable = this.editable();
      untracked(() =>
        editable ? this.form.enable({ emitEvent: false }) : this.form.disable({ emitEvent: false }),
      );
    });
  }

  private fill(treatment: BoCatalogTreatment | null): void {
    this.error.set(null);
    this.form.reset({
      zoneId: treatment?.zoneId ?? '',
      phase: treatment?.phase ?? null,
      order: treatment?.order ?? 0,
      texts: i18nFormValue(TREATMENT_TEXT_FIELDS, {
        name: treatment?.name,
        pathology: treatment?.pathology,
        description: treatment?.description,
      }),
      sources: treatment?.sources ?? '',
      tags: treatment?.tags.join(', ') ?? '',
    });
  }

  protected statusText(status: ContentStatus | null): string {
    this.i18n.lang();
    return status ? contentStatusLabel(status) : '';
  }

  /** Cos de la petició (exportat per als tests). */
  input(): TreatmentInput {
    return treatmentInput(this.form.getRawValue());
  }

  addExercise(): void {
    const id = this.picker.value;
    if (!id || this.exerciseIds().includes(id)) return;
    this.exerciseIds.update((ids) => [...ids, id]);
    this.picker.reset();
    this.listStatus.set(
      this.i18n.t('catalog.treatment.added', {
        title: this.describe(id).title,
        position: this.exerciseIds().length,
      }),
    );
  }

  removeExercise(index: number): void {
    const id = this.exerciseIds()[index];
    if (!id) return;
    const title = this.describe(id).title;
    this.exerciseIds.update((ids) => ids.filter((_, i) => i !== index));
    this.listStatus.set(this.i18n.t('catalog.treatment.removed', { title }));
  }

  move(index: number, delta: -1 | 1): void {
    const id = this.exerciseIds()[index];
    if (!id) return;
    this.exerciseIds.update((ids) => moveItem(ids, index, delta));
    const position = this.exerciseIds().indexOf(id) + 1;
    this.listStatus.set(
      this.i18n.t('catalog.treatment.moved', { title: this.describe(id).title, position }),
    );
    // Moure l'element del DOM li fa perdre el focus: es torna al mateix botó (o a l'altre si ja
    // no es pot moure més en aquella direcció).
    const last = this.exerciseIds().length;
    const direction =
      delta < 0 ? (position === 1 ? 'down' : 'up') : position === last ? 'up' : 'down';
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`[data-move="${id}:${direction}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  discard(): void {
    this.fill(this.current());
    this.exerciseIds.set([...(this.current()?.exerciseIds ?? [])]);
  }

  protected onTransition(item: BoCatalogExercise | BoCatalogTreatment): void {
    this.current.set(item as BoCatalogTreatment);
  }

  async save(): Promise<void> {
    if (!this.editable() || this.busy()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.i18n.t('catalog.form.invalid'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const existing = this.current();
    let saved: BoCatalogTreatment;
    try {
      saved = existing
        ? await this.api.updateTreatment(existing.id, this.input())
        : await this.api.createTreatment(this.input());
    } catch (error) {
      this.error.set(catalogErrorMessage(error));
      this.busy.set(false);
      return;
    }
    // La llista d'exercicis va a part (PUT): si falla, el tractament ja s'ha guardat.
    const ids = this.exerciseIds();
    let listError: string | null = null;
    if (!sameOrder(saved.exerciseIds, ids)) {
      try {
        saved = await this.api.setTreatmentExercises(saved.id, ids);
      } catch (error) {
        listError = catalogErrorMessage(error);
      }
    }
    this.busy.set(false);
    if (existing) {
      this.current.set(saved);
      if (listError) {
        // Es conserva la llista que no s'ha pogut guardar per tornar-ho a provar.
        this.exerciseIds.set(ids);
        this.error.set(listError);
        return;
      }
      this.snackBar.open(this.i18n.t('catalog.form.saved'), undefined, { duration: 4000 });
      return;
    }
    this.form.markAsPristine();
    await this.router.navigate(['/cataleg/tractaments', saved.id], { replaceUrl: true });
    this.snackBar.open(
      listError
        ? this.i18n.t('catalog.treatment.exercisesNotSaved', { message: listError })
        : this.i18n.t('catalog.treatment.created'),
      undefined,
      { duration: listError ? 8000 : 4000 },
    );
  }
}
