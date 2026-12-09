import { Component, computed, inject, signal } from '@angular/core';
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
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import {
  MatTimepicker,
  MatTimepickerInput,
  MatTimepickerToggle,
} from '@angular/material/timepicker';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import {
  LEGAL_DOCUMENT_TYPES,
  type LegalDocumentSummary,
  type LegalDocumentType,
  type Locale,
  LOCALE_NAMES,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import type { DateValue } from '../core/date-fields';
import { marked } from 'marked';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import {
  currentLegal,
  dateTimeLabel,
  legalStates,
  legalTypeLabel,
  nextVersion,
} from './admin-helpers';
import { BoAdminApi, type LegalPublishInput } from './bo-admin.api';

/** Placeholders que l'API substitueix per les dades del responsable. */
const PLACEHOLDERS = ['{{ENTITAT}}', '{{ADREÇA}}', '{{EMAIL_DPD}}'];

/** La data d'entrada en vigor no pot ser passada (l'API ho rebutja). */
function notPast(control: AbstractControl<DateValue | null>): ValidationErrors | null {
  const value = control.value;
  return value && new Date(value).getTime() < Date.now() - 60_000 ? { past: true } : null;
}

/**
 * Textos legals versionats (RF-BO-7, ADR-062): versions per tipus i idioma, la vigent i les programades,
 * i el formulari per publicar-ne una de nova amb vista prèvia del Markdown.
 */
@Component({
  selector: 'er-legal-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    // Les peces soltes: el mòdul porta el seu MatDatepickerIntl i no es traduiria (ADR-092).
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatTimepicker,
    MatTimepickerInput,
    MatTimepickerToggle,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    TranslatePipe,
  ],
  // Les etiquetes del calendari, traduïdes (ADR-092).
  providers: [provideDatepickerIntl()],
  template: `
    <h1>{{ 'admin.legal.title' | translate }}</h1>
    <p class="muted">{{ 'admin.legal.intro' | translate }}</p>

    @if (loading() && docs().length === 0) {
      <mat-spinner diameter="32" [attr.aria-label]="'admin.legal.loading' | translate" />
    } @else if (loadError()) {
      <p class="er-error" role="alert">{{ loadError() }}</p>
    } @else {
      @for (group of groups(); track group.type) {
        <section class="type">
          <h2>{{ group.label }}</h2>
          @if (group.docs.length === 0) {
            <p class="muted">{{ 'admin.legal.noVersions' | translate }}</p>
          } @else {
            <table
              mat-table
              [dataSource]="group.docs"
              [attr.aria-label]="group.label"
              [attr.data-legal-type]="group.type"
            >
              <ng-container matColumnDef="locale">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'admin.legal.columns.locale' | translate }}
                </th>
                <td mat-cell *matCellDef="let d">{{ localeName(d) }}</td>
              </ng-container>
              <ng-container matColumnDef="version">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'admin.legal.columns.version' | translate }}
                </th>
                <td mat-cell *matCellDef="let d">{{ d.version }}</td>
              </ng-container>
              <ng-container matColumnDef="docTitle">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'admin.legal.columns.title' | translate }}
                </th>
                <td mat-cell *matCellDef="let d">{{ d.title }}</td>
              </ng-container>
              <ng-container matColumnDef="publishedAt">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'admin.legal.columns.publishedAt' | translate }}
                </th>
                <td mat-cell *matCellDef="let d">{{ when(d.publishedAt) }}</td>
              </ng-container>
              <ng-container matColumnDef="state">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'admin.legal.columns.state' | translate }}
                </th>
                <td mat-cell *matCellDef="let d">
                  <span class="state" [attr.data-state]="stateOf(d)">
                    {{ 'admin.legal.states.' + stateOf(d) | translate }}
                  </span>
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
            </table>
          }
        </section>
      }
    }

    <mat-card appearance="outlined" class="editor">
      <mat-card-content>
        <h2>{{ 'admin.legal.form.title' | translate }}</h2>
        <form [formGroup]="form" (ngSubmit)="publish()" novalidate>
          <div class="fields">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.legal.form.type' | translate }}</mat-label>
              <mat-select formControlName="type">
                @for (type of types; track type) {
                  <mat-option [value]="type">{{ typeText(type) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.legal.form.locale' | translate }}</mat-label>
              <mat-select formControlName="locale">
                @for (locale of locales; track locale) {
                  <mat-option [value]="locale">{{ localeNames[locale] }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.legal.form.version' | translate }}</mat-label>
              <input matInput formControlName="version" maxlength="20" />
              <mat-hint>{{ 'admin.legal.form.versionHint' | translate }}</mat-hint>
              @if (form.controls.version.invalid) {
                <mat-error>{{ 'admin.legal.form.versionError' | translate }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.legal.form.publishedAt' | translate }}</mat-label>
              <input matInput [matDatepicker]="publishedDatePicker" formControlName="publishedAt" />
              <mat-datepicker-toggle matIconSuffix [for]="publishedDatePicker" />
              <mat-datepicker #publishedDatePicker />
              <mat-hint>{{ 'admin.legal.form.publishedAtHint' | translate }}</mat-hint>
              @if (form.controls.publishedAt.hasError('past')) {
                <mat-error>{{ 'admin.legal.form.pastError' | translate }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.legal.form.publishedTime' | translate }}</mat-label>
              <input matInput [matTimepicker]="publishedTimePicker" formControlName="publishedAt" />
              <mat-timepicker-toggle
                matIconSuffix
                [for]="publishedTimePicker"
                [aria-label]="'common.timepicker.open' | translate"
              />
              <mat-timepicker #publishedTimePicker interval="15m" />
            </mat-form-field>
          </div>

          <div class="base">
            <button
              mat-stroked-button
              type="button"
              [disabled]="!base() || loadingBase()"
              (click)="startFromCurrent()"
            >
              {{ 'admin.legal.form.fromCurrent' | translate }}
            </button>
            <span class="muted">
              @if (base(); as b) {
                {{
                  'admin.legal.form.currentIs'
                    | translate
                      : { version: b.version, title: b.title, locale: localeNames[b.locale] }
                }}
              } @else {
                {{ 'admin.legal.form.noCurrent' | translate }}
              }
            </span>
          </div>

          <mat-form-field appearance="outline" class="wide">
            <mat-label>{{ 'admin.legal.form.docTitle' | translate }}</mat-label>
            <input matInput formControlName="title" maxlength="200" />
            @if (form.controls.title.invalid) {
              <mat-error>{{ 'admin.legal.form.required' | translate }}</mat-error>
            }
          </mat-form-field>

          <div class="split">
            <mat-form-field appearance="outline" class="wide">
              <mat-label>{{ 'admin.legal.form.body' | translate }}</mat-label>
              <textarea matInput formControlName="body" rows="18"></textarea>
              <mat-hint>{{
                'admin.legal.form.bodyHint' | translate: { list: placeholders }
              }}</mat-hint>
              @if (form.controls.body.invalid) {
                <mat-error>{{ 'admin.legal.form.required' | translate }}</mat-error>
              }
            </mat-form-field>
            <section class="preview" aria-labelledby="legal-preview-title">
              <h3 id="legal-preview-title">{{ 'admin.legal.form.preview' | translate }}</h3>
              @if (previewHtml()) {
                <div class="markdown" [innerHTML]="previewHtml()"></div>
              } @else {
                <p class="muted">{{ 'admin.legal.form.previewEmpty' | translate }}</p>
              }
            </section>
          </div>

          <p class="warning" role="note">{{ 'admin.legal.form.reacceptNotice' | translate }}</p>
          <button mat-flat-button type="submit" [disabled]="busy()">
            {{ 'admin.legal.form.submit' | translate }}
          </button>
        </form>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 1.25rem 0 0.5rem;
      font: var(--mat-sys-title-large);
    }
    h3 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    table {
      max-width: 64rem;
    }
    .state {
      font-weight: 600;
    }
    .state[data-state='CURRENT'] {
      color: var(--mat-sys-primary);
    }
    .state[data-state='PREVIOUS'] {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .editor {
      max-width: 72rem;
      margin-top: 2rem;
    }
    .editor h2 {
      margin-top: 0;
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
      gap: 0.25rem 1rem;
    }
    .base {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      margin: 0.5rem 0 1rem;
    }
    .wide {
      width: 100%;
    }
    .split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
    }
    .preview {
      max-height: 32rem;
      overflow: auto;
      padding: 0.75rem 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    .warning {
      padding: 0.75rem 1rem;
      border-radius: 8px;
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    @media (max-width: 960px) {
      .split {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class LegalPage {
  private readonly api = inject(BoAdminApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly columns = ['locale', 'version', 'docTitle', 'publishedAt', 'state'];
  protected readonly types = LEGAL_DOCUMENT_TYPES;
  protected readonly locales = SUPPORTED_LOCALES;
  protected readonly localeNames = LOCALE_NAMES;
  protected readonly placeholders = PLACEHOLDERS.join(', ');

  protected readonly docs = signal<LegalDocumentSummary[]>([]);
  protected readonly loading = signal(false);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  private readonly now = signal(new Date());
  private readonly states = computed(() => legalStates(this.docs(), this.now()));
  protected readonly groups = computed(() => {
    this.i18n.lang();
    return LEGAL_DOCUMENT_TYPES.map((type) => ({
      type,
      label: legalTypeLabel(type),
      docs: this.docs().filter((d) => d.type === type),
    }));
  });
  protected readonly busy = signal(false);
  protected readonly loadingBase = signal(false);

  readonly form = new FormGroup({
    type: new FormControl<LegalDocumentType>('TERMS', { nonNullable: true }),
    locale: new FormControl<Locale>('ca', { nonNullable: true }),
    version: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d+\.\d+(\.\d+)?$/)],
    }),
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    body: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200_000)],
    }),
    publishedAt: new FormControl<DateValue | null>('', {
      nonNullable: true,
      validators: [notPast],
    }),
  });

  private readonly type = toSignal(this.form.controls.type.valueChanges, {
    initialValue: this.form.controls.type.value,
  });
  private readonly locale = toSignal(this.form.controls.locale.valueChanges, {
    initialValue: this.form.controls.locale.value,
  });
  private readonly body = toSignal(this.form.controls.body.valueChanges, { initialValue: '' });
  /** Versió vigent del tipus i l'idioma triats (o la catalana), per partir-ne. */
  protected readonly base = computed(() =>
    currentLegal(this.docs(), this.type(), this.locale(), this.now()),
  );
  /** Angular saneja l'HTML en assignar-lo a `innerHTML`. */
  protected readonly previewHtml = computed(() => {
    const body = this.body();
    return body.trim() ? marked.parse(body, { async: false }) : '';
  });

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.docs.set(await this.api.legalVersions());
      this.now.set(new Date());
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected localeName(doc: LegalDocumentSummary): string {
    return LOCALE_NAMES[doc.locale];
  }

  protected stateOf(doc: LegalDocumentSummary): string {
    return this.states().get(doc.id) ?? 'PREVIOUS';
  }

  protected when(iso: string): string {
    return dateTimeLabel(iso, this.i18n.lang());
  }

  protected typeText(type: LegalDocumentType): string {
    this.i18n.lang();
    return legalTypeLabel(type);
  }

  /** Carrega el títol i el cos de la versió vigent i proposa el número de versió següent. */
  protected async startFromCurrent(): Promise<void> {
    const base = this.base();
    if (!base) return;
    this.loadingBase.set(true);
    try {
      const doc = await this.api.legalVersion(base.id);
      const { version } = this.form.getRawValue();
      this.form.patchValue({
        title: doc.title,
        body: doc.body,
        version: version.trim() || nextVersion(doc.version),
      });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.loadingBase.set(false);
    }
  }

  async publish(): Promise<void> {
    this.form.controls.publishedAt.updateValueAndValidity();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const input: LegalPublishInput = {
      type: value.type,
      locale: value.locale,
      version: value.version.trim(),
      title: value.title.trim(),
      body: value.body,
      ...(value.publishedAt && { publishedAt: new Date(value.publishedAt).toISOString() }),
    };
    this.busy.set(true);
    try {
      const doc = await this.api.publishLegal(input);
      const scheduled = Date.parse(doc.publishedAt) > Date.now();
      this.snackBar.open(
        this.i18n.t(scheduled ? 'admin.legal.form.scheduled' : 'admin.legal.form.published', {
          version: doc.version,
          date: this.when(doc.publishedAt),
        }),
        undefined,
        { duration: 6000 },
      );
      this.form.reset({ type: value.type, locale: value.locale });
      await this.load();
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(false);
    }
  }
}
