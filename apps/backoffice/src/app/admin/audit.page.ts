import { Component, computed, inject, input, type OnInit, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import {
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
} from '@angular/material/datepicker';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import type { AuditEntryView, BoPatientSummary, BoUserView } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { provideDatepickerIntl } from '../core/datepicker-intl';
import type { DateValue } from '../core/date-fields';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { auditQueryOf, dateTimeLabel, isProfessional, roleLabel } from './admin-helpers';
import { BoAdminApi } from './bo-admin.api';

const PAGE_SIZE = 50;

/**
 * Registre d'auditoria (RF-BO-7): qui ha accedit a quines dades i quan. Es filtra per
 * professional, pacient, acció (prefix) i dates, i es pagina cap enrere. Accepta `?subjectUserId=` per
 * venir des de la fitxa del pacient.
 */
@Component({
  selector: 'er-audit-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    // Les peces soltes: el mòdul porta el seu MatDatepickerIntl i no es traduiria (ADR-092).
    MatDatepicker,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    TranslatePipe,
  ],
  // Les etiquetes del calendari, traduïdes (ADR-092).
  providers: [provideDatepickerIntl()],
  template: `
    <h1>{{ 'admin.audit.title' | translate }}</h1>
    <p class="muted">{{ 'admin.audit.intro' | translate }}</p>

    <form
      class="filters"
      role="search"
      [attr.aria-label]="'admin.audit.filters' | translate"
      [formGroup]="filters"
      (ngSubmit)="search()"
      novalidate
    >
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.audit.actor' | translate }}</mat-label>
        <mat-select formControlName="actorId">
          <mat-option value="">{{ 'admin.audit.anyActor' | translate }}</mat-option>
          @for (p of professionals(); track p.id) {
            <mat-option [value]="p.id">{{ p.fullName }} ({{ roleText(p) }})</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.audit.patient' | translate }}</mat-label>
        <mat-select formControlName="subjectUserId">
          <mat-option value="">{{ 'admin.audit.anyPatient' | translate }}</mat-option>
          @for (p of patients(); track p.id) {
            <mat-option [value]="p.id">{{ p.fullName }}</mat-option>
          }
          @if (unknownSubject(); as id) {
            <mat-option [value]="id">{{ id }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.audit.action' | translate }}</mat-label>
        <input matInput formControlName="action" maxlength="100" />
        <mat-hint>{{ 'admin.audit.actionHint' | translate }}</mat-hint>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.audit.from' | translate }}</mat-label>
        <input matInput [matDatepicker]="fromPicker" formControlName="from" />
        <mat-datepicker-toggle matIconSuffix [for]="fromPicker" />
        <mat-datepicker #fromPicker />
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.audit.to' | translate }}</mat-label>
        <input matInput [matDatepicker]="toPicker" formControlName="to" />
        <mat-datepicker-toggle matIconSuffix [for]="toPicker" />
        <mat-datepicker #toPicker />
      </mat-form-field>
      <div class="buttons">
        <button mat-flat-button type="submit" [disabled]="loading()">
          {{ 'admin.audit.apply' | translate }}
        </button>
        <button mat-button type="button" (click)="clear()">
          {{ 'admin.audit.clear' | translate }}
        </button>
      </div>
    </form>

    @if (loadError(); as text) {
      <p class="er-error" role="alert">{{ text }}</p>
    }
    @if (loading() && entries().length === 0) {
      <mat-spinner diameter="32" [attr.aria-label]="'admin.audit.loading' | translate" />
    } @else {
      <p role="status" class="muted">
        @if (entries().length === 0) {
          {{ 'admin.audit.empty' | translate }}
        } @else {
          {{ countText() }}
        }
      </p>
      @if (entries().length > 0) {
        <div class="scroll">
          <table
            mat-table
            data-testid="audit-table"
            [dataSource]="entries()"
            [attr.aria-label]="'admin.audit.tableLabel' | translate"
          >
            <ng-container matColumnDef="at">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.at' | translate }}
              </th>
              <td mat-cell *matCellDef="let e" class="nowrap">{{ when(e.at) }}</td>
            </ng-container>
            <ng-container matColumnDef="actor">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.actor' | translate }}
              </th>
              <td mat-cell *matCellDef="let e">
                @if (e.actor) {
                  {{ e.actor.fullName }}
                  <span class="sub">{{ actorRole(e) }}</span>
                } @else {
                  {{ 'admin.audit.system' | translate }}
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="action">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.action' | translate }}
              </th>
              <td mat-cell *matCellDef="let e">
                <code>{{ e.action }}</code>
              </td>
            </ng-container>
            <ng-container matColumnDef="entity">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.entity' | translate }}
              </th>
              <td mat-cell *matCellDef="let e">
                {{ e.entity }}
                @if (e.entityId) {
                  <span class="sub" [title]="e.entityId">{{ short(e.entityId) }}</span>
                }
              </td>
            </ng-container>
            <ng-container matColumnDef="subject">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.subject' | translate }}
              </th>
              <td mat-cell *matCellDef="let e">{{ subjectName(e) }}</td>
            </ng-container>
            <ng-container matColumnDef="ip">
              <th mat-header-cell *matHeaderCellDef scope="col">
                {{ 'admin.audit.columns.ip' | translate }}
              </th>
              <td mat-cell *matCellDef="let e">{{ e.ip ?? '—' }}</td>
            </ng-container>
            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr mat-row *matRowDef="let row; columns: columns"></tr>
          </table>
        </div>
        @if (hasMore()) {
          <button mat-stroked-button type="button" [disabled]="loading()" (click)="more()">
            {{ 'admin.audit.more' | translate }}
          </button>
        }
      }
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 0.75rem;
    }
    .buttons {
      display: flex;
      gap: 0.5rem;
    }
    .scroll {
      overflow-x: auto;
      margin-bottom: 1rem;
    }
    .nowrap {
      white-space: nowrap;
    }
    .sub {
      display: block;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class AuditPage implements OnInit {
  private readonly api = inject(BoAdminApi);
  private readonly i18n = inject(I18n);

  /** `?subjectUserId=` (des de la fitxa del pacient). */
  readonly subjectUserId = input<string>();

  protected readonly columns = ['at', 'actor', 'action', 'entity', 'subject', 'ip'];
  protected readonly professionals = signal<BoUserView[]>([]);
  protected readonly patients = signal<BoPatientSummary[]>([]);
  private readonly users = signal<BoUserView[]>([]);
  protected readonly entries = signal<AuditEntryView[]>([]);
  protected readonly hasMore = signal(false);
  protected readonly loading = signal(false);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly countText = computed(() =>
    this.i18n.plural('admin.audit.count', this.entries().length),
  );
  /** Noms de les persones afectades (pacients i, per a les accions sobre comptes, professionals). */
  private readonly names = computed(() => {
    const names = new Map<string, string>();
    for (const u of this.users()) names.set(u.id, u.fullName);
    for (const p of this.patients()) names.set(p.id, p.fullName);
    return names;
  });
  /** Pacient de la URL que no és a la llista (p. ex., suprimit): es pot filtrar igualment. */
  protected readonly unknownSubject = signal<string | null>(null);

  readonly filters = new FormGroup({
    actorId: new FormControl('', { nonNullable: true }),
    subjectUserId: new FormControl('', { nonNullable: true }),
    action: new FormControl('', { nonNullable: true }),
    from: new FormControl<DateValue | null>('', { nonNullable: true }),
    to: new FormControl<DateValue | null>('', { nonNullable: true }),
  });

  ngOnInit(): void {
    const subject = this.subjectUserId();
    if (subject) this.filters.controls.subjectUserId.setValue(subject);
    void this.loadPeople(subject);
    void this.search();
  }

  private async loadPeople(subject: string | undefined): Promise<void> {
    const [users, patients] = await Promise.all([
      this.api.users().catch(() => [] as BoUserView[]),
      this.api.patients().catch(() => [] as BoPatientSummary[]),
    ]);
    this.users.set(users);
    this.professionals.set(users.filter((u) => isProfessional(u.role)));
    this.patients.set(patients);
    if (subject && !patients.some((p) => p.id === subject)) this.unknownSubject.set(subject);
  }

  async search(): Promise<void> {
    await this.fetch(false);
  }

  protected async more(): Promise<void> {
    await this.fetch(true);
  }

  protected clear(): void {
    this.filters.reset();
    void this.search();
  }

  private async fetch(append: boolean): Promise<void> {
    const last = append ? this.entries().at(-1)?.at : undefined;
    this.loading.set(true);
    try {
      const page = await this.api.audit({
        ...auditQueryOf(this.filters.getRawValue(), last),
        limit: PAGE_SIZE,
      });
      this.entries.update((list) => (append ? [...list, ...page] : page));
      this.hasMore.set(page.length === PAGE_SIZE);
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected when(iso: string): string {
    return dateTimeLabel(iso, this.i18n.lang());
  }

  protected roleText(user: BoUserView): string {
    this.i18n.lang();
    return roleLabel(user.role);
  }

  protected actorRole(entry: AuditEntryView): string {
    this.i18n.lang();
    return roleLabel(entry.actor?.role ?? null);
  }

  protected short(id: string): string {
    return id.slice(0, 8);
  }

  protected subjectName(entry: AuditEntryView): string {
    if (!entry.subjectUserId) return '—';
    return this.names().get(entry.subjectUserId) ?? this.short(entry.subjectUserId);
  }
}
