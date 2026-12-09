import { Component, inject, input, type OnDestroy, type OnInit, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  type ScheduleTeleconsultationInput,
  TELECONSULTATION_REASON_MAX,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoTeleApi } from './bo-tele.api';
import { TeleItemComponent } from './tele-item.component';
import { TeleScheduleFormComponent } from './tele-schedule-form.component';

/** Primer les programades i pendents (per data), després l'historial (més recent primer). */
export function patientTeleOrder(list: readonly TeleconsultationView[]): TeleconsultationView[] {
  const open = (c: TeleconsultationView) => c.status === 'REQUESTED' || c.status === 'SCHEDULED';
  const when = (c: TeleconsultationView) => c.scheduledAt ?? c.createdAt;
  return [
    ...list.filter(open).sort((a, b) => when(a).localeCompare(when(b))),
    ...list.filter((c) => !open(c)).sort((a, b) => when(b).localeCompare(when(a))),
  ];
}

/** Tele-consultes a la fitxa del pacient, amb «Proposar una tele-consulta» (RF-BO-4). */
@Component({
  selector: 'er-patient-tele',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    TeleItemComponent,
    TeleScheduleFormComponent,
    TranslatePipe,
  ],
  template: `
    <section aria-labelledby="tele-title">
      <div class="title-row">
        <h2 id="tele-title">{{ 'tele.title' | translate }}</h2>
        @if (!proposing()) {
          <button mat-flat-button type="button" (click)="proposing.set(true)">
            {{ 'tele.patient.propose' | translate }}
          </button>
        }
      </div>

      @if (proposing()) {
        <div class="propose" role="group" aria-labelledby="propose-title">
          <h3 id="propose-title">{{ 'tele.patient.propose' | translate }}</h3>
          <mat-form-field appearance="outline" class="wide">
            <mat-label>{{ 'tele.patient.reason' | translate }}</mat-label>
            <textarea matInput rows="2" [formControl]="reason" [maxlength]="reasonMax"></textarea>
            @if (reason.invalid && reason.touched) {
              <mat-error>{{ 'tele.patient.reasonRequired' | translate }}</mat-error>
            }
          </mat-form-field>
          <er-tele-schedule-form
            [submitLabel]="'tele.patient.submit' | translate"
            [busy]="busy()"
            (submitted)="propose($event)"
            (dismissed)="proposing.set(false)"
          />
        </div>
      }

      @if (loading()) {
        <mat-spinner diameter="32" [attr.aria-label]="'tele.loading' | translate" />
      } @else if (error(); as message) {
        <p class="er-error" role="alert">{{ message }}</p>
      } @else {
        <ul class="list">
          @for (c of consultations(); track c.id) {
            <li>
              <er-tele-item
                [consultation]="c"
                [showPatient]="false"
                [now]="now()"
                (changed)="replace($event)"
              />
            </li>
          } @empty {
            <li>{{ 'tele.patient.none' | translate }}</li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    .title-row {
      display: flex;
      align-items: center;
      gap: 1rem;
      max-width: 40rem;
    }
    h2 {
      font: var(--mat-sys-title-large);
      flex: 1;
    }
    h3 {
      font: var(--mat-sys-title-medium);
    }
    .propose {
      max-width: 56rem;
      margin-bottom: 1rem;
      padding: 0 1rem 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    .wide {
      width: 100%;
    }
    .list {
      display: grid;
      gap: 0.75rem;
      margin: 0 0 1.5rem;
      padding: 0;
      list-style: none;
    }
  `,
})
export class PatientTeleComponent implements OnInit, OnDestroy {
  readonly patientId = input.required<string>();

  private readonly api = inject(BoTeleApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  readonly consultations = signal<TeleconsultationView[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  readonly proposing = signal(false);
  protected readonly busy = signal(false);
  readonly now = signal(new Date());
  private readonly timer = setInterval(() => this.now.set(new Date()), 60_000);

  protected readonly reasonMax = TELECONSULTATION_REASON_MAX;
  readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.pattern(/\S/)],
  });

  async ngOnInit(): Promise<void> {
    try {
      this.consultations.set(patientTeleOrder(await this.api.forPatient(this.patientId())));
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  async propose(schedule: ScheduleTeleconsultationInput): Promise<void> {
    if (this.reason.invalid) {
      this.reason.markAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      const created = await this.api.propose({
        ...schedule,
        patientId: this.patientId(),
        reason: this.reason.value.trim(),
      });
      this.consultations.update((list) => patientTeleOrder([created, ...list]));
      this.proposing.set(false);
      this.reason.reset();
      this.snackBar.open(this.i18n.t('tele.patient.proposed'), undefined, { duration: 3000 });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('tele.ok'), { duration: 6000 });
    } finally {
      this.busy.set(false);
    }
  }

  replace(updated: TeleconsultationView): void {
    this.consultations.update((list) =>
      patientTeleOrder(list.map((c) => (c.id === updated.id ? updated : c))),
    );
    // La petició ja no és pendent: el comptador de la navegació es torna a calcular.
    void this.api.list().catch(() => undefined);
  }
}
