import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  joinWindow,
  MEETING_PROVIDER_LABELS,
  type ScheduleTeleconsultationInput,
  SLOT_PERIOD_LABELS,
  type SlotPeriod,
  TELECONSULTATION_STATUS_LABELS,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoTeleApi } from './bo-tele.api';
import { TeleScheduleFormComponent } from './tele-schedule-form.component';

type Panel = 'schedule' | 'cancel' | 'outcome' | null;

/** "16:50" en hora de Madrid, amb el format de l'idioma (`ca-ES`, `es-ES`, `en-GB`). */
function clock(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Madrid',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Es pot registrar el resultat (des que s'obre la finestra per connectar-s'hi). */
export function outcomeOpen(consultation: TeleconsultationView, now: Date): boolean {
  return (
    consultation.status === 'SCHEDULED' &&
    !!consultation.scheduledAt &&
    now >= joinWindow(consultation.scheduledAt, consultation.durationMinutes).opensAt
  );
}

/**
 * Una tele-consulta a l'agenda (RF-BO-4): motiu, franges o data, enllaç i accions segons l'estat —
 * confirmar o reprogramar, cancel·lar i registrar el resultat (completada o no presentat, amb notes).
 */
@Component({
  selector: 'er-tele-item',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    TeleScheduleFormComponent,
    TranslatePipe,
  ],
  template: `
    @let c = consultation();
    <mat-card appearance="outlined" [attr.data-tele-status]="c.status">
      <mat-card-content>
        <h3>
          @if (showPatient()) {
            <a [routerLink]="['/pacients', c.patient.id]">{{ c.patient.fullName }}</a> ·
          }
          {{ status() }}
        </h3>
        <p class="muted">
          {{ (c.origin === 'PATIENT' ? 'tele.item.byPatient' : 'tele.item.byTeam') | translate }}
          @if (c.physio) {
            · {{ c.physio.fullName }}
          }
        </p>
        <p>
          <strong>{{ 'tele.item.reason' | translate }}</strong> {{ c.reason }}
        </p>
        @if (c.status === 'REQUESTED') {
          <p>
            <strong>{{ 'tele.item.preferredSlots' | translate }}</strong>
          </p>
          <ul>
            @for (slot of c.preferredSlots; track slot.date + slot.period) {
              <li>{{ slotText(slot.date, slot.period) }}</li>
            }
          </ul>
        }
        @if (c.localDate && c.localTime) {
          <p>
            <strong>{{ when() }}</strong> · {{ durationText(c.durationMinutes) }} · {{ provider() }}
          </p>
        }
        @if (c.meetingUrl && c.status === 'SCHEDULED') {
          <p>
            <a [href]="c.meetingUrl" target="_blank" rel="noopener noreferrer">{{
              'tele.item.openCall' | translate
            }}</a>
          </p>
        }
        @if (c.cancelReason) {
          <p>
            <strong>{{ 'tele.item.cancelReason' | translate }}</strong> {{ c.cancelReason }}
          </p>
        }
        @if (c.outcomeNotes) {
          <p>
            <strong>{{ 'tele.item.notes' | translate }}</strong> {{ c.outcomeNotes }}
          </p>
        }

        @if (c.status === 'REQUESTED' || c.status === 'SCHEDULED') {
          <div class="actions">
            <button mat-flat-button type="button" (click)="toggle('schedule')">
              {{
                (c.status === 'REQUESTED' ? 'common.actions.confirm' : 'tele.item.reschedule')
                  | translate
              }}
            </button>
            @if (c.status === 'SCHEDULED') {
              <button
                mat-stroked-button
                type="button"
                (click)="toggle('outcome')"
                [disabled]="!canRecord()"
              >
                {{ 'tele.item.record' | translate }}
              </button>
            }
            <button mat-stroked-button type="button" (click)="toggle('cancel')">
              {{ 'common.actions.cancel' | translate }}
            </button>
          </div>
          @if (c.status === 'SCHEDULED' && !canRecord()) {
            <p class="muted">{{ outcomeHint() }}</p>
          }
        }

        @switch (panel()) {
          @case ('schedule') {
            <er-tele-schedule-form
              [consultation]="c"
              [busy]="busy()"
              [submitLabel]="
                (c.status === 'REQUESTED' ? 'tele.item.confirmSubmit' : 'tele.item.saveChanges')
                  | translate
              "
              (submitted)="schedule($event)"
              (dismissed)="panel.set(null)"
            />
          }
          @case ('cancel') {
            <form [formGroup]="cancelForm" (ngSubmit)="cancel()" class="panel" novalidate>
              <mat-form-field appearance="outline" class="wide">
                <mat-label>{{ 'tele.item.cancelReasonLabel' | translate }}</mat-label>
                <input matInput formControlName="reason" maxlength="500" />
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ 'tele.item.cancelSubmit' | translate }}
              </button>
            </form>
          }
          @case ('outcome') {
            <form [formGroup]="outcomeForm" (ngSubmit)="outcome()" class="panel" novalidate>
              <mat-radio-group
                formControlName="status"
                [attr.aria-label]="'tele.item.outcome' | translate"
              >
                <mat-radio-button value="COMPLETED">{{
                  'tele.item.completed' | translate
                }}</mat-radio-button>
                <mat-radio-button value="NO_SHOW">{{
                  'tele.item.noShow' | translate
                }}</mat-radio-button>
              </mat-radio-group>
              <mat-form-field appearance="outline" class="wide">
                <mat-label>{{ 'tele.item.notesLabel' | translate }}</mat-label>
                <textarea matInput rows="3" formControlName="notes" maxlength="2000"></textarea>
              </mat-form-field>
              <button mat-flat-button type="submit" [disabled]="busy()">
                {{ 'tele.item.saveOutcome' | translate }}
              </button>
            </form>
          }
        }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    mat-card {
      max-width: 56rem;
    }
    h3 {
      margin: 0 0 0.25rem;
      font: var(--mat-sys-title-medium);
    }
    p {
      margin: 0.25rem 0;
    }
    ul {
      margin: 0.25rem 0;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 0.75rem;
    }
    .panel {
      display: grid;
      gap: 0.5rem;
      margin-top: 1rem;
    }
    .wide {
      width: 100%;
    }
    mat-radio-group {
      display: flex;
      gap: 1rem;
    }
  `,
})
export class TeleItemComponent {
  readonly consultation = input.required<TeleconsultationView>();
  readonly showPatient = input(true);
  readonly now = input(new Date());
  readonly changed = output<TeleconsultationView>();

  private readonly api = inject(BoTeleApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);
  protected readonly panel = signal<Panel>(null);
  protected readonly busy = signal(false);

  readonly cancelForm = new FormGroup({
    reason: new FormControl('', { nonNullable: true }),
  });
  readonly outcomeForm = new FormGroup({
    status: new FormControl<'COMPLETED' | 'NO_SHOW'>('COMPLETED', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });

  protected readonly status = computed(
    () => TELECONSULTATION_STATUS_LABELS[this.i18n.lang()][this.consultation().status],
  );
  protected readonly provider = computed(() => {
    const provider = this.consultation().provider;
    return provider ? MEETING_PROVIDER_LABELS[this.i18n.lang()][provider] : '';
  });
  protected readonly when = computed(() => {
    const c = this.consultation();
    return c.localDate
      ? this.i18n.t('tele.item.when', { date: this.i18n.longDate(c.localDate), time: c.localTime })
      : '';
  });
  protected readonly canRecord = computed(() => outcomeOpen(this.consultation(), this.now()));
  protected readonly outcomeHint = computed(() => {
    const c = this.consultation();
    if (!c.scheduledAt) return '';
    const { opensAt } = joinWindow(c.scheduledAt, c.durationMinutes);
    return this.i18n.t('tele.item.outcomeHint', { time: clock(opensAt, this.i18n.intl()) });
  });

  protected slotText(date: string, period: SlotPeriod): string {
    return `${this.i18n.longDate(date)} · ${SLOT_PERIOD_LABELS[this.i18n.lang()][period]}`;
  }

  protected durationText(minutes: number): string {
    return this.i18n.plural('tele.minutes', minutes);
  }

  protected toggle(panel: Panel): void {
    this.panel.update((current) => (current === panel ? null : panel));
  }

  async schedule(input: ScheduleTeleconsultationInput): Promise<void> {
    const confirming = this.consultation().status === 'REQUESTED';
    await this.run(
      () => this.api.schedule(this.consultation().id, input),
      this.i18n.t(confirming ? 'tele.item.confirmed' : 'tele.item.saved'),
    );
  }

  async cancel(): Promise<void> {
    const reason = this.cancelForm.controls.reason.value.trim() || undefined;
    await this.run(
      () => this.api.cancel(this.consultation().id, reason),
      this.i18n.t('tele.item.cancelled'),
    );
  }

  async outcome(): Promise<void> {
    const { status, notes } = this.outcomeForm.getRawValue();
    await this.run(
      () => this.api.outcome(this.consultation().id, { status, notes: notes.trim() || undefined }),
      this.i18n.t('tele.item.outcomeSaved'),
    );
  }

  private async run(action: () => Promise<TeleconsultationView>, done: string): Promise<void> {
    this.busy.set(true);
    try {
      const updated = await action();
      this.panel.set(null);
      this.changed.emit(updated);
      this.snackBar.open(done, undefined, { duration: 3000 });
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('tele.ok'), { duration: 6000 });
    } finally {
      this.busy.set(false);
    }
  }
}
