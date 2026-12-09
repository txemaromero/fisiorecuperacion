import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { Router, RouterLink } from '@angular/router';
import {
  type BoCatalogExercise,
  type BoCatalogTreatment,
  type BoCatalogZone,
  BODY_REGION_IDS,
  BodyView,
  CocreationGroup,
  CONTENT_STATUSES,
  type ContentStatus,
  INTL_LOCALE,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { apiErrorCode, errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { BoCatalogApi, type ZoneInput } from './bo-catalog.api';
import { integerValidator, NEW_ID } from './catalog-form';
import {
  allLanguages,
  bodyViewLabel,
  catalogErrorMessage,
  cocreationGroupLabel,
  contentStatusLabel,
  localized,
  matchesSearch,
  parseList,
} from './catalog-labels';
import { canEditCatalog } from './editorial-actions';

/** Pestanyes (valor del paràmetre `?seccio=`). */
export const CATALOG_SECTIONS = ['exercicis', 'tractaments', 'zones'] as const;
type Section = (typeof CATALOG_SECTIONS)[number];

const SLUG = /^[a-z0-9-]{2,40}$/;
const REGIONS: ReadonlySet<string> = new Set(BODY_REGION_IDS);

/** Regions del mapa corporal separades per comes: fins a 20, de les que dibuixa l'app (com a l'API). */
function regionsValidator(control: AbstractControl<string>): ValidationErrors | null {
  const regions = parseList(control.value);
  return regions.length <= 20 && regions.every((r) => REGIONS.has(r)) ? null : { regions: true };
}

function zoneForm() {
  return new FormGroup({
    nameCa: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    nameEs: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    nameEn: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(200)] }),
    slug: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(SLUG)],
    }),
    view: new FormControl<BodyView>('FRONT', { nonNullable: true }),
    cocreationGroup: new FormControl<CocreationGroup>('EEII', { nonNullable: true }),
    regions: new FormControl('', { nonNullable: true, validators: [regionsValidator] }),
    order: new FormControl<number | null>(0, [Validators.min(0), integerValidator]),
  });
}

/** Cos de la petició d'una zona a partir del formulari. */
export function zoneInput(
  value: ReturnType<ReturnType<typeof zoneForm>['getRawValue']>,
): ZoneInput {
  const es = value.nameEs.trim();
  const en = value.nameEn.trim();
  return {
    slug: value.slug.trim(),
    name: { ca: value.nameCa.trim(), ...(es && { es }), ...(en && { en }) },
    svgRegionIds: parseList(value.regions),
    view: value.view,
    cocreationGroup: value.cocreationGroup,
    order: value.order === null ? 0 : Number(value.order),
  };
}

/**
 * Catàleg (RF-BO-6, ADR-063): exercicis, tractaments i zones amb l'estat editorial. Tothom el consulta
 * i revisa; només l'equip editorial (CONTENT_EDITOR i ADMIN) en crea i n'edita.
 */
@Component({
  selector: 'er-catalog-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    MatTabsModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'catalog.title' | translate }}</h1>
    <p class="intro">{{ 'catalog.intro' | translate }}</p>

    <mat-tab-group
      animationDuration="0ms"
      mat-stretch-tabs="false"
      mat-align-tabs="start"
      [aria-label]="'catalog.title' | translate"
      [selectedIndex]="tabIndex()"
      (selectedIndexChange)="selectTab($event)"
    >
      <mat-tab [label]="'catalog.tabs.exercises' | translate">
        <ng-template matTabContent>
          <div class="toolbar">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'catalog.list.search' | translate }}</mat-label>
              <input
                matInput
                type="search"
                data-testid="catalog-exercise-search"
                [formControl]="exerciseSearch"
              />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'catalog.list.status' | translate }}</mat-label>
              <mat-select data-testid="catalog-exercise-status" [formControl]="exerciseStatus">
                <mat-option value="">{{ 'catalog.list.allStatuses' | translate }}</mat-option>
                @for (status of statuses; track status) {
                  <mat-option [value]="status">{{ statusLabel(status) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (canCreate()) {
              <a
                mat-flat-button
                data-testid="catalog-new-exercise"
                [routerLink]="['/cataleg/exercicis', newId]"
                >{{ 'catalog.list.newExercise' | translate }}</a
              >
            }
          </div>
          @if (exercises.isLoading() && !exercises.hasValue()) {
            <mat-spinner diameter="32" [attr.aria-label]="'catalog.list.loading' | translate" />
          } @else if (exercises.error()) {
            <p class="er-error" role="alert">{{ errorText(exercises.error()) }}</p>
          } @else {
            <p class="count" role="status">
              {{ countText(filteredExercises().length) }}
            </p>
            @if (filteredExercises().length > 0) {
              <table
                mat-table
                [dataSource]="filteredExercises()"
                [attr.aria-label]="'catalog.tabs.exercises' | translate"
              >
                <ng-container matColumnDef="title">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.title' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let e">
                    <a [routerLink]="['/cataleg/exercicis', e.id]">{{ text(e.title) }}</a>
                  </td>
                </ng-container>
                <ng-container matColumnDef="status">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.status' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let e">
                    <span class="status" [attr.data-status]="e.status">{{
                      statusLabel(e.status)
                    }}</span>
                  </td>
                </ng-container>
                <ng-container matColumnDef="tags">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.tags' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let e">{{ e.tags.join(', ') || '—' }}</td>
                </ng-container>
                <ng-container matColumnDef="author">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.author' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let e">{{ e.author.fullName }}</td>
                </ng-container>
                <ng-container matColumnDef="updated">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.updated' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let e">{{ date(e.updatedAt) }}</td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="exerciseColumns"></tr>
                <tr mat-row *matRowDef="let row; columns: exerciseColumns"></tr>
              </table>
            }
          }
        </ng-template>
      </mat-tab>

      <mat-tab [label]="'catalog.tabs.treatments' | translate">
        <ng-template matTabContent>
          <div class="toolbar">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'catalog.list.search' | translate }}</mat-label>
              <input
                matInput
                type="search"
                data-testid="catalog-treatment-search"
                [formControl]="treatmentSearch"
              />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'catalog.list.status' | translate }}</mat-label>
              <mat-select data-testid="catalog-treatment-status" [formControl]="treatmentStatus">
                <mat-option value="">{{ 'catalog.list.allStatuses' | translate }}</mat-option>
                @for (status of statuses; track status) {
                  <mat-option [value]="status">{{ statusLabel(status) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            @if (canCreate()) {
              <a
                mat-flat-button
                data-testid="catalog-new-treatment"
                [routerLink]="['/cataleg/tractaments', newId]"
                >{{ 'catalog.list.newTreatment' | translate }}</a
              >
            }
          </div>
          @if (treatments.isLoading() && !treatments.hasValue()) {
            <mat-spinner diameter="32" [attr.aria-label]="'catalog.list.loading' | translate" />
          } @else if (treatments.error()) {
            <p class="er-error" role="alert">{{ errorText(treatments.error()) }}</p>
          } @else {
            <p class="count" role="status">
              {{ countText(filteredTreatments().length) }}
            </p>
            @if (filteredTreatments().length > 0) {
              <table
                mat-table
                [dataSource]="filteredTreatments()"
                [attr.aria-label]="'catalog.tabs.treatments' | translate"
              >
                <ng-container matColumnDef="name">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.name' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">
                    <a [routerLink]="['/cataleg/tractaments', t.id]">{{ text(t.name) }}</a>
                  </td>
                </ng-container>
                <ng-container matColumnDef="pathology">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.pathology' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">{{ text(t.pathology) }}</td>
                </ng-container>
                <ng-container matColumnDef="zone">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.zone' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">{{ zoneName(t.zoneId) }}</td>
                </ng-container>
                <ng-container matColumnDef="phase">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.phase' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">{{ t.phase ?? '—' }}</td>
                </ng-container>
                <ng-container matColumnDef="exercises">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.exercises' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">{{ t.exerciseIds.length }}</td>
                </ng-container>
                <ng-container matColumnDef="status">
                  <th mat-header-cell *matHeaderCellDef scope="col">
                    {{ 'catalog.list.columns.status' | translate }}
                  </th>
                  <td mat-cell *matCellDef="let t">
                    <span class="status" [attr.data-status]="t.status">{{
                      statusLabel(t.status)
                    }}</span>
                  </td>
                </ng-container>
                <tr mat-header-row *matHeaderRowDef="treatmentColumns"></tr>
                <tr mat-row *matRowDef="let row; columns: treatmentColumns"></tr>
              </table>
            }
          }
        </ng-template>
      </mat-tab>

      <mat-tab [label]="'catalog.tabs.zones' | translate">
        <ng-template matTabContent>
          <p class="hint">{{ 'catalog.zones.intro' | translate }}</p>
          @if (canCreate() && !zoneEditing()) {
            <div class="toolbar">
              <button
                mat-flat-button
                type="button"
                data-testid="catalog-new-zone"
                (click)="editZone('new')"
              >
                {{ 'catalog.zones.new' | translate }}
              </button>
            </div>
          }

          @if (zoneEditing(); as editing) {
            <form
              class="zone-form"
              novalidate
              aria-labelledby="zone-form-title"
              [formGroup]="zoneForm"
              (ngSubmit)="saveZone()"
            >
              <h2 id="zone-form-title" tabindex="-1" #zoneFormTitle>
                @if (editing === 'new') {
                  {{ 'catalog.zones.new' | translate }}
                } @else {
                  {{ 'catalog.zones.editTitle' | translate: { name: text(editing.name) } }}
                }
              </h2>
              <div class="row">
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.nameCa' | translate }}</mat-label>
                  <input
                    matInput
                    lang="ca"
                    formControlName="nameCa"
                    maxlength="200"
                    data-testid="zone-name-ca"
                  />
                  @if (zoneForm.controls.nameCa.hasError('required')) {
                    <mat-error>{{ 'catalog.form.requiredInCatalan' | translate }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.nameEs' | translate }}</mat-label>
                  <input matInput lang="es" formControlName="nameEs" maxlength="200" />
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.nameEn' | translate }}</mat-label>
                  <input matInput lang="en" formControlName="nameEn" maxlength="200" />
                </mat-form-field>
              </div>
              <div class="row">
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.slug' | translate }}</mat-label>
                  <input matInput formControlName="slug" maxlength="40" data-testid="zone-slug" />
                  <mat-hint>{{ 'catalog.zones.slugHint' | translate }}</mat-hint>
                  @if (zoneForm.controls.slug.invalid) {
                    <mat-error>{{ 'catalog.zones.slugError' | translate }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.view' | translate }}</mat-label>
                  <mat-select formControlName="view">
                    @for (view of views; track view) {
                      <mat-option [value]="view">{{ viewLabel(view) }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'catalog.zones.fields.group' | translate }}</mat-label>
                  <mat-select formControlName="cocreationGroup">
                    @for (group of groups; track group) {
                      <mat-option [value]="group">{{ groupLabel(group) }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              </div>
              <div class="row">
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'catalog.zones.fields.regions' | translate }}</mat-label>
                  <input matInput formControlName="regions" data-testid="zone-regions" />
                  <mat-hint>{{ 'catalog.zones.regionsHint' | translate }}</mat-hint>
                  @if (zoneForm.controls.regions.invalid) {
                    <mat-error>{{ 'catalog.zones.regionsError' | translate }}</mat-error>
                  }
                </mat-form-field>
                <mat-form-field appearance="outline" class="number">
                  <mat-label>{{ 'catalog.zones.fields.order' | translate }}</mat-label>
                  <input matInput type="number" min="0" formControlName="order" />
                  @if (zoneForm.controls.order.invalid) {
                    <mat-error>{{ 'catalog.treatment.orderError' | translate }}</mat-error>
                  }
                </mat-form-field>
              </div>
              @if (zoneError(); as message) {
                <p class="er-error" role="alert">{{ message }}</p>
              }
              <div class="actions">
                <button
                  mat-flat-button
                  type="submit"
                  data-testid="zone-save"
                  [disabled]="zoneBusy()"
                >
                  {{ 'common.actions.save' | translate }}
                </button>
                <button mat-button type="button" (click)="closeZone()">
                  {{ 'common.actions.cancel' | translate }}
                </button>
              </div>
            </form>
          }

          @if (zones.isLoading() && !zones.hasValue()) {
            <mat-spinner diameter="32" [attr.aria-label]="'catalog.list.loading' | translate" />
          } @else if (zones.error()) {
            <p class="er-error" role="alert">{{ errorText(zones.error()) }}</p>
          } @else if (zoneRows().length === 0) {
            <p role="status">{{ 'catalog.zones.empty' | translate }}</p>
          } @else {
            <table
              mat-table
              [dataSource]="zoneRows()"
              [attr.aria-label]="'catalog.tabs.zones' | translate"
            >
              <ng-container matColumnDef="order">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.fields.order' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ z.zone.order }}</td>
              </ng-container>
              <ng-container matColumnDef="name">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.list.columns.name' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ text(z.zone.name) }}</td>
              </ng-container>
              <ng-container matColumnDef="slug">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.fields.slug' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ z.zone.slug }}</td>
              </ng-container>
              <ng-container matColumnDef="view">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.fields.view' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ viewLabel(z.zone.view) }}</td>
              </ng-container>
              <ng-container matColumnDef="group">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.fields.group' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ groupLabel(z.zone.cocreationGroup) }}</td>
              </ng-container>
              <ng-container matColumnDef="regions">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.fields.regions' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ z.zone.svgRegionIds.join(', ') || '—' }}</td>
              </ng-container>
              <ng-container matColumnDef="treatments">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.treatments' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">{{ z.treatments }}</td>
              </ng-container>
              <ng-container matColumnDef="actions">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'catalog.zones.actions' | translate }}
                </th>
                <td mat-cell *matCellDef="let z">
                  @if (confirmingDelete() === z.zone.id) {
                    <button
                      mat-flat-button
                      type="button"
                      [disabled]="zoneBusy()"
                      (click)="deleteZone(z.zone)"
                    >
                      {{ 'catalog.zones.confirmDelete' | translate }}
                    </button>
                    <button mat-button type="button" (click)="confirmingDelete.set(null)">
                      {{ 'common.actions.cancel' | translate }}
                    </button>
                  } @else {
                    <button
                      mat-button
                      type="button"
                      [attr.aria-label]="
                        'catalog.zones.editLabel' | translate: { name: text(z.zone.name) }
                      "
                      (click)="editZone(z.zone)"
                    >
                      {{ 'common.actions.edit' | translate }}
                    </button>
                    @if (z.treatments === 0) {
                      <button
                        mat-button
                        type="button"
                        [attr.aria-label]="
                          'catalog.zones.deleteLabel' | translate: { name: text(z.zone.name) }
                        "
                        (click)="confirmingDelete.set(z.zone.id)"
                      >
                        {{ 'common.actions.delete' | translate }}
                      </button>
                    }
                  }
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="zoneColumns()"></tr>
              <tr mat-row *matRowDef="let row; columns: zoneColumns()"></tr>
            </table>
          }
        </ng-template>
      </mat-tab>
    </mat-tab-group>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .intro,
    .hint {
      margin: 0 0 1rem;
      max-width: 60rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .hint {
      margin-top: 1rem;
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 1rem;
      padding-top: 1rem;
    }
    .count {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-body-medium);
    }
    .status {
      display: inline-block;
      padding: 0 0.5rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-large);
    }
    table {
      max-width: 72rem;
    }
    .zone-form {
      display: grid;
      gap: 0.5rem;
      max-width: 56rem;
      margin: 1rem 0;
      padding: 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .grow {
      flex: 1;
      min-width: 16rem;
    }
    .number {
      width: 8rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
    }
  `,
})
export class CatalogPage {
  /** Pestanya oberta (`?seccio=exercicis|tractaments|zones`). */
  readonly seccio = input<string>();

  private readonly api = inject(BoCatalogApi);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);

  protected readonly newId = NEW_ID;
  protected readonly statuses = CONTENT_STATUSES;
  protected readonly views = Object.values(BodyView);
  protected readonly groups = Object.values(CocreationGroup);
  protected readonly exerciseColumns = ['title', 'status', 'tags', 'author', 'updated'];
  protected readonly treatmentColumns = [
    'name',
    'pathology',
    'zone',
    'phase',
    'exercises',
    'status',
  ];

  protected readonly canCreate = computed(() => canEditCatalog(this.auth.user()?.role));
  protected readonly zoneColumns = computed(() => [
    'order',
    'name',
    'slug',
    'view',
    'group',
    'regions',
    'treatments',
    ...(this.canCreate() ? ['actions'] : []),
  ]);
  protected readonly tabIndex = computed(() =>
    Math.max(0, CATALOG_SECTIONS.indexOf((this.seccio() ?? '') as Section)),
  );

  // Es carrega tot el catàleg i es filtra aquí: l'estat i la cerca canvien a l'instant.
  protected readonly exercises = this.api.exercises(signal(''));
  protected readonly treatments = this.api.treatments(signal(''));
  protected readonly zones = this.api.zones();

  protected readonly exerciseSearch = new FormControl('', { nonNullable: true });
  protected readonly exerciseStatus = new FormControl<ContentStatus | ''>('', {
    nonNullable: true,
  });
  protected readonly treatmentSearch = new FormControl('', { nonNullable: true });
  protected readonly treatmentStatus = new FormControl<ContentStatus | ''>('', {
    nonNullable: true,
  });
  private readonly exerciseQuery = toSignal(this.exerciseSearch.valueChanges, { initialValue: '' });
  private readonly exerciseFilter = toSignal(this.exerciseStatus.valueChanges, {
    initialValue: '' as const,
  });
  private readonly treatmentQuery = toSignal(this.treatmentSearch.valueChanges, {
    initialValue: '',
  });
  private readonly treatmentFilter = toSignal(this.treatmentStatus.valueChanges, {
    initialValue: '' as const,
  });

  private readonly zoneList = computed<BoCatalogZone[]>(() =>
    this.zones.hasValue() ? this.zones.value() : [],
  );
  private readonly treatmentList = computed<BoCatalogTreatment[]>(() =>
    this.treatments.hasValue() ? this.treatments.value() : [],
  );

  protected readonly filteredExercises = computed(() => {
    const locale = this.i18n.lang();
    const query = this.exerciseQuery();
    const status = this.exerciseFilter();
    const exercises: BoCatalogExercise[] = this.exercises.hasValue() ? this.exercises.value() : [];
    return exercises
      .filter(
        (e) =>
          (!status || e.status === status) &&
          matchesSearch(query, [...allLanguages(e.title), ...e.tags]),
      )
      .sort((a, b) =>
        localized(a.title, locale).localeCompare(localized(b.title, locale), INTL_LOCALE[locale]),
      );
  });

  protected readonly filteredTreatments = computed(() => {
    const locale = this.i18n.lang();
    const query = this.treatmentQuery();
    const status = this.treatmentFilter();
    const zones = new Map(this.zoneList().map((zone) => [zone.id, zone]));
    return this.treatmentList()
      .filter((t) => {
        const zone = zones.get(t.zoneId);
        const texts = [
          ...allLanguages(t.name),
          ...allLanguages(t.pathology),
          ...(zone ? allLanguages(zone.name) : []),
          ...t.tags,
        ];
        return (!status || t.status === status) && matchesSearch(query, texts);
      })
      .sort((a, b) => {
        // Per zona (en l'ordre de les zones), patologia i fase, com l'app.
        const zoneOrder = (zones.get(a.zoneId)?.order ?? 0) - (zones.get(b.zoneId)?.order ?? 0);
        if (zoneOrder !== 0) return zoneOrder;
        const pathology = localized(a.pathology, locale).localeCompare(
          localized(b.pathology, locale),
          INTL_LOCALE[locale],
        );
        return pathology !== 0 ? pathology : (a.phase ?? 0) - (b.phase ?? 0);
      });
  });

  protected readonly zoneRows = computed(() => {
    const counts = new Map<string, number>();
    for (const t of this.treatmentList()) counts.set(t.zoneId, (counts.get(t.zoneId) ?? 0) + 1);
    return this.zoneList().map((zone) => ({ zone, treatments: counts.get(zone.id) ?? 0 }));
  });

  // --- Zones ---------------------------------------------------------------

  protected readonly zoneForm = zoneForm();
  protected readonly zoneEditing = signal<BoCatalogZone | 'new' | null>(null);
  protected readonly zoneBusy = signal(false);
  protected readonly zoneError = signal<string | null>(null);
  protected readonly confirmingDelete = signal<string | null>(null);
  private readonly zoneFormTitle = viewChild<ElementRef<HTMLElement>>('zoneFormTitle');

  protected text(value: BoCatalogZone['name']): string {
    return localized(value, this.i18n.lang());
  }

  protected statusLabel(status: ContentStatus): string {
    this.i18n.lang();
    return contentStatusLabel(status);
  }

  protected viewLabel(view: BodyView): string {
    this.i18n.lang();
    return bodyViewLabel(view);
  }

  protected groupLabel(group: CocreationGroup): string {
    this.i18n.lang();
    return cocreationGroupLabel(group);
  }

  protected zoneName(zoneId: string): string {
    const zone = this.zoneList().find((z) => z.id === zoneId);
    return zone ? this.text(zone.name) : '—';
  }

  protected countText(count: number): string {
    return this.i18n.plural('catalog.list.count', count);
  }

  protected date(iso: string): string {
    return new Intl.DateTimeFormat(this.i18n.intl(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'Europe/Madrid',
    }).format(new Date(iso));
  }

  protected errorText(error: unknown): string {
    return errorMessage(error);
  }

  selectTab(index: number): void {
    const seccio = CATALOG_SECTIONS[index] ?? CATALOG_SECTIONS[0];
    void this.router.navigate(['/cataleg'], { queryParams: { seccio }, replaceUrl: true });
  }

  editZone(zone: BoCatalogZone | 'new'): void {
    this.zoneError.set(null);
    this.confirmingDelete.set(null);
    this.zoneForm.reset(
      zone === 'new'
        ? {
            order: this.zoneList().reduce((max, z) => Math.max(max, z.order + 1), 0),
          }
        : {
            nameCa: zone.name.ca,
            nameEs: zone.name.es ?? '',
            nameEn: zone.name.en ?? '',
            slug: zone.slug,
            view: zone.view,
            cocreationGroup: zone.cocreationGroup,
            regions: zone.svgRegionIds.join(', '),
            order: zone.order,
          },
    );
    this.zoneEditing.set(zone);
    afterNextRender(() => this.zoneFormTitle()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  closeZone(): void {
    this.zoneEditing.set(null);
    this.zoneError.set(null);
  }

  async saveZone(): Promise<void> {
    const editing = this.zoneEditing();
    if (!editing || this.zoneBusy()) return;
    if (this.zoneForm.invalid) {
      this.zoneForm.markAllAsTouched();
      this.zoneError.set(this.i18n.t('catalog.form.invalid'));
      return;
    }
    this.zoneBusy.set(true);
    this.zoneError.set(null);
    try {
      const input = zoneInput(this.zoneForm.getRawValue());
      if (editing === 'new') await this.api.createZone(input);
      else await this.api.updateZone(editing.id, input);
      this.zones.reload();
      this.zoneEditing.set(null);
      this.snackBar.open(this.i18n.t('catalog.zones.saved'), undefined, { duration: 4000 });
    } catch (error) {
      this.zoneError.set(
        apiErrorCode(error) === 'CONFLICT'
          ? this.i18n.t('catalog.zones.slugTaken')
          : catalogErrorMessage(error),
      );
    } finally {
      this.zoneBusy.set(false);
    }
  }

  async deleteZone(zone: BoCatalogZone): Promise<void> {
    this.zoneBusy.set(true);
    try {
      await this.api.deleteZone(zone.id);
      this.confirmingDelete.set(null);
      this.zones.reload();
      this.snackBar.open(
        this.i18n.t('catalog.zones.deleted', { name: this.text(zone.name) }),
        undefined,
        { duration: 4000 },
      );
    } catch (error) {
      this.snackBar.open(
        apiErrorCode(error) === 'CONFLICT'
          ? this.i18n.t('catalog.zones.hasTreatments')
          : catalogErrorMessage(error),
        this.i18n.t('common.actions.close'),
        { duration: 8000 },
      );
    } finally {
      this.zoneBusy.set(false);
    }
  }
}
