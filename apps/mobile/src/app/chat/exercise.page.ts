import { httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import type { CatalogExercise } from '@e-rehab/shared';
import { IonContent, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { ExercisePlayerComponent } from '../catalog/exercise-player.component';
import { API_BASE_URL } from '../core/api';
import { I18n } from '../i18n/i18n.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';

/** Un exercici del catàleg obert des d'una targeta del xat (RF-09): vídeo, descripció i càrrega. */
@Component({
  selector: 'er-exercise',
  imports: [IonContent, IonSpinner, ScreenHeaderComponent, ExercisePlayerComponent, TranslatePipe],
  template: `
    <er-screen-header [title]="'chat.exercise.title' | translate" backHref="/tabs/xat" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (data.isLoading()) {
          <ion-spinner name="crescent" [attr.aria-label]="'chat.exercise.loading' | translate" />
        } @else if (data.error()) {
          <p role="alert">{{ 'chat.exercise.error' | translate }}</p>
        } @else {
          <er-exercise-player
            [exercises]="exercises()"
            [heading]="'chat.exercise.heading' | translate"
            [readonly]="true"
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
export class ExercisePage {
  /** Id de l'exercici (paràmetre de la ruta). */
  readonly id = input.required<string>();
  private readonly api = inject(API_BASE_URL);
  private readonly i18n = inject(I18n);
  /** L'API respon en l'idioma de l'`Accept-Language`; si l'idioma canvia, es torna a demanar. */
  protected readonly data = httpResource<CatalogExercise>(() => {
    this.i18n.lang();
    return `${this.api}/catalog/exercises/${encodeURIComponent(this.id())}`;
  });
  protected readonly exercises = computed(() => {
    const exercise = this.data.value();
    return exercise ? [exercise] : [];
  });
}
