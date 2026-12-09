import { Component, input } from '@angular/core';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTabsModule } from '@angular/material/tabs';
import { type I18nText, type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';

/** Un camp traduïble del formulari (títol, descripció…). */
export interface I18nFieldDef {
  /** Nom del camp: `title`, `description`… */
  readonly key: string;
  /** Clau del text de l'etiqueta. */
  readonly label: string;
  readonly maxLength: number;
  readonly multiline?: boolean;
  /** Obligatori en català, la llengua font del contingut (ADR-024). */
  readonly required?: boolean;
}

export type LocaleFieldsForm = FormGroup<Record<string, FormControl<string>>>;
export type I18nFieldsForm = FormGroup<{
  ca: LocaleFieldsForm;
  es: LocaleFieldsForm;
  en: LocaleFieldsForm;
}>;
export type I18nFieldsValue = Record<Locale, Record<string, string>>;

/** Obligatori i no només amb espais (l'API rep el text retallat). */
function notBlank(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim() ? null : { required: true };
}

export function i18nFieldsForm(fields: readonly I18nFieldDef[]): I18nFieldsForm {
  const group = (locale: Locale): LocaleFieldsForm =>
    new FormGroup(
      Object.fromEntries(
        fields.map((field) => [
          field.key,
          new FormControl('', {
            nonNullable: true,
            validators: [
              Validators.maxLength(field.maxLength),
              ...(locale === 'ca' && field.required ? [Validators.required, notBlank] : []),
            ],
          }),
        ]),
      ),
    );
  return new FormGroup({ ca: group('ca'), es: group('es'), en: group('en') });
}

/** Un camp en tots els idiomes: el català sempre; el castellà i l'anglès, només si s'han escrit. */
export function i18nValue(value: I18nFieldsValue, key: string): I18nText {
  const text = (locale: Locale) => value[locale]?.[key]?.trim() ?? '';
  const result: I18nText = { ca: text('ca') };
  for (const locale of ['es', 'en'] as const) {
    const translated = text(locale);
    if (translated) result[locale] = translated;
  }
  return result;
}

/** Valor del formulari a partir dels textos d'un contingut (buit si no n'hi ha). */
export function i18nFormValue(
  fields: readonly I18nFieldDef[],
  texts: Partial<Record<string, I18nText>>,
): I18nFieldsValue {
  return Object.fromEntries(
    SUPPORTED_LOCALES.map((locale) => [
      locale,
      Object.fromEntries(fields.map((field) => [field.key, texts[field.key]?.[locale] ?? ''])),
    ]),
  ) as I18nFieldsValue;
}

/**
 * Camps traduïbles en pestanyes (català, castellà, anglès). El català és la font i els camps
 * obligatoris ho són en català; si una pestanya té errors, la seva etiqueta ho diu.
 */
@Component({
  selector: 'er-i18n-fields',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatTabsModule, TranslatePipe],
  template: `
    <mat-tab-group
      animationDuration="0ms"
      mat-stretch-tabs="false"
      mat-align-tabs="start"
      [aria-label]="label()"
    >
      @for (locale of locales; track locale) {
        <mat-tab>
          <ng-template mat-tab-label>
            {{ 'catalog.languageTabs.' + locale | translate }}
            @if (tabInvalid(locale)) {
              <span class="tab-error" aria-hidden="true">&nbsp;!</span>
              <span class="er-visually-hidden">{{ 'catalog.form.tabHasErrors' | translate }}</span>
            }
          </ng-template>
          <div class="fields" [formGroup]="group().controls[locale]">
            @for (field of fields(); track field.key) {
              <mat-form-field appearance="outline">
                <mat-label
                  >{{ field.label | translate }} ({{
                    'catalog.languages.' + locale | translate
                  }})</mat-label
                >
                @if (field.multiline) {
                  <textarea
                    matInput
                    rows="4"
                    [formControlName]="field.key"
                    [attr.maxlength]="field.maxLength"
                    [attr.lang]="locale"
                    [attr.data-testid]="testId() + '-' + field.key + '-' + locale"
                  ></textarea>
                } @else {
                  <input
                    matInput
                    [formControlName]="field.key"
                    [attr.maxlength]="field.maxLength"
                    [attr.lang]="locale"
                    [attr.data-testid]="testId() + '-' + field.key + '-' + locale"
                  />
                }
                @if (control(locale, field.key).hasError('required')) {
                  <mat-error>{{ 'catalog.form.requiredInCatalan' | translate }}</mat-error>
                }
              </mat-form-field>
            }
          </div>
        </mat-tab>
      }
    </mat-tab-group>
  `,
  styles: `
    .fields {
      display: grid;
      gap: 0.25rem;
      padding-top: 1rem;
    }
    .tab-error {
      color: var(--mat-sys-error);
      font-weight: 700;
    }
  `,
})
export class I18nFieldsComponent {
  readonly group = input.required<I18nFieldsForm>();
  readonly fields = input.required<readonly I18nFieldDef[]>();
  /** Nom accessible de la llista de pestanyes. */
  readonly label = input.required<string>();
  /** Prefix dels `data-testid` (`<prefix>-<camp>-<idioma>`). */
  readonly testId = input.required<string>();

  protected readonly locales = SUPPORTED_LOCALES;

  protected control(locale: Locale, key: string): FormControl<string> {
    return this.group().controls[locale].controls[key]!;
  }

  protected tabInvalid(locale: Locale): boolean {
    const group = this.group().controls[locale];
    return group.invalid && group.touched;
  }
}
