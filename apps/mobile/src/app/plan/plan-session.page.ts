import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { PlanSessionDetail } from '@e-rehab/shared';
import { IonButton, IonContent, IonRouterLink, IonSpinner, ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { ExercisePlayerComponent } from '../catalog/exercise-player.component';
import { errorMessage } from '../core/api-error';
import { I18n, tr } from '../i18n/i18n.service';
import { longDate, todayLocal } from '../ui/calendar/calendar-dates';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PlanApi } from './plan.api';

/** Avís de l'estat de la sessió quan no es pot fer ara (en l'idioma de la app). */
export function sessionNotice(session: PlanSessionDetail, today: string): string | null {
  switch (session.status) {
    case 'DONE':
      return tr('plan.session.notice.done');
    case 'MISSED':
      return tr('plan.session.notice.missed');
    case 'SKIPPED':
      return tr('plan.session.notice.skipped');
    default:
      return session.localDate > today
        ? tr('plan.session.notice.future', { date: longDate(session.localDate) })
        : null;
  }
}

/**
 * Sessió del pla (RF-07 en mode pla): exercicis amb la càrrega ajustada pel fisioterapeuta, "Fet" per a
 * cada exercici i "Finalitzar sessió", que la registra i porta a la valoració (RF-08).
 */
@Component({
  selector: 'er-plan-session',
  imports: [
    IonContent,
    IonSpinner,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ExercisePlayerComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'plan.session.title' | translate" backHref="/tabs/inici" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (data.isLoading()) {
          <ion-spinner name="crescent" [attr.aria-label]="'plan.session.loading' | translate" />
        } @else if (data.error()) {
          <p role="alert">{{ 'plan.session.notFound' | translate }}</p>
        } @else if (data.value(); as session) {
          <p class="when">
            {{ when(session) }} ·
            {{ 'plan.session.phase' | translate: { phase: session.phaseOrder + 1 } }}
          </p>
          @if (notice(); as text) {
            <p class="notice" role="status">{{ text }}</p>
          }
          @if (session.status === 'DONE' && !session.feedback) {
            <ion-button erButton expand="block" [routerLink]="['/sessio', session.id, 'valoracio']">
              {{ 'plan.session.rate' | translate }}
            </ion-button>
          }
          <er-exercise-player
            [exercises]="session.exercises"
            [heading]="session.treatment.name"
            [readonly]="!canDo()"
            [busy]="busy()"
            [(done)]="done"
            (finished)="finish(session)"
          />
        }
      </div>
    </ion-content>
  `,
  styles: `
    .when {
      margin: 0;
      text-align: center;
      font-size: 0.95rem;
    }
    .notice {
      margin: 0;
      padding: 0.75rem 1rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 35%);
      text-align: center;
      font-weight: 600;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class PlanSessionPage {
  /** Id de la sessió programada (paràmetre de la ruta). */
  readonly id = input.required<string>();

  private readonly api = inject(PlanApi);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);
  protected readonly data = this.api.session(this.id);
  private readonly today = todayLocal();

  readonly done = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  /** Quan s'ha obert la sessió (es registra amb la sessió feta, també sense connexió). */
  private openedAt: Date | null = null;
  protected readonly canDo = computed(() => {
    const session = this.data.value();
    return !!session && session.status === 'PENDING' && session.localDate <= this.today;
  });
  protected readonly notice = computed(() => {
    const session = this.data.value();
    return session ? sessionNotice(session, this.today) : null;
  });

  constructor() {
    // En obrir-la: els exercicis ja marcats i, si es pot fer, es registra que ha començat.
    effect(() => {
      const session = this.data.value();
      if (!session) return;
      untracked(() => {
        this.done.set(new Set(session.exercises.filter((e) => e.done).map((e) => e.id)));
        if (this.canDo()) {
          this.openedAt ??= new Date();
          // Sense connexió no cal: l'inici s'envia amb la sessió feta.
          this.api.start(session.id).catch(() => undefined);
        }
      });
    });
  }

  protected when(session: PlanSessionDetail): string {
    return `${this.i18n.longDate(session.localDate)}, ${session.localTime}`;
  }

  protected async finish(session: PlanSessionDetail): Promise<void> {
    this.busy.set(true);
    try {
      const outcome = await this.api.complete(
        session.id,
        session.exercises.map((e) => ({ id: e.id, done: this.done().has(e.id) })),
        this.openedAt ?? undefined,
      );
      if (outcome.status === 'queued') {
        const toast = await this.toasts.create({
          message: this.i18n.t('plan.session.queued'),
          duration: 3000,
          position: 'top',
          color: 'dark',
        });
        await toast.present();
      }
      await this.router.navigate(['/sessio', session.id, 'valoracio'], { replaceUrl: true });
    } catch (error) {
      const toast = await this.toasts.create({
        message: errorMessage(error),
        duration: 3000,
        position: 'top',
        color: 'danger',
      });
      await toast.present();
    } finally {
      this.busy.set(false);
    }
  }
}
