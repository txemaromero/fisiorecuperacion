import { afterNextRender, Component, effect, inject, untracked } from '@angular/core';
import type { SyncOperationType } from '@e-rehab/shared';
import { IonApp, IonRouterOutlet, ToastController } from '@ionic/angular';
import { BUILD_SELFTEST } from './core/build-env';
import { isNative, prepareNativeChrome } from './core/native';
import { nativeSelfTestDeps } from './core/native-selftest-deps';
import { I18n } from './i18n/i18n.service';
import { LocalDb } from './offline/local-db';
import { rejectionReason, SyncQueue } from './offline/sync-queue';
import { todayLocal } from './ui/calendar/calendar-dates';
import { SplashComponent } from './ui/splash.component';

/** Avís de cada tipus d'operació de la cua que el servidor rebutja. */
const REJECTED_KEYS: Record<SyncOperationType, string> = {
  SESSION_COMPLETE: 'ui.app.rejected.session',
  SESSION_FEEDBACK: 'ui.app.rejected.feedback',
  QUESTIONNAIRE_RESPONSE: 'ui.app.rejected.questionnaire',
  FEEDBACK_ATTACHMENTS: 'ui.app.rejected.attachments',
};

@Component({
  selector: 'er-root',
  imports: [IonApp, IonRouterOutlet, SplashComponent],
  template: `
    <ion-app>
      <er-splash />
      <ion-router-outlet />
    </ion-app>
  `,
})
export class App {
  private readonly queue = inject(SyncQueue);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);
  private readonly db = inject(LocalDb);

  constructor() {
    afterNextRender(() => {
      // App nativa: fora la pantalla de càrrega nativa quan Angular ja ha pintat (ADR-070).
      void prepareNativeChrome();
      // Només a la versió de prova de la CI (ADR-080): el mòdul ni es descarrega a la resta.
      if (BUILD_SELFTEST && isNative()) {
        void import('./core/native-selftest').then(({ reportNativeSelfTest }) =>
          reportNativeSelfTest(nativeSelfTestDeps(this.db)),
        );
      }
    });
    // Una sessió, una valoració o un qüestionari fet sense connexió que el servidor no ha acceptat
    // (ADR-046, ADR-086).
    effect(() => {
      const [first] = this.queue.rejected();
      if (!first) return;
      untracked(async () => {
        this.queue.dismiss(first);
        const key = REJECTED_KEYS[first.operation.type];
        const date = this.i18n.longDate(todayLocal(new Date(first.operation.occurredAt)));
        const toast = await this.toasts.create({
          // El motiu ja ve del servidor en l'idioma de la app (ADR-089).
          message: this.i18n.t(key, { date, reason: rejectionReason(first, this.i18n.lang()) }),
          duration: 6000,
          position: 'top',
          color: 'danger',
          buttons: [{ text: this.i18n.t('common.actions.ok'), role: 'cancel' }],
        });
        await toast.present();
      });
    });
  }
}
