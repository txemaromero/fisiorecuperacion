import { Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonSpinner, ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { CatalogApi } from './catalog.api';
import { ExercisePlayerComponent } from './exercise-player.component';

export { loadLines } from './exercise-player.component';

/**
 * Sessió lliure del catàleg (RF-07). "Finalitzar sessió" torna a la llista; les sessions del pla
 * (registre i feedback) són a `plan/plan-session.page.ts`.
 */
@Component({
  selector: 'er-session',
  imports: [IonContent, IonSpinner, ScreenHeaderComponent, ExercisePlayerComponent, TranslatePipe],
  template: `
    <er-screen-header [title]="'catalog.session.title' | translate" [backHref]="backHref()" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (data.isLoading()) {
          <ion-spinner name="crescent" [attr.aria-label]="'catalog.session.loading' | translate" />
        } @else if (data.error()) {
          <p role="alert">{{ 'catalog.session.error' | translate }}</p>
        } @else if (data.value(); as treatment) {
          <er-exercise-player
            [exercises]="treatment.exercises"
            [heading]="treatment.name"
            [startAt]="exercici()"
            [(done)]="done"
            (finished)="finish()"
          />
        }
      </div>
    </ion-content>
  `,
  styles: `
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class SessionPage {
  /** Id del tractament (paràmetre de la ruta). */
  readonly id = input.required<string>();
  /** Exercici on començar (query param `exercici`, des de la cerca). */
  readonly exercici = input<string>('');

  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);
  protected readonly data = inject(CatalogApi).treatment(this.id);

  readonly done = signal<ReadonlySet<string>>(new Set());

  protected readonly backHref = computed(() => {
    const slug = this.data.value()?.zone.slug;
    return slug ? `/tabs/exercicis/zona/${slug}` : '/tabs/exercicis';
  });

  protected async finish(): Promise<void> {
    const exercises = this.data.value()?.exercises ?? [];
    const count = exercises.filter((e) => this.done().has(e.id)).length;
    const toast = await this.toasts.create({
      message:
        count === exercises.length
          ? this.i18n.t('catalog.session.allDone')
          : this.i18n.t('catalog.session.finished', { done: count, total: exercises.length }),
      duration: 2500,
      position: 'top',
      color: 'dark',
    });
    await toast.present();
    await this.router.navigateByUrl(this.backHref());
  }
}
