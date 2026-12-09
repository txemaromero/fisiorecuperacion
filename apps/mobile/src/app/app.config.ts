import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import {
  type ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  PreloadAllModules,
  RouteReuseStrategy,
  provideRouter,
  withComponentInputBinding,
  withPreloading,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { Capacitor } from '@capacitor/core';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { AnalyticsTracker } from './analytics/analytics-tracker';
import { routes } from './app.routes';
import { GoogleSignInService } from './auth/google-sign-in.service';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthStore } from './core/auth/auth.store';
import { LocaleSync } from './i18n/locale-sync';
import { provideI18n } from './i18n/providers';
import { ReminderScheduler } from './notifications/reminder-scheduler';
import { offlineInterceptor } from './offline/offline.interceptor';
import { OfflineCoordinator } from './offline/offline-coordinator';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular(),
    // Català, castellà i anglès, canviables en calent (ADR-051).
    provideI18n(),
    // Totes les pantalles es carreguen en segon pla: així es pot navegar sense connexió (ADR-050).
    provideRouter(routes, withComponentInputBinding(), withPreloading(PreloadAllModules)),
    // L'interceptor sense connexió embolcalla el d'autenticació: si falla la xarxa, respon el dispositiu.
    provideHttpClient(withFetch(), withInterceptors([offlineInterceptor, authInterceptor])),
    // App shell sense connexió a la web (no en natiu, on ja és local, ni amb `ng serve`), ADR-050.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode() && !Capacitor.isNativePlatform(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    // Sense bloquejar l'arrencada: es recupera la sessió (cookie) i es llegeix la configuració pública.
    provideAppInitializer(() => {
      void inject(AuthStore).restore();
      void inject(GoogleSignInService).loadConfig();
      // Dades sense connexió i recordatoris: es mantenen al dia sols (Fase 6).
      inject(OfflineCoordinator);
      inject(ReminderScheduler);
      inject(LocaleSync);
      // Analítica pròpia i mínima, només amb el consentiment ANALYTICS (Fase 9, ADR-073).
      inject(AnalyticsTracker);
    }),
  ],
};
