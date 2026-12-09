import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { APP_NAME, MEDICAL_DISCLAIMER } from '@e-rehab/shared';
import { IonButton, IonContent } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { markOnboardingDone } from '../core/onboarding';
import { I18n } from '../i18n/i18n.service';

/** Claus dels textos de cada pas; l'últim és l'avís obligatori (RF-LEG-1), que ve de `@e-rehab/shared`. */
const STEPS = [
  { title: 'auth.onboarding.exercisesTitle', text: 'auth.onboarding.exercisesText' },
  { title: 'auth.onboarding.followUpTitle', text: 'auth.onboarding.followUpText' },
  { title: 'auth.onboarding.beforeStartTitle', text: null },
] as const;

/** Presentació del primer arrencada (RF-02): què fa l'app i l'avís de RF-LEG-1. */
@Component({
  selector: 'er-onboarding',
  imports: [IonContent, IonButton, TranslatePipe],
  template: `
    <ion-content class="er-brand-bg" [fullscreen]="true">
      <div class="wrap">
        <p class="brand">
          {{ appName }} <small>{{ 'ui.brand.tagline' | translate }}</small>
        </p>
        <section aria-live="polite">
          <p class="counter">
            {{
              'auth.onboarding.counter' | translate: { current: index() + 1, total: steps.length }
            }}
          </p>
          <h1>{{ step().title | translate }}</h1>
          <p [class.disclaimer]="last()">{{ text() }}</p>
          @if (last()) {
            <p>{{ 'auth.onboarding.emergency' | translate }} <strong>112</strong>.</p>
          }
        </section>
        <div class="actions">
          @if (!last()) {
            <ion-button expand="block" color="light" (click)="next()">{{
              'auth.onboarding.next' | translate
            }}</ion-button>
            <ion-button expand="block" fill="clear" color="light" (click)="finish('/tabs/inici')">
              {{ 'auth.onboarding.skip' | translate }}
            </ion-button>
          } @else {
            <ion-button expand="block" color="light" (click)="finish('/registre')">{{
              'auth.createAccount' | translate
            }}</ion-button>
            <ion-button expand="block" fill="outline" color="light" (click)="finish('/login')">
              {{ 'auth.onboarding.haveAccount' | translate }}
            </ion-button>
            <ion-button expand="block" fill="clear" color="light" (click)="finish('/tabs/inici')">
              {{ 'auth.onboarding.notNow' | translate }}
            </ion-button>
          }
        </div>
      </div>
    </ion-content>
  `,
  styles: `
    .wrap {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 100%;
      max-width: 30rem;
      margin: 0 auto;
      padding: 2rem 1.25rem;
      box-sizing: border-box;
    }
    .brand {
      font-size: 1.75rem;
      font-weight: 700;
      text-align: center;
      margin: 0;
    }
    .brand small {
      display: block;
      font-size: 0.75rem;
      font-weight: 400;
      letter-spacing: 0.2em;
    }
    .counter {
      font-size: 0.875rem;
    }
    h1 {
      font-size: 1.75rem;
    }
    .disclaimer {
      font-size: 1.125rem;
      font-weight: 600;
    }
    .actions {
      display: grid;
      gap: 0.5rem;
    }
  `,
})
export class OnboardingPage {
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  protected readonly appName = APP_NAME;
  protected readonly steps = STEPS;
  protected readonly index = signal(0);
  protected readonly step = computed(() => STEPS[this.index()]!);
  protected readonly last = computed(() => this.index() === STEPS.length - 1);
  protected readonly text = computed(() => {
    const key = this.step().text;
    return key ? this.i18n.t(key) : MEDICAL_DISCLAIMER[this.i18n.lang()];
  });

  protected next(): void {
    this.index.update((i) => Math.min(i + 1, STEPS.length - 1));
  }

  protected async finish(url: string): Promise<void> {
    markOnboardingDone();
    await this.router.navigateByUrl(url, { replaceUrl: true });
  }
}
