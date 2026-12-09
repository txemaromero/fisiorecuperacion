import { Component, inject, output, signal } from '@angular/core';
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
import { MatSelectModule } from '@angular/material/select';
import {
  ApiErrorCode,
  type BoUserView,
  type Locale,
  LOCALE_NAMES,
  PROFESSIONAL_ROLE_OPTIONS,
  type ProfessionalRole,
  SUPPORTED_LOCALES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { apiErrorOf, errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { professionalInput, roleLabel } from './admin-helpers';
import { BoAdminApi } from './bo-admin.api';

/** Email vàlid un cop treta la resta d'espais (s'envia sense). */
function emailIgnoringSpaces(control: AbstractControl<string>): ValidationErrors | null {
  return Validators.email(new FormControl(control.value.trim()));
}

/**
 * Alta d'un professional (RF-BO-7, ADR-062). L'API li envia un correu per triar la contrasenya i, en el
 * primer inici de sessió, haurà de donar d'alta el TOTP.
 */
@Component({
  selector: 'er-professional-form',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslatePipe,
  ],
  template: `
    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'admin.professional.title' | translate }}</h2>
        <p class="muted">{{ 'admin.professional.notice' | translate }}</p>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="fields">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.fullName' | translate }}</mat-label>
              <input matInput formControlName="fullName" autocomplete="off" maxlength="120" />
              @if (form.controls.fullName.invalid) {
                <mat-error>{{ 'admin.professional.fullNameError' | translate }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.email' | translate }}</mat-label>
              <input matInput type="email" formControlName="email" autocomplete="off" />
              @if (form.controls.email.hasError('taken')) {
                <mat-error>{{ 'admin.professional.emailTaken' | translate }}</mat-error>
              } @else if (form.controls.email.invalid) {
                <mat-error>{{ 'admin.professional.emailError' | translate }}</mat-error>
              }
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.role' | translate }}</mat-label>
              <mat-select formControlName="role">
                @for (role of roles; track role) {
                  <mat-option [value]="role">{{ roleText(role) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.collegiateNumber' | translate }}</mat-label>
              <input matInput formControlName="collegiateNumber" maxlength="40" />
              <mat-hint>{{ 'admin.professional.optional' | translate }}</mat-hint>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.specialty' | translate }}</mat-label>
              <input matInput formControlName="specialty" maxlength="120" />
              <mat-hint>{{ 'admin.professional.optional' | translate }}</mat-hint>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.professional.locale' | translate }}</mat-label>
              <mat-select formControlName="locale">
                @for (locale of locales; track locale) {
                  <mat-option [value]="locale">{{ localeNames[locale] }}</mat-option>
                }
              </mat-select>
              <mat-hint>{{ 'admin.professional.localeHint' | translate }}</mat-hint>
            </mat-form-field>
          </div>
          @if (error(); as text) {
            <p class="er-error" role="alert">{{ text }}</p>
          }
          <div class="actions">
            <button mat-flat-button type="submit" [disabled]="busy()">
              {{ 'admin.professional.submit' | translate }}
            </button>
            <button mat-button type="button" (click)="cancelled.emit()">
              {{ 'common.actions.close' | translate }}
            </button>
          </div>
        </form>
        <p class="done" role="status">
          @if (done(); as user) {
            {{ 'admin.professional.done' | translate: { name: user.fullName, email: user.email } }}
          }
        </p>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    h2 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0.25rem 1rem;
    }
    .actions {
      display: flex;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
    .done {
      margin: 0.75rem 0 0;
      font-weight: 600;
    }
  `,
})
export class ProfessionalFormComponent {
  private readonly api = inject(BoAdminApi);
  private readonly i18n = inject(I18n);

  /** El professional donat d'alta. */
  readonly created = output<BoUserView>();
  readonly cancelled = output<void>();

  protected readonly roles = PROFESSIONAL_ROLE_OPTIONS;
  protected readonly locales = SUPPORTED_LOCALES;
  protected readonly localeNames = LOCALE_NAMES;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal<BoUserView | null>(null);

  readonly form = new FormGroup({
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, emailIgnoringSpaces, Validators.maxLength(254)],
    }),
    role: new FormControl<ProfessionalRole>('PHYSIO', { nonNullable: true }),
    collegiateNumber: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(40)],
    }),
    specialty: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(120)] }),
    locale: new FormControl<Locale>('ca', { nonNullable: true }),
  });

  protected roleText(role: ProfessionalRole): string {
    this.i18n.lang();
    return roleLabel(role);
  }

  async submit(): Promise<void> {
    this.error.set(null);
    // Un nom fet només d'espais no és vàlid (l'API el desa sense espais).
    const fullName = this.form.controls.fullName.value;
    if (fullName && fullName.trim().length < 2) {
      this.form.controls.fullName.setErrors({ minlength: true });
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const user = await this.api.createProfessional(professionalInput(this.form.getRawValue()));
      this.done.set(user);
      this.form.reset();
      this.created.emit(user);
    } catch (error) {
      const body = apiErrorOf(error);
      const details = body?.details as { field?: string } | undefined;
      if (body?.code === ApiErrorCode.CONFLICT && details?.field === 'email') {
        this.form.controls.email.setErrors({ taken: true });
        this.form.controls.email.markAsTouched();
      } else {
        this.error.set(errorMessage(error));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
