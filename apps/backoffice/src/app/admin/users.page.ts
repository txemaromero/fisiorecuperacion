import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import {
  type BoUserView,
  PROFESSIONAL_ROLE_OPTIONS,
  type ProfessionalRole,
  ROLES,
  type Role,
  UserStatus,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { dateTimeLabel, isProfessional, roleLabel, userStatusLabel } from './admin-helpers';
import { BoAdminApi, type UsersFilter } from './bo-admin.api';
import { ConfirmDialogComponent, type ConfirmDialogData } from './confirm-dialog.component';
import { ProfessionalFormComponent } from './professional-form.component';

type UserAction = 'role' | 'block' | 'unblock' | 'resetTotp';

/**
 * Usuaris (RF-BO-7, ADR-062): llista amb filtres, alta de professionals i accions sobre l'accés (rol,
 * bloqueig i restabliment del TOTP), sempre amb confirmació. No es pot actuar sobre el propi compte.
 */
@Component({
  selector: 'er-users-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatTableModule,
    ProfessionalFormComponent,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'admin.users.title' | translate }}</h1>
    <p class="muted">{{ 'admin.users.intro' | translate }}</p>

    @if (showForm()) {
      <er-professional-form (created)="onCreated()" (cancelled)="showForm.set(false)" />
    } @else {
      <button mat-flat-button type="button" (click)="showForm.set(true)">
        {{ 'admin.users.add' | translate }}
      </button>
    }

    <h2>{{ 'admin.users.listTitle' | translate }}</h2>
    <form
      class="filters"
      role="search"
      [attr.aria-label]="'admin.users.filters' | translate"
      [formGroup]="filters"
      (ngSubmit)="applyFilters()"
    >
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.users.roleFilter' | translate }}</mat-label>
        <mat-select formControlName="role" (selectionChange)="applyFilters()">
          <mat-option [value]="null">{{ 'admin.users.allRoles' | translate }}</mat-option>
          @for (role of allRoles; track role) {
            <mat-option [value]="role">{{ roleText(role) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline">
        <mat-label>{{ 'admin.users.statusFilter' | translate }}</mat-label>
        <mat-select formControlName="status" (selectionChange)="applyFilters()">
          <mat-option [value]="null">{{ 'admin.users.allStatuses' | translate }}</mat-option>
          @for (status of allStatuses; track status) {
            <mat-option [value]="status">{{ statusText(status) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field appearance="outline" class="grow">
        <mat-label>{{ 'admin.users.search' | translate }}</mat-label>
        <input matInput type="search" formControlName="q" maxlength="100" />
      </mat-form-field>
      <button mat-stroked-button type="submit">{{ 'common.actions.search' | translate }}</button>
    </form>

    @if (loading() && users().length === 0) {
      <mat-spinner diameter="32" [attr.aria-label]="'admin.users.loading' | translate" />
    } @else if (loadError(); as text) {
      <p class="er-error" role="alert">{{ text }}</p>
    } @else if (users().length === 0) {
      <p role="status">{{ 'admin.users.empty' | translate }}</p>
    } @else {
      <div class="scroll">
        <table
          mat-table
          data-testid="users-table"
          [dataSource]="users()"
          [attr.aria-label]="'admin.users.tableLabel' | translate"
        >
          <ng-container matColumnDef="fullName">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.name' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">
              {{ u.fullName }}
              @if (isSelf(u)) {
                <span class="tag">{{ 'admin.users.you' | translate }}</span>
              }
              @if (u.professional?.collegiateNumber; as collegiate) {
                <span class="sub">{{
                  'admin.users.collegiate' | translate: { number: collegiate }
                }}</span>
              }
            </td>
          </ng-container>
          <ng-container matColumnDef="email">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.email' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">{{ u.email }}</td>
          </ng-container>
          <ng-container matColumnDef="role">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.role' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">{{ roleText(u.role) }}</td>
          </ng-container>
          <ng-container matColumnDef="status">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.status' | translate }}
            </th>
            <td mat-cell *matCellDef="let u" [attr.data-status]="u.status">
              {{ statusText(u.status) }}
            </td>
          </ng-container>
          <ng-container matColumnDef="totp">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.totp' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">{{ totpText(u) }}</td>
          </ng-container>
          <ng-container matColumnDef="lastLogin">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.lastLogin' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">{{ lastLogin(u) }}</td>
          </ng-container>
          <ng-container matColumnDef="actions">
            <th mat-header-cell *matHeaderCellDef scope="col">
              {{ 'admin.users.columns.actions' | translate }}
            </th>
            <td mat-cell *matCellDef="let u">
              @if (isSelf(u)) {
                <span class="muted">{{ 'admin.users.selfNote' | translate }}</span>
              } @else if (u.status !== 'DELETED') {
                <div class="row-actions">
                  @if (professional(u)) {
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="busy() === u.id"
                      (click)="act(u, 'role')"
                    >
                      {{ 'admin.users.actions.role' | translate }}
                    </button>
                  }
                  @if (u.status === 'BLOCKED') {
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="busy() === u.id"
                      (click)="act(u, 'unblock')"
                    >
                      {{ 'admin.users.actions.unblock' | translate }}
                    </button>
                  } @else {
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="busy() === u.id"
                      (click)="act(u, 'block')"
                    >
                      {{ 'admin.users.actions.block' | translate }}
                    </button>
                  }
                  @if (professional(u) && u.totpEnabled) {
                    <button
                      mat-stroked-button
                      type="button"
                      [disabled]="busy() === u.id"
                      (click)="act(u, 'resetTotp')"
                    >
                      {{ 'admin.users.actions.resetTotp' | translate }}
                    </button>
                  }
                </div>
              }
            </td>
          </ng-container>
          <tr mat-header-row *matHeaderRowDef="columns"></tr>
          <tr mat-row *matRowDef="let row; columns: columns" [attr.data-user]="row.email"></tr>
        </table>
      </div>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 1.5rem 0 0.5rem;
      font: var(--mat-sys-title-large);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    er-professional-form {
      display: block;
      max-width: 56rem;
    }
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 0.75rem;
    }
    .grow {
      flex: 1;
      min-width: 14rem;
      max-width: 24rem;
    }
    .scroll {
      overflow-x: auto;
    }
    .tag {
      margin-left: 0.4rem;
      padding: 0 0.5rem;
      border-radius: 999px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font: var(--mat-sys-label-medium);
    }
    .sub {
      display: block;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .row-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      padding: 0.4rem 0;
    }
  `,
})
export class UsersPage {
  private readonly api = inject(BoAdminApi);
  private readonly auth = inject(AuthStore);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly columns = [
    'fullName',
    'email',
    'role',
    'status',
    'totp',
    'lastLogin',
    'actions',
  ];
  protected readonly allRoles = ROLES;
  protected readonly allStatuses = Object.values(UserStatus);
  protected readonly showForm = signal(false);
  protected readonly users = signal<BoUserView[]>([]);
  protected readonly loading = signal(false);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly busy = signal<string | null>(null);

  readonly filters = new FormGroup({
    role: new FormControl<Role | null>(null),
    status: new FormControl<UserStatus | null>(null),
    q: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    void this.load();
  }

  protected applyFilters(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    const { role, status, q } = this.filters.getRawValue();
    const filter: UsersFilter = { role, status, q: q.trim() };
    this.loading.set(true);
    try {
      this.users.set(await this.api.users(filter));
      this.error.set(null);
    } catch (error) {
      this.error.set(error);
    } finally {
      this.loading.set(false);
    }
  }

  protected onCreated(): void {
    void this.load();
  }

  protected isSelf(user: BoUserView): boolean {
    return user.id === this.auth.user()?.id;
  }

  protected professional(user: BoUserView): boolean {
    return isProfessional(user.role);
  }

  protected roleText(role: Role): string {
    this.i18n.lang();
    return roleLabel(role);
  }

  protected statusText(status: UserStatus): string {
    this.i18n.lang();
    return userStatusLabel(status);
  }

  protected totpText(user: BoUserView): string {
    if (!isProfessional(user.role)) return this.i18n.t('admin.users.totpNotApplicable');
    return this.i18n.t(user.totpEnabled ? 'admin.users.totpOn' : 'admin.users.totpOff');
  }

  protected lastLogin(user: BoUserView): string {
    return user.lastLoginAt
      ? dateTimeLabel(user.lastLoginAt, this.i18n.lang())
      : this.i18n.t('admin.users.never');
  }

  /** Demana confirmació i, si es confirma, fa l'acció i actualitza la fila. */
  protected async act(user: BoUserView, action: UserAction): Promise<void> {
    const name = user.fullName;
    const data: ConfirmDialogData = {
      title: this.i18n.t(`admin.users.confirm.${action}.title`, { name }),
      message: this.i18n.t(`admin.users.confirm.${action}.message`, { name }),
      confirm: this.i18n.t(`admin.users.confirm.${action}.confirm`),
      ...(action === 'role' && {
        choice: {
          label: this.i18n.t('admin.users.confirm.role.label'),
          current: user.role,
          options: PROFESSIONAL_ROLE_OPTIONS.map((value) => ({ value, label: roleLabel(value) })),
        },
      }),
    };
    const result = await firstValueFrom(
      this.dialog
        .open<ConfirmDialogComponent, ConfirmDialogData, string | true>(ConfirmDialogComponent, {
          data,
          width: '32rem',
        })
        .afterClosed(),
    );
    if (!result) return;
    this.busy.set(user.id);
    try {
      const updated = await this.run(user, action, result);
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.snackBar.open(
        this.i18n.t(`admin.users.done.${action}`, {
          name,
          role: roleLabel(updated.role),
        }),
        undefined,
        { duration: 5000 },
      );
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
    } finally {
      this.busy.set(null);
    }
  }

  private run(user: BoUserView, action: UserAction, result: string | true): Promise<BoUserView> {
    switch (action) {
      case 'role':
        return this.api.changeRole(user.id, result as ProfessionalRole);
      case 'block':
        return this.api.block(user.id);
      case 'unblock':
        return this.api.unblock(user.id);
      case 'resetTotp':
        return this.api.resetTotp(user.id);
    }
  }
}
