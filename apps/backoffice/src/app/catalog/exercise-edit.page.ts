import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  PristineChangeEvent,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import {
  ALLOWED_MEDIA_TYPES,
  type BoCatalogExercise,
  type BoCatalogTreatment,
  type ExerciseLoad,
  IOS_UNSUPPORTED_VIDEO_TYPES,
  type Locale,
  type MediaKind,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { filter, map } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { uploadMedia } from '../core/upload';
import { I18n } from '../i18n/i18n.service';
import { BoCatalogApi, type ExerciseInput } from './bo-catalog.api';
import { integerValidator, isHttpsUrl, NEW_ID, tagsValidator } from './catalog-form';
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

export type VideoMode = 'none' | 'upload' | 'external';

/** Fitxer que es previsualitza: el que s'acaba de pujar (URL local) o el desat (URL signada). */
export interface MediaPreview {
  src: string;
  /** Tipus MIME (el del fitxer triat o el del desat). */
  type: string | null;
  saved: boolean;
}

const VTT = 'text/vtt';

/**
 * Un fitxer de subtítols WebVTT (ADR-083). Windows sol donar un tipus buit als `.vtt` (i alguns
 * sistemes, `text/plain`): llavors es mira l'extensió. L'API en comprova igualment el contingut.
 */
export function isVttFile(file: Pick<File, 'name' | 'type'>): boolean {
  if (file.type === VTT) return true;
  return (file.type === '' || file.type === 'text/plain') && /\.vtt$/i.test(file.name);
}

/** URL local d'un fitxer de subtítols, amb el tipus exacte (null on no es poden crear URLs). */
function vttObjectUrl(data: Blob | ArrayBuffer): string | null {
  return typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(new Blob([data], { type: VTT }))
    : null;
}

/**
 * Previsualització d'un fitxer de l'exercici: el pujat ara té preferència; si no, el desat, però només
 * mentre el formulari encara apunti al mateix fitxer (si s'ha tret o canviat, ja no és el que es veurà).
 */
export function mediaPreview(
  local: string | null,
  formAssetId: string | null,
  savedAssetId: string | null | undefined,
  savedUrl: string | null | undefined,
  savedType: string | null = null,
  localType: string | null = null,
): MediaPreview | null {
  if (local) return { src: local, type: localType, saved: false };
  if (savedUrl && formAssetId && formAssetId === savedAssetId) {
    return { src: savedUrl, type: savedType, saved: true };
  }
  return null;
}

export const EXERCISE_TEXT_FIELDS: readonly I18nFieldDef[] = [
  { key: 'title', label: 'catalog.exercise.fields.title', maxLength: 200, required: true },
  {
    key: 'description',
    label: 'catalog.exercise.fields.description',
    maxLength: 10_000,
    multiline: true,
  },
  {
    key: 'precautions',
    label: 'catalog.exercise.fields.precautions',
    maxLength: 10_000,
    multiline: true,
  },
];

/** Límits de la càrrega (els de `ExerciseLoadDto`). */
export const LOAD_LIMITS = {
  sets: [1, 20],
  reps: [1, 200],
  durationSec: [1, 3600],
  restSec: [0, 600],
  perWeek: [1, 7],
} as const satisfies Record<keyof ExerciseLoad, readonly [number, number]>;
type LoadKey = keyof typeof LOAD_LIMITS;
const LOAD_KEYS = Object.keys(LOAD_LIMITS) as LoadKey[];

function loadControl(key: LoadKey): FormControl<number | null> {
  const [min, max] = LOAD_LIMITS[key];
  return new FormControl<number | null>(null, [
    Validators.min(min),
    Validators.max(max),
    integerValidator,
  ]);
}

/** Validador que només s'aplica amb una opció de vídeo concreta. */
function whenVideoMode(
  mode: VideoMode,
  check: (value: unknown) => ValidationErrors | null,
): (control: AbstractControl) => ValidationErrors | null {
  return (control) =>
    control.parent?.get('videoMode')?.value === mode ? check(control.value) : null;
}

const requiredText = (value: unknown) =>
  typeof value === 'string' && value.trim() ? null : { required: true };

function exerciseForm() {
  return new FormGroup({
    texts: i18nFieldsForm(EXERCISE_TEXT_FIELDS),
    load: new FormGroup({
      sets: loadControl('sets'),
      reps: loadControl('reps'),
      durationSec: loadControl('durationSec'),
      restSec: loadControl('restSec'),
      perWeek: loadControl('perWeek'),
    }),
    tags: new FormControl('', {
      nonNullable: true,
      validators: [tagsValidator],
    }),
    videoMode: new FormControl<VideoMode>('none', { nonNullable: true }),
    videoAssetId: new FormControl<string | null>(null, [
      whenVideoMode('upload', (value) => (value ? null : { required: true })),
    ]),
    videoUrl: new FormControl('', {
      nonNullable: true,
      validators: [
        whenVideoMode('external', (value) => {
          const url = typeof value === 'string' ? value.trim() : '';
          if (!url) return { required: true };
          return isHttpsUrl(url) ? null : { https: true };
        }),
      ],
    }),
    videoLicense: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(500), whenVideoMode('external', requiredText)],
    }),
    thumbnailAssetId: new FormControl<string | null>(null),
    /** Fitxer de subtítols de cada idioma (ADR-083). */
    subtitles: new FormGroup(
      Object.fromEntries(
        SUPPORTED_LOCALES.map((locale) => [locale, new FormControl<string | null>(null)]),
      ) as Record<Locale, FormControl<string | null>>,
    ),
  });
}

type ExerciseForm = ReturnType<typeof exerciseForm>;

/** Cos de la petició a partir del valor del formulari (només el vídeo de l'opció triada). */
export function exerciseInput(value: ReturnType<ExerciseForm['getRawValue']>): ExerciseInput {
  const defaultLoad: ExerciseLoad = {};
  for (const key of LOAD_KEYS) {
    const amount = value.load[key];
    if (amount !== null && amount !== undefined) defaultLoad[key] = Number(amount);
  }
  const mode = value.videoMode;
  return {
    title: i18nValue(value.texts, 'title'),
    description: i18nValue(value.texts, 'description'),
    precautions: i18nValue(value.texts, 'precautions'),
    defaultLoad,
    videoAssetId: mode === 'upload' ? value.videoAssetId : null,
    videoUrl: mode === 'external' ? value.videoUrl.trim() : null,
    videoLicense: mode === 'external' ? value.videoLicense.trim() : null,
    thumbnailAssetId: value.thumbnailAssetId,
    // Els subtítols són del vídeo pujat: amb un enllaç extern o sense vídeo, no n'hi ha.
    subtitles:
      mode === 'upload'
        ? SUPPORTED_LOCALES.flatMap((locale) => {
            const assetId = value.subtitles[locale];
            return assetId ? [{ locale, assetId }] : [];
          })
        : [],
    tags: parseList(value.tags),
  };
}

/** Missatge d'un error de pujada: els de l'API per codi, els del client (tipus, mida) tal qual. */
function uploadErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) return errorMessage(error);
  return error instanceof Error && error.message ? error.message : errorMessage(error);
}

/**
 * Fitxa d'un exercici del catàleg (RF-BO-6, ADR-063): textos en català, castellà i anglès, càrrega per
 * defecte, etiquetes, vídeo (pujat o enllaç extern amb llicència) i miniatura. Només s'edita en
 * esborrany i només l'equip editorial; el flux i l'historial són a `er-editorial-panel`.
 */
@Component({
  selector: 'er-exercise-edit-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    TranslatePipe,
    I18nFieldsComponent,
    EditorialPanelComponent,
  ],
  template: `
    <a mat-button routerLink="/cataleg" [queryParams]="{ seccio: 'exercicis' }">{{
      'catalog.exercise.back' | translate
    }}</a>
    @if (resource.isLoading() && !current()) {
      <mat-spinner diameter="32" [attr.aria-label]="'catalog.exercise.loading' | translate" />
    } @else if (resource.error()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else {
      <h1>{{ heading() }}</h1>
      <div class="layout">
        <form [formGroup]="form" (ngSubmit)="save()" novalidate class="form">
          @if (readOnlyNotice(); as notice) {
            <p class="notice" role="note">{{ notice }}</p>
          }

          <section aria-labelledby="exercise-texts">
            <h2 id="exercise-texts">{{ 'catalog.exercise.sections.texts' | translate }}</h2>
            <er-i18n-fields
              testId="exercise"
              [group]="form.controls.texts"
              [fields]="textFields"
              [label]="'catalog.exercise.sections.texts' | translate"
            />
          </section>

          <section aria-labelledby="exercise-load" formGroupName="load">
            <h2 id="exercise-load">{{ 'catalog.exercise.sections.load' | translate }}</h2>
            <p class="hint">{{ 'catalog.exercise.loadHint' | translate }}</p>
            <div class="row">
              @for (key of loadKeys; track key) {
                <mat-form-field appearance="outline" class="number">
                  <mat-label>{{ 'catalog.exercise.load.' + key | translate }}</mat-label>
                  <input
                    matInput
                    type="number"
                    [formControlName]="key"
                    [min]="limits[key][0]"
                    [max]="limits[key][1]"
                    [attr.data-testid]="'exercise-load-' + key"
                  />
                  @if (form.controls.load.controls[key].invalid) {
                    <mat-error>{{
                      'catalog.exercise.load.range'
                        | translate: { min: limits[key][0], max: limits[key][1] }
                    }}</mat-error>
                  }
                </mat-form-field>
              }
            </div>
          </section>

          <section aria-labelledby="exercise-tags">
            <h2 id="exercise-tags">{{ 'catalog.exercise.sections.tags' | translate }}</h2>
            <mat-form-field appearance="outline" class="full">
              <mat-label>{{ 'catalog.exercise.tags' | translate }}</mat-label>
              <input matInput formControlName="tags" data-testid="exercise-tags" />
              <mat-hint>{{ 'catalog.exercise.tagsHint' | translate }}</mat-hint>
              @if (form.controls.tags.invalid) {
                <mat-error>{{ 'catalog.exercise.tagsError' | translate }}</mat-error>
              }
            </mat-form-field>
          </section>

          <section aria-labelledby="exercise-video">
            <h2 id="exercise-video">{{ 'catalog.exercise.sections.video' | translate }}</h2>
            <mat-radio-group
              formControlName="videoMode"
              class="radios"
              aria-labelledby="exercise-video"
            >
              <mat-radio-button value="none">{{
                'catalog.exercise.video.none' | translate
              }}</mat-radio-button>
              <mat-radio-button value="upload">{{
                'catalog.exercise.video.upload' | translate
              }}</mat-radio-button>
              <mat-radio-button value="external">{{
                'catalog.exercise.video.external' | translate
              }}</mat-radio-button>
            </mat-radio-group>

            @if (form.controls.videoMode.value === 'upload') {
              <div class="media">
                <!-- Un element nou per a cada fitxer: canviar el src d'un <source> no recarrega el vídeo. -->
                @for (video of videoShown(); track video.src) {
                  <video
                    controls
                    preload="metadata"
                    data-testid="exercise-video-preview"
                    [attr.data-saved]="video.saved"
                    [attr.aria-label]="
                      video.saved
                        ? ('catalog.exercise.video.saved' | translate: { title: heading() })
                        : ('catalog.exercise.video.preview' | translate)
                    "
                  >
                    <source [src]="video.src" [attr.type]="video.type" />
                    @for (track of subtitleTracks(); track track.locale) {
                      <track
                        kind="subtitles"
                        [attr.srclang]="track.locale"
                        [attr.label]="track.label"
                        [src]="track.src"
                        [attr.default]="$first ? '' : null"
                      />
                    }
                  </video>
                } @empty {
                  @if (form.controls.videoAssetId.value) {
                    <p>{{ 'catalog.exercise.video.stored' | translate }}</p>
                  } @else {
                    <p>{{ 'catalog.exercise.video.empty' | translate }}</p>
                  }
                }
                @if (editable()) {
                  <div class="actions">
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="uploading() !== null"
                      (click)="videoFile.click()"
                    >
                      {{
                        (form.controls.videoAssetId.value
                          ? 'catalog.exercise.video.replace'
                          : 'catalog.exercise.video.choose'
                        ) | translate
                      }}
                    </button>
                    @if (form.controls.videoAssetId.value) {
                      <button mat-button type="button" (click)="removeMedia('VIDEO')">
                        {{ 'catalog.exercise.video.remove' | translate }}
                      </button>
                    }
                  </div>
                  <input
                    #videoFile
                    hidden
                    type="file"
                    data-testid="exercise-video-file"
                    [accept]="accept.VIDEO"
                    (change)="pick($event, 'VIDEO')"
                  />
                }
                @if (videoRequired()) {
                  <p class="er-error">{{ 'catalog.exercise.video.required' | translate }}</p>
                }
                @if (webmNotice()) {
                  <p class="notice" role="note" data-testid="exercise-webm-notice">
                    {{ 'catalog.exercise.video.webmNotice' | translate }}
                  </p>
                }
              </div>
            }

            @if (form.controls.videoMode.value === 'external') {
              <div class="row">
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'catalog.exercise.video.url' | translate }}</mat-label>
                  <input
                    matInput
                    type="url"
                    formControlName="videoUrl"
                    placeholder="https://…"
                    data-testid="exercise-video-url"
                  />
                  @if (form.controls.videoUrl.invalid) {
                    <mat-error>{{ 'catalog.exercise.video.urlError' | translate }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'catalog.exercise.video.license' | translate }}</mat-label>
                  <input
                    matInput
                    formControlName="videoLicense"
                    maxlength="500"
                    data-testid="exercise-video-license"
                  />
                  <mat-hint>{{ 'catalog.exercise.video.licenseHint' | translate }}</mat-hint>
                  @if (form.controls.videoLicense.invalid) {
                    <mat-error>{{ 'catalog.exercise.video.licenseError' | translate }}</mat-error>
                  }
                </mat-form-field>
              </div>
              @if (externalUrl(); as url) {
                <a [href]="url" target="_blank" rel="noopener noreferrer">{{
                  'catalog.exercise.video.open' | translate
                }}</a>
              }
            }
          </section>

          @if (form.controls.videoMode.value === 'upload') {
            <section aria-labelledby="exercise-subtitles">
              <h2 id="exercise-subtitles">
                {{ 'catalog.exercise.sections.subtitles' | translate }}
              </h2>
              <p class="hint">{{ 'catalog.exercise.subtitles.hint' | translate }}</p>
              <ul class="subtitles">
                @for (locale of locales; track locale) {
                  @let assetId = form.controls.subtitles.controls[locale].value;
                  @let language = 'catalog.languages.' + locale | translate;
                  <li [attr.data-testid]="'exercise-subtitle-' + locale">
                    <span class="language">{{ 'catalog.languageTabs.' + locale | translate }}</span>
                    <span>{{
                      (assetId
                        ? 'catalog.exercise.subtitles.stored'
                        : 'catalog.exercise.subtitles.empty'
                      ) | translate
                    }}</span>
                    @if (editable()) {
                      <button
                        mat-stroked-button
                        type="button"
                        [disabled]="uploading() !== null"
                        (click)="subtitleFile.click()"
                      >
                        {{
                          (assetId
                            ? 'catalog.exercise.subtitles.replace'
                            : 'catalog.exercise.subtitles.choose'
                          ) | translate: { language }
                        }}
                      </button>
                      @if (assetId) {
                        <button mat-button type="button" (click)="removeSubtitle(locale)">
                          {{ 'catalog.exercise.subtitles.remove' | translate: { language } }}
                        </button>
                      }
                      <input
                        #subtitleFile
                        hidden
                        type="file"
                        accept=".vtt,text/vtt"
                        [attr.data-testid]="'exercise-subtitle-file-' + locale"
                        (change)="pickSubtitle($event, locale)"
                      />
                    }
                  </li>
                }
              </ul>
            </section>
          }

          <section aria-labelledby="exercise-thumbnail">
            <h2 id="exercise-thumbnail">{{ 'catalog.exercise.sections.thumbnail' | translate }}</h2>
            <div class="media">
              @if (thumbnailShown(); as thumbnail) {
                <img
                  class="thumbnail"
                  data-testid="exercise-thumbnail-preview"
                  [attr.data-saved]="thumbnail.saved"
                  [src]="thumbnail.src"
                  [alt]="
                    thumbnail.saved
                      ? ('catalog.exercise.thumbnail.saved' | translate: { title: heading() })
                      : ('catalog.exercise.thumbnail.preview' | translate)
                  "
                />
              } @else if (form.controls.thumbnailAssetId.value) {
                <p>{{ 'catalog.exercise.thumbnail.stored' | translate }}</p>
              } @else {
                <p>{{ 'catalog.exercise.thumbnail.empty' | translate }}</p>
              }
              @if (editable()) {
                <div class="actions">
                  <button
                    mat-stroked-button
                    type="button"
                    [disabled]="uploading() !== null"
                    (click)="thumbnailFile.click()"
                  >
                    {{
                      (form.controls.thumbnailAssetId.value
                        ? 'catalog.exercise.thumbnail.replace'
                        : 'catalog.exercise.thumbnail.choose'
                      ) | translate
                    }}
                  </button>
                  @if (form.controls.thumbnailAssetId.value) {
                    <button mat-button type="button" (click)="removeMedia('IMAGE')">
                      {{ 'catalog.exercise.thumbnail.remove' | translate }}
                    </button>
                  }
                </div>
                <input
                  #thumbnailFile
                  hidden
                  type="file"
                  data-testid="exercise-thumbnail-file"
                  [accept]="accept.IMAGE"
                  (change)="pick($event, 'IMAGE')"
                />
              }
            </div>
          </section>

          <p class="upload-status" role="status">{{ uploadStatus() }}</p>
          @if (uploadError(); as message) {
            <p class="er-error" role="alert">{{ message }}</p>
          }
          @if (error(); as message) {
            <p class="er-error" role="alert">{{ message }}</p>
          }
          @if (editable()) {
            <div class="actions">
              <button
                mat-flat-button
                type="submit"
                data-testid="exercise-save"
                [disabled]="busy() || uploading() !== null"
              >
                {{ 'common.actions.save' | translate }}
              </button>
              @if (isNew()) {
                <a mat-button routerLink="/cataleg">{{ 'common.actions.cancel' | translate }}</a>
              } @else if (dirty()) {
                <button mat-button type="button" (click)="discard()">
                  {{ 'catalog.form.discard' | translate }}
                </button>
              }
            </div>
          }
        </form>

        @if (current(); as exercise) {
          <er-editorial-panel
            entity="exercises"
            [item]="exercise"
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
    .radios {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      margin-bottom: 0.5rem;
    }
    .media {
      display: grid;
      gap: 0.5rem;
      justify-items: start;
    }
    .media p {
      margin: 0;
    }
    video {
      max-width: 100%;
      width: 28rem;
      border-radius: 8px;
    }
    .thumbnail {
      max-width: 16rem;
      border-radius: 8px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .upload-status {
      margin: 0;
    }
    .subtitles {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .subtitles li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 1rem;
    }
    .language {
      min-width: 6rem;
      font-weight: 500;
    }
  `,
})
export class ExerciseEditPage {
  /** Id de l'exercici (paràmetre de la ruta) o `nou`. */
  readonly id = input.required<string>();

  private readonly api = inject(BoCatalogApi);
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly textFields = EXERCISE_TEXT_FIELDS;
  protected readonly loadKeys = LOAD_KEYS;
  protected readonly limits = LOAD_LIMITS;
  protected readonly accept = {
    VIDEO: ALLOWED_MEDIA_TYPES.VIDEO.join(','),
    IMAGE: ALLOWED_MEDIA_TYPES.IMAGE.join(','),
  };
  protected readonly locales = SUPPORTED_LOCALES;

  readonly form: ExerciseForm = exerciseForm();

  protected readonly isNew = computed(() => this.id() === NEW_ID);
  protected readonly resource = this.api.exercise(
    computed(() => (this.isNew() ? undefined : this.id())),
  );
  /** L'exercici tal com és a l'API (s'actualitza en guardar i en canviar d'estat). */
  protected readonly current = linkedSignal<BoCatalogExercise | null>(() =>
    this.resource.hasValue() ? this.resource.value() : null,
  );
  protected readonly loadError = computed(() => errorMessage(this.resource.error()));

  private readonly viewer = computed(() => {
    const user = this.auth.user();
    return user ? { id: user.id, role: user.role } : null;
  });
  protected readonly editable = computed(() => {
    if (this.isNew()) return canEditCatalog(this.viewer()?.role);
    const exercise = this.current();
    return !!exercise && isEditable(exercise.status, this.viewer());
  });
  protected readonly readOnlyNotice = computed(() => {
    this.i18n.lang();
    if (this.editable()) return null;
    if (!canEditCatalog(this.viewer()?.role)) return this.i18n.t('catalog.form.editorsOnly');
    const exercise = this.current();
    return exercise
      ? this.i18n.t('catalog.form.draftOnly', { status: contentStatusLabel(exercise.status) })
      : null;
  });
  protected readonly heading = computed(() => {
    const exercise = this.current();
    return exercise
      ? localized(exercise.title, this.i18n.lang())
      : this.i18n.t('catalog.exercise.newTitle');
  });

  /** Hi ha canvis sense guardar. */
  protected readonly dirty = toSignal(
    this.form.events.pipe(
      filter((event) => event instanceof PristineChangeEvent),
      map(() => this.form.dirty),
    ),
    { initialValue: false },
  );
  private readonly formValue = toSignal(this.form.valueChanges, { initialValue: null });
  protected readonly externalUrl = computed(() => {
    this.formValue();
    const url = this.form.controls.videoUrl.value.trim();
    return isHttpsUrl(url) ? url : null;
  });

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly uploading = signal<MediaKind | null>(null);
  protected readonly uploadStatus = signal('');
  protected readonly uploadError = signal<string | null>(null);
  /** URLs locals dels fitxers que s'acaben de pujar (encara sense guardar). */
  protected readonly videoPreview = signal<string | null>(null);
  private readonly videoLocalType = signal<string | null>(null);
  protected readonly thumbnailPreview = signal<string | null>(null);
  /** Subtítols triats ara (URL local) i els desats (baixats com a blob: el `<track>` és local). */
  private readonly subtitlePreviews = signal<Partial<Record<Locale, string>>>({});
  private readonly savedTracks = signal<Partial<Record<Locale, string>>>({});
  private trackLoads = 0;
  /** Vídeo que es veu (com a llista d'un o cap element, per recrear el `<video>` si canvia). */
  protected readonly videoShown = computed(() => {
    this.formValue();
    const exercise = this.current();
    const preview = mediaPreview(
      this.videoPreview(),
      this.form.controls.videoAssetId.value,
      exercise?.videoAssetId,
      exercise?.preview?.videoUrl,
      exercise?.preview?.videoMimeType ?? null,
      this.videoLocalType(),
    );
    return preview ? [preview] : [];
  });
  /** Pistes de subtítols de la vista prèvia: les dels idiomes que el formulari té. */
  protected readonly subtitleTracks = computed(() => {
    this.formValue();
    this.i18n.lang();
    const saved = this.current()?.subtitles ?? [];
    return SUPPORTED_LOCALES.flatMap((locale) => {
      const assetId = this.form.controls.subtitles.controls[locale].value;
      if (!assetId) return [];
      const keptSaved = saved.some((s) => s.locale === locale && s.assetId === assetId);
      const src =
        this.subtitlePreviews()[locale] ?? (keptSaved ? this.savedTracks()[locale] : undefined);
      return src ? [{ locale, src, label: this.i18n.t(`catalog.languageTabs.${locale}`) }] : [];
    });
  });
  /** El vídeo és WebM: els iPhone amb iOS anterior al 17.4 no el reprodueixen (ADR-083). */
  protected readonly webmNotice = computed(() => {
    const type = this.videoShown()[0]?.type;
    return !!type && IOS_UNSUPPORTED_VIDEO_TYPES.includes(type);
  });
  protected readonly thumbnailShown = computed(() => {
    this.formValue();
    const exercise = this.current();
    return mediaPreview(
      this.thumbnailPreview(),
      this.form.controls.thumbnailAssetId.value,
      exercise?.thumbnailAssetId,
      exercise?.preview?.thumbnailUrl,
    );
  });
  private readonly attempted = signal(false);
  protected readonly videoRequired = computed(() => {
    this.formValue();
    return this.attempted() && this.form.controls.videoAssetId.hasError('required');
  });

  constructor() {
    // El formulari segueix l'exercici carregat (o queda buit per a un de nou).
    effect(() => {
      const exercise = this.current();
      untracked(() => this.fill(exercise));
    });
    effect(() => {
      const editable = this.editable();
      untracked(() =>
        editable ? this.form.enable({ emitEvent: false }) : this.form.disable({ emitEvent: false }),
      );
    });
    // Els camps del vídeo només són obligatoris amb l'opció corresponent.
    this.form.controls.videoMode.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      for (const name of ['videoAssetId', 'videoUrl', 'videoLicense'] as const) {
        this.form.controls[name].updateValueAndValidity();
      }
    });
    // Els subtítols desats es baixen per a la vista prèvia (URL signada → blob local).
    effect(() => {
      const subtitles = this.current()?.preview?.subtitles ?? [];
      untracked(() => void this.loadSavedTracks(subtitles));
    });
    inject(DestroyRef).onDestroy(() => {
      this.clearPreviews();
      this.trackLoads++;
      this.setSavedTracks({});
    });
  }

  private async loadSavedTracks(subtitles: { locale: Locale; url: string }[]): Promise<void> {
    const load = ++this.trackLoads;
    const entries = await Promise.all(
      subtitles.map(async ({ locale, url }) => {
        try {
          const response = await fetch(url);
          const src = response.ok ? vttObjectUrl(await response.arrayBuffer()) : null;
          return src ? ([locale, src] as const) : null;
        } catch {
          return null;
        }
      }),
    );
    const tracks = Object.fromEntries(entries.filter((entry) => entry !== null));
    // Si mentrestant ha canviat l'exercici, aquestes ja no valen.
    if (load !== this.trackLoads) {
      for (const src of Object.values(tracks)) URL.revokeObjectURL(src);
      return;
    }
    this.setSavedTracks(tracks);
  }

  private setSavedTracks(tracks: Partial<Record<Locale, string>>): void {
    for (const src of Object.values(this.savedTracks())) URL.revokeObjectURL(src);
    this.savedTracks.set(tracks);
  }

  private fill(exercise: BoCatalogExercise | null): void {
    this.clearPreviews();
    this.attempted.set(false);
    this.error.set(null);
    this.uploadError.set(null);
    this.uploadStatus.set('');
    this.form.reset({
      texts: i18nFormValue(EXERCISE_TEXT_FIELDS, {
        title: exercise?.title,
        description: exercise?.description,
        precautions: exercise?.precautions,
      }),
      load: Object.fromEntries(LOAD_KEYS.map((key) => [key, exercise?.defaultLoad[key] ?? null])),
      tags: exercise?.tags.join(', ') ?? '',
      videoMode: exercise?.videoAssetId ? 'upload' : exercise?.videoUrl ? 'external' : 'none',
      videoAssetId: exercise?.videoAssetId ?? null,
      videoUrl: exercise?.videoUrl ?? '',
      videoLicense: exercise?.videoLicense ?? '',
      thumbnailAssetId: exercise?.thumbnailAssetId ?? null,
      subtitles: Object.fromEntries(
        SUPPORTED_LOCALES.map((locale) => [
          locale,
          exercise?.subtitles.find((s) => s.locale === locale)?.assetId ?? null,
        ]),
      ) as Record<Locale, string | null>,
    });
  }

  /** Cos de la petició (exportat per als tests). */
  input(): ExerciseInput {
    return exerciseInput(this.form.getRawValue());
  }

  async pick(event: Event, kind: MediaKind): Promise<void> {
    const element = event.target as HTMLInputElement;
    const file = element.files?.[0];
    element.value = '';
    if (!file) return;
    this.uploadError.set(null);
    if (!(ALLOWED_MEDIA_TYPES[kind] as readonly string[]).includes(file.type)) {
      this.uploadError.set(this.i18n.t('common.errors.fileType'));
      return;
    }
    const what = kind === 'VIDEO' ? 'video' : 'thumbnail';
    this.uploading.set(kind);
    this.uploadStatus.set(this.i18n.t(`catalog.exercise.${what}.uploading`));
    try {
      const asset = await uploadMedia(this.http, this.baseUrl, file);
      const control =
        kind === 'VIDEO' ? this.form.controls.videoAssetId : this.form.controls.thumbnailAssetId;
      control.markAsDirty();
      control.setValue(asset.id);
      this.setPreview(kind, file);
      this.uploadStatus.set(this.i18n.t(`catalog.exercise.${what}.uploaded`));
    } catch (error) {
      this.uploadStatus.set('');
      this.uploadError.set(uploadErrorMessage(error));
    } finally {
      this.uploading.set(null);
    }
  }

  /** Puja els subtítols d'un idioma (ADR-083). */
  async pickSubtitle(event: Event, locale: Locale): Promise<void> {
    const element = event.target as HTMLInputElement;
    const file = element.files?.[0];
    element.value = '';
    if (!file) return;
    this.uploadError.set(null);
    if (!isVttFile(file)) {
      this.uploadError.set(this.i18n.t('catalog.exercise.subtitles.fileType'));
      return;
    }
    this.uploading.set('SUBTITLE');
    this.uploadStatus.set(this.i18n.t('catalog.exercise.subtitles.uploading'));
    try {
      const asset = await uploadMedia(this.http, this.baseUrl, file, 'CATALOG', VTT);
      const control = this.form.controls.subtitles.controls[locale];
      control.markAsDirty();
      control.setValue(asset.id);
      this.setSubtitlePreview(locale, file);
      this.uploadStatus.set(this.i18n.t('catalog.exercise.subtitles.uploaded'));
    } catch (error) {
      this.uploadStatus.set('');
      this.uploadError.set(uploadErrorMessage(error));
    } finally {
      this.uploading.set(null);
    }
  }

  removeSubtitle(locale: Locale): void {
    const control = this.form.controls.subtitles.controls[locale];
    control.markAsDirty();
    control.setValue(null);
    this.setSubtitlePreview(locale, null);
    this.uploadStatus.set('');
  }

  private setSubtitlePreview(locale: Locale, file: File | null): void {
    const previous = this.subtitlePreviews()[locale];
    if (previous) URL.revokeObjectURL(previous);
    const src = file ? vttObjectUrl(file) : null;
    this.subtitlePreviews.update((all) => {
      const next = { ...all };
      if (src) next[locale] = src;
      else delete next[locale];
      return next;
    });
  }

  removeMedia(kind: MediaKind): void {
    const control =
      kind === 'VIDEO' ? this.form.controls.videoAssetId : this.form.controls.thumbnailAssetId;
    control.markAsDirty();
    control.setValue(null);
    this.setPreview(kind, null);
    this.uploadStatus.set('');
  }

  private setPreview(kind: MediaKind, file: File | null): void {
    const target = kind === 'VIDEO' ? this.videoPreview : this.thumbnailPreview;
    const previous = target();
    if (previous) URL.revokeObjectURL(previous);
    target.set(
      file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null,
    );
    if (kind === 'VIDEO') this.videoLocalType.set(file?.type || null);
  }

  private clearPreviews(): void {
    this.setPreview('VIDEO', null);
    this.setPreview('IMAGE', null);
    for (const locale of SUPPORTED_LOCALES) this.setSubtitlePreview(locale, null);
  }

  discard(): void {
    this.fill(this.current());
  }

  protected onTransition(item: BoCatalogExercise | BoCatalogTreatment): void {
    // El canvi d'estat no retorna les URLs de previsualització: es conserven les que ja hi havia.
    const next = item as BoCatalogExercise;
    const preview = next.preview ?? this.current()?.preview;
    this.current.set(preview ? { ...next, preview } : next);
  }

  async save(): Promise<void> {
    if (!this.editable() || this.busy()) return;
    this.attempted.set(true);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(this.i18n.t('catalog.form.invalid'));
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const existing = this.current();
      if (existing) {
        const saved = await this.api.updateExercise(existing.id, this.input());
        this.current.set(saved);
        this.snackBar.open(this.i18n.t('catalog.form.saved'), undefined, { duration: 4000 });
      } else {
        const created = await this.api.createExercise(this.input());
        this.form.markAsPristine();
        this.snackBar.open(this.i18n.t('catalog.exercise.created'), undefined, { duration: 4000 });
        await this.router.navigate(['/cataleg/exercicis', created.id], { replaceUrl: true });
      }
    } catch (error) {
      this.error.set(catalogErrorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
