import { Component, computed, inject, type OnDestroy, type OnInit, signal } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { TeleconsultationView } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { BoTeleApi } from './bo-tele.api';
import { TeleItemComponent } from './tele-item.component';

type View = 'REQUESTED' | 'SCHEDULED' | 'HISTORY';

/** Agrupa per a l'agenda: per confirmar, programades (per data) i historial. */
export function teleView(all: readonly TeleconsultationView[], view: View): TeleconsultationView[] {
  if (view === 'REQUESTED') return all.filter((c) => c.status === 'REQUESTED');
  if (view === 'SCHEDULED') {
    return all
      .filter((c) => c.status === 'SCHEDULED')
      .sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
  }
  return all
    .filter((c) => c.status !== 'REQUESTED' && c.status !== 'SCHEDULED')
    .sort((a, b) => (b.scheduledAt ?? b.createdAt).localeCompare(a.scheduledAt ?? a.createdAt));
}

/** Agenda de tele-consultes dels meus pacients (RF-BO-4). */
@Component({
  selector: 'er-tele-page',
  imports: [MatButtonToggleModule, MatProgressSpinnerModule, TeleItemComponent, TranslatePipe],
  template: `
    <h1>{{ 'tele.title' | translate }}</h1>
    <mat-button-toggle-group
      [attr.aria-label]="'tele.page.views' | translate"
      [value]="view()"
      (change)="view.set($event.value)"
    >
      <mat-button-toggle value="REQUESTED">{{
        'tele.page.requested' | translate: { count: count('REQUESTED') }
      }}</mat-button-toggle>
      <mat-button-toggle value="SCHEDULED">{{
        'tele.page.scheduled' | translate: { count: count('SCHEDULED') }
      }}</mat-button-toggle>
      <mat-button-toggle value="HISTORY">{{ 'tele.page.history' | translate }}</mat-button-toggle>
    </mat-button-toggle-group>

    @if (loading()) {
      <mat-spinner diameter="32" [attr.aria-label]="'tele.loading' | translate" />
    } @else if (error(); as message) {
      <p class="er-error" role="alert">{{ message }}</p>
    } @else {
      <ul class="list">
        @for (c of shown(); track c.id) {
          <li><er-tele-item [consultation]="c" [now]="now()" (changed)="replace($event)" /></li>
        } @empty {
          <li class="muted">{{ emptyText() }}</li>
        }
      </ul>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    .list {
      display: grid;
      gap: 0.75rem;
      margin: 1rem 0 0;
      padding: 0;
      list-style: none;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class TelePage implements OnInit, OnDestroy {
  private readonly api = inject(BoTeleApi);
  private readonly i18n = inject(I18n);
  readonly view = signal<View>('REQUESTED');
  readonly all = signal<TeleconsultationView[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Hora actual (cada minut): habilita «Registrar el resultat» sense recarregar. */
  readonly now = signal(new Date());
  private readonly timer = setInterval(() => this.now.set(new Date()), 60_000);
  protected readonly shown = computed(() => teleView(this.all(), this.view()));

  async ngOnInit(): Promise<void> {
    try {
      this.all.set(await this.api.list());
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  protected count(view: View): number {
    return teleView(this.all(), view).length;
  }

  protected emptyText(): string {
    const view = this.view();
    return this.i18n.t(
      view === 'REQUESTED'
        ? 'tele.page.empty.requested'
        : view === 'SCHEDULED'
          ? 'tele.page.empty.scheduled'
          : 'tele.page.empty.history',
    );
  }

  replace(updated: TeleconsultationView): void {
    this.all.update((list) => list.map((c) => (c.id === updated.id ? updated : c)));
    this.api.pending.set(this.count('REQUESTED'));
  }
}
