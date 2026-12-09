import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  resource,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import type { BoPatientSummary, PhysioRef } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { BoAdminApi } from '../admin/bo-admin.api';
import { ConfirmDialogComponent, type ConfirmDialogData } from '../admin/confirm-dialog.component';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';

/**
 * Fisioterapeuta responsable a la fitxa del pacient (RF-BO-7). Tothom en veu el nom; només
 * l'administració el pot assignar o canviar (`PUT /bo/patients/:id/physio`), amb confirmació. El
 * fisioterapeuta anterior deixa de tenir accés a la fitxa (ADR-021).
 */
@Component({
  selector: 'er-patient-physio',
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    TranslatePipe,
  ],
  template: `
    <section aria-labelledby="patient-physio-title">
      <h2 id="patient-physio-title">{{ 'patients.physio.title' | translate }}</h2>
      <p class="current" data-testid="patient-physio">
        {{ shown()?.fullName ?? ('patients.physio.none' | translate) }}
      </p>

      @if (isAdmin()) {
        <p class="muted">{{ 'patients.physio.hint' | translate }}</p>
        @if (physios.isLoading()) {
          <mat-spinner diameter="24" [attr.aria-label]="'patients.physio.loading' | translate" />
        } @else if (physios.error()) {
          <p class="er-error" role="alert">{{ loadError() }}</p>
        } @else if (options().length === 0) {
          <p>{{ 'patients.physio.noPhysios' | translate }}</p>
        } @else {
          <div class="row">
            <mat-form-field appearance="outline">
              <mat-label>{{ 'patients.physio.select' | translate }}</mat-label>
              <mat-select
                data-testid="assign-physio"
                [value]="selected()"
                (selectionChange)="selected.set($event.value)"
              >
                @for (physio of options(); track physio.id) {
                  <mat-option [value]="physio.id">{{ physio.fullName }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <button
              mat-flat-button
              type="button"
              data-testid="assign-physio-save"
              [disabled]="!canAssign()"
              (click)="assign()"
            >
              {{ 'patients.physio.assign' | translate }}
            </button>
          </div>
        }
        @if (error(); as message) {
          <p class="er-error" role="alert">{{ message }}</p>
        }
      }
      <p class="status" role="status">{{ done() }}</p>
    </section>
  `,
  styles: `
    h2 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-medium);
    }
    p {
      margin: 0 0 0.5rem;
    }
    .current {
      font: var(--mat-sys-body-large);
    }
    .muted {
      max-width: 40rem;
      color: var(--mat-sys-on-surface-variant);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 1rem;
    }
    mat-form-field {
      min-width: 18rem;
    }
    .status:empty {
      margin: 0;
    }
  `,
})
export class PatientPhysioComponent {
  readonly patientId = input.required<string>();
  readonly patientName = input.required<string>();
  /** Fisioterapeuta assignat ara (null si no en té). */
  readonly physio = input<PhysioRef | null>(null);
  /** S'ha assignat un fisioterapeuta (la resposta de l'API). */
  readonly assigned = output<BoPatientSummary>();

  private readonly admin = inject(BoAdminApi);
  private readonly dialog = inject(MatDialog);
  private readonly i18n = inject(I18n);

  private readonly auth = inject(AuthStore);
  protected readonly isAdmin = computed(() => this.auth.hasRole('ADMIN'));

  /** El que es mostra: el de la fitxa o, després d'assignar-lo, el que ha retornat l'API. */
  protected readonly shown = linkedSignal<PhysioRef | null>(() => this.physio());
  protected readonly selected = linkedSignal<string | null>(() => this.shown()?.id ?? null);

  /** Fisioterapeutes actius (només es demanen per a l'administració). */
  protected readonly physios = resource({
    params: () => (this.isAdmin() ? {} : undefined),
    loader: () => this.admin.users({ role: 'PHYSIO', status: 'ACTIVE' }),
  });
  protected readonly options = computed(() => {
    const list = this.physios.hasValue() ? this.physios.value() : [];
    return [...list].sort((a, b) => a.fullName.localeCompare(b.fullName, this.i18n.intl()));
  });
  protected readonly loadError = computed(() => errorMessage(this.physios.error()));

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Missatge de confirmació (regió `status`: els lectors de pantalla el llegeixen sense moure el focus). */
  protected readonly done = signal('');

  protected readonly canAssign = computed(() => {
    const id = this.selected();
    return !this.busy() && !!id && id !== this.shown()?.id;
  });

  /** Demana confirmació i assigna el fisioterapeuta triat. */
  async assign(): Promise<void> {
    const physio = this.options().find((p) => p.id === this.selected());
    if (!physio || !this.canAssign()) return;
    const previous = this.shown();
    const params = {
      physio: physio.fullName,
      patient: this.patientName(),
      previous: previous?.fullName ?? '',
    };
    const data: ConfirmDialogData = {
      title: this.i18n.t('patients.physio.confirm.title'),
      message: this.i18n.t(
        previous ? 'patients.physio.confirm.messageChange' : 'patients.physio.confirm.message',
        params,
      ),
      confirm: this.i18n.t('patients.physio.confirm.confirm'),
    };
    const confirmed = await firstValueFrom(
      this.dialog
        .open<ConfirmDialogComponent, ConfirmDialogData, string | true>(ConfirmDialogComponent, {
          data,
          width: '32rem',
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    this.busy.set(true);
    this.error.set(null);
    this.done.set('');
    try {
      const summary = await this.admin.assignPhysio(this.patientId(), physio.id);
      this.shown.set(summary.physio);
      this.done.set(
        this.i18n.t('patients.physio.done', {
          physio: summary.physio?.fullName ?? physio.fullName,
          patient: this.patientName(),
        }),
      );
      this.assigned.emit(summary);
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
