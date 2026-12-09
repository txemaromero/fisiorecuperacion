import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import type {
  StudyAssessmentState,
  StudyGroup,
  StudyParticipantView,
  StudyStatus,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialogComponent, type ConfirmDialogData } from '../admin/confirm-dialog.component';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { shortDate, todayLocal } from '../plans/plan-labels';
import { BoStudyApi, type ExportFormat } from './bo-study.api';
import { enrollmentCounts, saveBlob } from './study-helpers';

/**
 * Mode estudi (RF-BO-8, ADR-065): configuració (activat, llavor i dies fins a la valoració final),
 * inscripció amb assignació aleatòria reproduïble, seguiment dels participants i exportació
 * seudonimitzada en CSV o JSON.
 */
@Component({
  selector: 'er-study-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatTableModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'study.title' | translate }}</h1>
    <p class="muted">{{ 'study.intro' | translate }}</p>

    @if (!status()) {
      @if (loadError(); as text) {
        <p class="er-error" role="alert">{{ text }}</p>
      } @else {
        <mat-spinner diameter="32" [attr.aria-label]="'study.loading' | translate" />
      }
    } @else {
      @let s = status()!;
      <mat-card appearance="outlined">
        <mat-card-content>
          <h2>{{ 'study.settings.title' | translate }}</h2>
          <p>{{ 'study.settings.randomization' | translate }}</p>
          <form [formGroup]="form" (ngSubmit)="saveSettings()" novalidate>
            <mat-checkbox formControlName="enabled">
              {{ 'study.settings.enabled' | translate }}
            </mat-checkbox>
            <div class="fields">
              <mat-form-field appearance="outline">
                <mat-label>{{ 'study.settings.seed' | translate }}</mat-label>
                <input matInput formControlName="seed" maxlength="100" />
                <mat-hint>{{
                  (s.participants.length > 0
                    ? 'study.settings.seedLocked'
                    : 'study.settings.seedHint'
                  ) | translate
                }}</mat-hint>
                @if (form.controls.seed.invalid) {
                  <mat-error>{{ 'study.settings.seedError' | translate }}</mat-error>
                }
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>{{ 'study.settings.followUpDays' | translate }}</mat-label>
                <input matInput type="number" min="7" max="730" formControlName="followUpDays" />
                <mat-hint>{{ 'study.settings.followUpHint' | translate }}</mat-hint>
                @if (form.controls.followUpDays.invalid) {
                  <mat-error>{{ 'study.settings.followUpError' | translate }}</mat-error>
                }
              </mat-form-field>
            </div>
            <button mat-flat-button type="submit" [disabled]="busy() === 'settings'">
              {{ 'study.settings.save' | translate }}
            </button>
          </form>
        </mat-card-content>
      </mat-card>

      <section aria-labelledby="study-groups">
        <h2 id="study-groups">{{ 'study.groups.title' | translate }}</h2>
        <dl class="groups">
          <div>
            <dt>{{ 'study.group.INTERVENTION' | translate }}</dt>
            <dd>{{ s.groups.INTERVENTION }}</dd>
          </div>
          <div>
            <dt>{{ 'study.group.CONTROL' | translate }}</dt>
            <dd>{{ s.groups.CONTROL }}</dd>
          </div>
          <div>
            <dt>{{ 'study.groups.total' | translate }}</dt>
            <dd>{{ s.participants.length }}</dd>
          </div>
        </dl>
      </section>

      <mat-card appearance="outlined">
        <mat-card-content>
          <h2>{{ 'study.enroll.title' | translate }}</h2>
          @if (!s.settings.enabled) {
            <p class="muted">{{ 'study.enroll.disabled' | translate }}</p>
          }
          @if (s.candidates.length === 0) {
            <p class="muted">{{ 'study.enroll.noCandidates' | translate }}</p>
          } @else {
            <fieldset>
              <legend>{{ 'study.enroll.candidates' | translate }}</legend>
              <button mat-button type="button" (click)="toggleAll()">
                {{
                  (allSelected() ? 'study.enroll.selectNone' : 'study.enroll.selectAll') | translate
                }}
              </button>
              <ul class="candidates">
                @for (c of s.candidates; track c.id) {
                  <li>
                    <mat-checkbox [checked]="selected().has(c.id)" (change)="toggle(c.id)">
                      {{ c.fullName }}
                    </mat-checkbox>
                  </li>
                }
              </ul>
            </fieldset>
            <button
              mat-flat-button
              type="button"
              [disabled]="!s.settings.enabled || selected().size === 0 || busy() === 'enroll'"
              (click)="enroll()"
            >
              {{ 'study.enroll.submit' | translate: { count: selected().size } }}
            </button>
          }
        </mat-card-content>
      </mat-card>

      <section aria-labelledby="study-participants">
        <h2 id="study-participants">{{ 'study.participants.title' | translate }}</h2>
        @if (s.participants.length === 0) {
          <p class="muted">{{ 'study.participants.empty' | translate }}</p>
        } @else {
          <div class="scroll">
            <table
              mat-table
              data-testid="study-participants"
              [dataSource]="s.participants"
              [attr.aria-label]="'study.participants.title' | translate"
            >
              <ng-container matColumnDef="patient">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.patient' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">
                  <a [routerLink]="['/pacients', p.patient.id]">{{ p.patient.fullName }}</a>
                </td>
              </ng-container>
              <ng-container matColumnDef="group">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.group' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ groupText(p.group) }}</td>
              </ng-container>
              <ng-container matColumnDef="enrolledAt">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.enrolledAt' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ date(p.enrolledAt) }}</td>
              </ng-container>
              <ng-container matColumnDef="sessions">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.sessions' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ p.usage.sessionsCompleted }}</td>
              </ng-container>
              <ng-container matColumnDef="activeDays">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.activeDays' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ p.usage.activeDays }}</td>
              </ng-container>
              <ng-container matColumnDef="messages">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.messages' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ p.usage.messages }}</td>
              </ng-container>
              <ng-container matColumnDef="initial">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.initial' | translate }}
                </th>
                <td mat-cell *matCellDef="let p" [attr.data-state]="p.initialAssessment">
                  {{ stateText(p.initialAssessment) }}
                </td>
              </ng-container>
              <ng-container matColumnDef="final">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.final' | translate }}
                </th>
                <td mat-cell *matCellDef="let p" [attr.data-state]="p.finalAssessment">
                  {{ stateText(p.finalAssessment) }}
                </td>
              </ng-container>
              <ng-container matColumnDef="finalDueOn">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.finalDueOn' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">{{ date(p.finalDueOn) }}</td>
              </ng-container>
              <ng-container matColumnDef="actions">
                <th mat-header-cell *matHeaderCellDef scope="col">
                  {{ 'study.participants.actions' | translate }}
                </th>
                <td mat-cell *matCellDef="let p">
                  <button
                    mat-button
                    type="button"
                    [disabled]="busy() === p.patient.id"
                    (click)="withdraw(p)"
                  >
                    {{ 'study.participants.withdraw' | translate }}
                  </button>
                </td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
            </table>
          </div>
        }
      </section>
    }

    <mat-card appearance="outlined">
      <mat-card-content>
        <h2>{{ 'study.export.title' | translate }}</h2>
        <p>{{ 'study.export.contains' | translate }}</p>
        <p>{{ 'study.export.excludes' | translate }}</p>
        <p class="muted">{{ 'study.export.audit' | translate }}</p>
        <div class="buttons">
          <button
            mat-flat-button
            type="button"
            data-testid="export-csv"
            [disabled]="downloading() !== null"
            (click)="download('csv')"
          >
            {{ 'study.export.csv' | translate }}
          </button>
          <button
            mat-stroked-button
            type="button"
            data-testid="export-json"
            [disabled]="downloading() !== null"
            (click)="download('json')"
          >
            {{ 'study.export.json' | translate }}
          </button>
        </div>
        <p class="muted" role="status">
          @if (downloading()) {
            {{ 'study.export.preparing' | translate }}
          } @else if (downloaded(); as name) {
            {{ 'study.export.done' | translate: { name: name } }}
          }
        </p>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.5rem;
      font: var(--mat-sys-title-large);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    mat-card,
    section {
      max-width: 72rem;
      margin-bottom: 1.25rem;
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      gap: 0.25rem 1rem;
      margin: 0.75rem 0;
    }
    .groups {
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      margin: 0;
    }
    .groups div {
      min-width: 9rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    .groups dt {
      font: var(--mat-sys-label-large);
    }
    .groups dd {
      margin: 0;
      font: var(--mat-sys-headline-medium);
    }
    fieldset {
      margin: 0 0 0.75rem;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    .candidates {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
      max-height: 18rem;
      overflow: auto;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .scroll {
      overflow-x: auto;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
  `,
})
export class StudyPage {
  private readonly api = inject(BoStudyApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly columns = [
    'patient',
    'group',
    'enrolledAt',
    'sessions',
    'activeDays',
    'messages',
    'initial',
    'final',
    'finalDueOn',
    'actions',
  ];
  protected readonly status = signal<StudyStatus | null>(null);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly busy = signal<string | null>(null);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly allSelected = computed(() => {
    const candidates = this.status()?.candidates ?? [];
    return candidates.length > 0 && candidates.every((c) => this.selected().has(c.id));
  });
  protected readonly downloading = signal<ExportFormat | null>(null);
  protected readonly downloaded = signal<string | null>(null);

  readonly form = new FormGroup({
    enabled: new FormControl(false, { nonNullable: true }),
    seed: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(4), Validators.maxLength(100)],
    }),
    followUpDays: new FormControl(90, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(7), Validators.max(730)],
    }),
  });

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const status = await this.api.status();
      this.form.setValue({ ...status.settings });
      // Amb participants, canviar la llavor faria que l'assignació deixés de ser reproduïble.
      if (status.participants.length > 0) this.form.controls.seed.disable();
      else this.form.controls.seed.enable();
      const candidates = new Set(status.candidates.map((c) => c.id));
      this.selected.update((set) => new Set([...set].filter((id) => candidates.has(id))));
      this.status.set(status);
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    }
  }

  protected groupText(group: StudyGroup): string {
    return this.i18n.t(`study.group.${group}`);
  }

  protected stateText(state: StudyAssessmentState): string {
    return this.i18n.t(`study.state.${state}`);
  }

  protected date(value: string): string {
    const local = value.length > 10 ? todayLocal(new Date(value)) : value;
    return shortDate(local, this.i18n.lang());
  }

  async saveSettings(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.busy.set('settings');
    try {
      await this.api.saveSettings({
        enabled: value.enabled,
        seed: value.seed.trim(),
        followUpDays: Number(value.followUpDays),
      });
      this.snackBar.open(this.i18n.t('study.settings.saved'), undefined, { duration: 4000 });
      await this.load();
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(null);
    }
  }

  protected toggle(id: string): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected toggleAll(): void {
    const candidates = this.status()?.candidates ?? [];
    this.selected.set(this.allSelected() ? new Set() : new Set(candidates.map((c) => c.id)));
  }

  async enroll(): Promise<void> {
    const ids = [...this.selected()];
    if (ids.length === 0) return;
    this.busy.set('enroll');
    try {
      const counts = enrollmentCounts(await this.api.enroll(ids));
      this.snackBar.open(
        this.i18n.plural('study.enroll.done', counts.INTERVENTION + counts.CONTROL, {
          intervention: counts.INTERVENTION,
          control: counts.CONTROL,
        }),
        undefined,
        { duration: 6000 },
      );
      this.selected.set(new Set());
      await this.load();
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(null);
    }
  }

  protected async withdraw(participant: StudyParticipantView): Promise<void> {
    const name = participant.patient.fullName;
    const confirmed = await firstValueFrom(
      this.dialog
        .open<ConfirmDialogComponent, ConfirmDialogData, string | true>(ConfirmDialogComponent, {
          data: {
            title: this.i18n.t('study.withdraw.title', { name }),
            message: this.i18n.t('study.withdraw.message'),
            confirm: this.i18n.t('study.withdraw.confirm'),
          },
          width: '32rem',
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    this.busy.set(participant.patient.id);
    try {
      await this.api.withdraw(participant.patient.id);
      this.snackBar.open(this.i18n.t('study.withdraw.done', { name }), undefined, {
        duration: 4000,
      });
      await this.load();
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(null);
    }
  }

  async download(format: ExportFormat): Promise<void> {
    this.downloading.set(format);
    this.downloaded.set(null);
    try {
      const { blob, filename } = await this.api.export(format);
      saveBlob(blob, filename);
      this.downloaded.set(filename);
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.downloading.set(null);
    }
  }
}
