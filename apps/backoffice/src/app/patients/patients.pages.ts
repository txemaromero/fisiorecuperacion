import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { Router, RouterLink } from '@angular/router';
import type { BoPatientDetail, BoPatientSummary } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { PatientAssessmentsComponent } from '../assessments/patient-assessments.component';
import { BoChatStore } from '../chat/bo-chat.store';
import { I18n } from '../i18n/i18n.service';
import { PatientPlansComponent } from '../plans/patient-plans.component';
import { PatientTeleComponent } from '../tele/patient-tele.component';
import { PatientHistoryComponent } from './patient-history.component';
import { PatientPhysioComponent } from './patient-physio.component';

/** Filtre de la llista de pacients (només per a l'administració). */
export type PatientsFilter = 'ALL' | 'UNASSIGNED';

/** Pacients que passen el filtre: tots o només els que no tenen fisioterapeuta assignat. */
export function filterPatients(
  patients: readonly BoPatientSummary[],
  filter: PatientsFilter,
): BoPatientSummary[] {
  return filter === 'UNASSIGNED' ? patients.filter((p) => !p.physio) : [...patients];
}

/**
 * Pacients assignats (fisioterapeuta) o tots (administració, amb el filtre dels que no tenen
 * fisioterapeuta). L'API aplica l'autorització (ADR-021); el filtre es fa al navegador.
 */
@Component({
  selector: 'er-patients',
  imports: [
    RouterLink,
    MatButtonToggleModule,
    MatTableModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'patients.title' | translate }}</h1>
    @if (patients.isLoading()) {
      <mat-spinner diameter="32" [attr.aria-label]="'patients.loading' | translate" />
    } @else if (patients.error()) {
      <p class="er-error" role="alert">{{ errorText() }}</p>
    } @else if ((patients.value() ?? []).length === 0) {
      <p>{{ (isAdmin() ? 'patients.emptyAll' : 'patients.empty') | translate }}</p>
    } @else {
      @if (isAdmin()) {
        <div class="filter">
          <mat-button-toggle-group
            data-testid="patients-filter"
            [attr.aria-label]="'patients.filter.label' | translate"
            [value]="filter()"
            (change)="filter.set($event.value)"
          >
            <mat-button-toggle value="ALL">{{
              'patients.filter.all' | translate
            }}</mat-button-toggle>
            <mat-button-toggle value="UNASSIGNED">{{
              'patients.filter.unassigned' | translate
            }}</mat-button-toggle>
          </mat-button-toggle-group>
          <p class="muted" role="status" data-testid="patients-count">{{ countText() }}</p>
        </div>
      }
      @if (shown().length === 0) {
        <p>{{ 'patients.filter.emptyUnassigned' | translate }}</p>
      } @else {
        <table
          mat-table
          [dataSource]="shown()"
          [attr.aria-label]="'patients.table.label' | translate"
        >
          <ng-container matColumnDef="fullName">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'patients.table.name' | translate }}
            </th>
            <td mat-cell *matCellDef="let p">
              <a [routerLink]="['/pacients', p.id]">{{ p.fullName }}</a>
            </td>
          </ng-container>
          <ng-container matColumnDef="age">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'patients.table.age' | translate }}
            </th>
            <td mat-cell *matCellDef="let p">{{ p.age }}</td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'patients.table.status' | translate }}
            </th>
            <td mat-cell *matCellDef="let p">{{ statusLabel(p) }}</td>
          </ng-container>
          <ng-container matColumnDef="physio">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'patients.table.physio' | translate }}
            </th>
            <td mat-cell *matCellDef="let p">
              @if (p.physio) {
                {{ p.physio.fullName }}
              } @else {
                <span class="unassigned">{{ 'patients.table.unassigned' | translate }}</span>
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns"></tr>
        </table>
      }
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    table {
      max-width: 60rem;
    }
    .filter {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem 1rem;
      margin-bottom: 1rem;
    }
    .filter p {
      margin: 0;
    }
    .muted,
    .unassigned {
      color: var(--mat-sys-on-surface-variant);
    }
    .unassigned {
      font-style: italic;
    }
  `,
})
export class PatientsPage {
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(I18n);
  protected readonly columns = ['fullName', 'age', 'status', 'physio'];
  protected statusLabel(patient: BoPatientSummary): string {
    return this.i18n.t(`patients.status.${patient.status}`);
  }
  protected readonly patients = httpResource<BoPatientSummary[]>(() => `${this.api}/bo/patients`);
  protected readonly errorText = computed(() => errorMessage(this.patients.error()));

  /** L'administració veu tots els pacients i els pot filtrar; el fisioterapeuta, només els seus. */
  protected readonly isAdmin = computed(() => this.auth.hasRole('ADMIN'));
  readonly filter = signal<PatientsFilter>('ALL');
  protected readonly shown = computed(() =>
    filterPatients(this.patients.value() ?? [], this.isAdmin() ? this.filter() : 'ALL'),
  );
  protected readonly countText = computed(() =>
    this.i18n.plural('patients.filter.count', this.shown().length),
  );
}

/**
 * Fitxa del pacient (RF-BO-1): perfil, historial de lesions, plans (amb l'adherència), valoracions
 * clíniques amb la comparativa i tele-consultes. Cada lectura queda auditada a l'API.
 */
@Component({
  selector: 'er-patient-detail',
  imports: [
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    PatientAssessmentsComponent,
    PatientHistoryComponent,
    PatientPhysioComponent,
    PatientPlansComponent,
    PatientTeleComponent,
    TranslatePipe,
  ],
  template: `
    <a mat-button routerLink="/pacients">{{ 'patients.detail.back' | translate }}</a>
    @if (patient.isLoading()) {
      <mat-spinner diameter="32" [attr.aria-label]="'patients.detail.loading' | translate" />
    } @else if (patient.error()) {
      <p class="er-error" role="alert">{{ errorText() }}</p>
    } @else if (patient.value(); as p) {
      <div class="identity">
        @if (p.photoUrl) {
          <img
            class="photo"
            [src]="p.photoUrl"
            [alt]="'patients.detail.photoAlt' | translate: { name: p.fullName }"
          />
        }
        <h1>{{ p.fullName }}</h1>
      </div>
      <mat-card appearance="outlined">
        <mat-card-content>
          <dl>
            <dt>{{ 'patients.detail.email' | translate }}</dt>
            <dd>{{ p.email }}</dd>
            <dt>{{ 'patients.detail.birthDate' | translate }}</dt>
            <dd>{{ birthDateLabel(p) }}</dd>
            <dt>{{ 'patients.detail.accountStatus' | translate }}</dt>
            <dd>{{ statusLabel(p) }}</dd>
            <dt>{{ 'patients.detail.heightWeight' | translate }}</dt>
            <dd>{{ p.heightCm ?? '—' }} cm · {{ p.weightKg ?? '—' }} kg</dd>
            <dt>{{ 'patients.detail.usualSport' | translate }}</dt>
            <dd>{{ p.usualSport ?? '—' }}</dd>
            @if (p.guardian) {
              <dt>{{ 'patients.detail.guardian' | translate }}</dt>
              <dd>{{ p.guardian.fullName }} ({{ p.guardian.email }})</dd>
            }
          </dl>
        </mat-card-content>
      </mat-card>
      <mat-card appearance="outlined">
        <mat-card-content>
          <er-patient-physio
            [patientId]="p.id"
            [patientName]="p.fullName"
            [physio]="p.physio"
            (assigned)="onAssigned($event)"
          />
        </mat-card-content>
      </mat-card>
      <p>
        <button mat-flat-button type="button" (click)="openChat(p.id)">
          {{ 'patients.detail.openChat' | translate }}
        </button>
      </p>
      <er-patient-history [patientId]="p.id" />
      <er-patient-plans [patientId]="p.id" />
      <er-patient-assessments [patientId]="p.id" />
      <er-patient-tele [patientId]="p.id" />
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    .identity {
      display: flex;
      align-items: center;
      gap: 1rem;
    }
    .photo {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      object-fit: cover;
    }
    mat-card {
      max-width: 40rem;
      margin-bottom: 1rem;
    }
    dl {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: 0.5rem 1.5rem;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
    }
  `,
})
export class PatientDetailPage {
  readonly id = input.required<string>();

  private readonly chat = inject(BoChatStore);
  private readonly router = inject(Router);

  /** Conversa del pacient (es crea si encara no n'hi ha cap). */
  async openChat(patientId: string): Promise<void> {
    const conversation = await this.chat.patientConversation(patientId);
    await this.router.navigate(['/xat', conversation.id]);
  }

  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);
  protected readonly patient = httpResource<BoPatientDetail>(
    () => `${this.api}/bo/patients/${encodeURIComponent(this.id())}`,
  );
  protected readonly errorText = computed(() => errorMessage(this.patient.error()));

  protected statusLabel(patient: BoPatientDetail): string {
    return this.i18n.t(`patients.status.${patient.status}`);
  }

  /** La fitxa segueix el fisioterapeuta que s'acaba d'assignar. */
  protected onAssigned(summary: BoPatientSummary): void {
    this.patient.update((p) => (p ? { ...p, physio: summary.physio } : p));
  }

  /** «2010-05-03 (16 anys)». */
  protected birthDateLabel(patient: BoPatientDetail): string {
    return this.i18n.plural('patients.detail.birthDateValue', patient.age, {
      date: patient.birthDate,
    });
  }
}
