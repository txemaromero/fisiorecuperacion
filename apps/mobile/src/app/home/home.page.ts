import { Component, computed, effect, inject, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { APP_NAME, type PlanView } from '@e-rehab/shared';
import { IonButton, IonContent, IonIcon, IonRouterLink, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { personCircleOutline } from 'ionicons/icons';
import { AuthStore } from '../core/auth/auth.store';
import { I18n, tr } from '../i18n/i18n.service';
import { NetworkBannerComponent } from '../offline/network-banner.component';
import { OfflineDownloadComponent } from '../offline/offline-download.component';
import { type LocalSession, sessionStatusLabel } from '../offline/offline-resolvers';
import { PlanApi } from '../plan/plan.api';
import { ErButtonDirective } from '../ui/er-button.directive';
import { LogoComponent } from '../ui/logo.component';

/** "Fase 1 de 2 · Pròtesi de genoll (Fase 1)" (en l'idioma de la app). */
export function phaseSummary(plan: PlanView): string | null {
  const phase = plan.currentPhase;
  if (!phase) return null;
  return tr('home.progress.phase', {
    order: phase.order + 1,
    total: plan.phases.length,
    name: phase.treatment.name,
  });
}

/** "80 %" (en l'idioma de la app), o "–" si encara no hi ha dades. */
export function adherenceLabel(plan: PlanView): string {
  const value = plan.progress.adherence;
  return value === null ? '–' : tr('home.progress.percent', { value: Math.round(value * 100) });
}

/**
 * Pantalla principal (RF-03): marca sobre el fons blau i icona de perfil. Per al pacient amb sessió,
 * la targeta "Avui" amb les sessions del dia i "Començar sessió", el progrés del pla (sessions fetes,
 * ratxa i fase actual) i l'avís del qüestionari final.
 */
@Component({
  selector: 'er-home',
  imports: [
    IonContent,
    IonButton,
    IonIcon,
    IonSpinner,
    RouterLink,
    IonRouterLink,
    LogoComponent,
    ErButtonDirective,
    NetworkBannerComponent,
    OfflineDownloadComponent,
    TranslatePipe,
  ],
  template: `
    <!-- ion-content ja exposa el landmark "main"; aquí no se'n pot niuar un altre. -->
    <ion-content class="er-brand-bg" [fullscreen]="true">
      <er-network-banner />
      <ion-button
        class="profile"
        fill="clear"
        color="light"
        routerLink="/perfil"
        [attr.aria-label]="'common.header.profile' | translate"
      >
        <ion-icon slot="icon-only" name="person-circle-outline" aria-hidden="true" />
      </ion-button>
      <div class="page" [class.patient]="isPatient()">
        <div class="brand">
          <er-logo [size]="isPatient() ? 64 : 110" />
          <h1>{{ appName }}</h1>
          <p>{{ 'home.tagline' | translate }}</p>
          @if (store.user(); as user) {
            <p class="greeting">{{ 'home.greeting' | translate: { name: user.fullName } }}</p>
          }
        </div>

        @if (isPatient()) {
          @if (summary.value(); as data) {
            @for (item of data.pendingQuestionnaires; track item.planId) {
              <section class="card highlight" [attr.aria-labelledby]="'final-' + item.planId">
                <h2 class="card-title" [id]="'final-' + item.planId">
                  {{ 'home.final.title' | translate }}
                </h2>
                <p>{{ 'home.final.text' | translate: { name: item.treatmentName } }}</p>
                <ion-button erButton expand="block" [routerLink]="['/questionari', item.planId]">{{
                  'home.final.answer' | translate
                }}</ion-button>
              </section>
            }

            <section class="card" aria-labelledby="today-title" data-testid="today">
              <h2 class="card-title" id="today-title">{{ 'home.today.title' | translate }}</h2>
              @if (data.today.length) {
                <ul class="sessions">
                  @for (session of data.today; track session.id) {
                    <li>
                      <p class="session">
                        <span class="time">{{ session.localTime }}</span>
                        <span class="name">{{ session.treatment.name }}</span>
                        <span class="status">{{ status(session) }}</span>
                      </p>
                      @if (session.status === 'PENDING') {
                        <ion-button
                          erButton
                          expand="block"
                          [routerLink]="['/sessio', session.id]"
                          >{{ 'home.today.start' | translate }}</ion-button
                        >
                      } @else if (session.status === 'DONE' && !session.feedback) {
                        <ion-button
                          erButton
                          expand="block"
                          [routerLink]="['/sessio', session.id, 'valoracio']"
                          >{{ 'home.today.rate' | translate }}</ion-button
                        >
                      }
                    </li>
                  }
                </ul>
              } @else {
                <p>{{ 'home.today.none' | translate }}</p>
              }
              @if (data.next; as next) {
                <p class="next">
                  {{
                    'home.today.next'
                      | translate: { date: date(next.localDate), time: next.localTime }
                  }}
                </p>
              }
            </section>

            @for (plan of data.plans; track plan.id) {
              <section class="card" [attr.aria-labelledby]="'progress-' + plan.id">
                <h2 class="card-title" [id]="'progress-' + plan.id">
                  {{ 'home.progress.title' | translate }}
                </h2>
                @if (phase(plan); as text) {
                  <p class="phase">{{ text }}</p>
                }
                @if (plan.status === 'PAUSED') {
                  <p>{{ 'home.progress.paused' | translate }}</p>
                }
                <dl class="stats">
                  <div>
                    <dt>{{ 'home.progress.done' | translate }}</dt>
                    <dd>
                      {{
                        'home.progress.doneValue'
                          | translate: { done: plan.progress.done, total: plan.progress.total }
                      }}
                    </dd>
                  </div>
                  <div>
                    <dt>{{ 'home.progress.streak' | translate }}</dt>
                    <dd>
                      {{
                        (plan.progress.streak === 1
                          ? 'home.progress.days.one'
                          : 'home.progress.days.other'
                        ) | translate: { count: plan.progress.streak }
                      }}
                    </dd>
                  </div>
                  <div>
                    <dt>{{ 'home.progress.adherence' | translate }}</dt>
                    <dd>{{ adherence(plan) }}</dd>
                  </div>
                </dl>
                <progress
                  [max]="plan.progress.total || 1"
                  [value]="plan.progress.done"
                  [attr.aria-label]="
                    'home.progress.bar'
                      | translate: { done: plan.progress.done, total: plan.progress.total }
                  "
                ></progress>
              </section>
            } @empty {
              <section class="card">
                <p>{{ 'home.empty.text' | translate }}</p>
                <ion-button erButton expand="block" routerLink="/tabs/exercicis">{{
                  'home.empty.exercises' | translate
                }}</ion-button>
              </section>
            }
            @if (data.plans.length) {
              <er-offline-download />
            }
          } @else if (summary.error()) {
            <p class="card" role="alert">{{ 'home.error' | translate }}</p>
          } @else {
            <ion-spinner name="crescent" [attr.aria-label]="'home.loading' | translate" />
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    .profile {
      position: absolute;
      top: max(0.5rem, env(safe-area-inset-top));
      right: 0.5rem;
      font-size: 1.5rem;
    }
    /* minmax(0, 1fr): la columna no creix més que la pantalla amb el text gran (WCAG 1.4.10). */
    .page {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1rem;
      align-content: center;
      min-height: 100%;
      max-width: 30rem;
      margin: 0 auto;
      padding: 1rem;
      box-sizing: border-box;
    }
    .page.patient {
      align-content: start;
      padding-top: max(1.5rem, env(safe-area-inset-top));
    }
    .brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      overflow-wrap: anywhere;
    }
    /* El nom (17 lletres) cap en una línia a partir de 320 px; amb el text gran, es parteix. */
    h1 {
      margin: 1rem 0 0;
      font-size: clamp(2rem, 10vw, 3rem);
      font-weight: 800;
    }
    .patient h1 {
      margin-top: 0.25rem;
      font-size: 2rem;
    }
    .brand p {
      margin: 0.5rem 0 0;
      letter-spacing: 0.2em;
      font-weight: 300;
    }
    .brand .greeting {
      margin-top: 1rem;
      letter-spacing: normal;
      font-weight: 400;
    }
    .card {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 1rem;
      border-radius: 18px;
      background: rgb(11 18 32 / 30%);
    }
    .card.highlight {
      border: 2px solid #ffffff;
    }
    .card p {
      margin: 0;
    }
    .card-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .sessions {
      display: grid;
      gap: 0.75rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .sessions .session {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 0.75rem;
      align-items: baseline;
      margin: 0 0 0.5rem;
    }
    .time {
      font-size: 1.25rem;
      font-weight: 800;
    }
    .name {
      flex: 1;
      font-weight: 600;
    }
    .status {
      font-size: 0.9rem;
      padding: 0.1rem 0.5rem;
      border-radius: 999px;
      background: rgb(255 255 255 / 18%);
    }
    .phase {
      font-weight: 600;
    }
    /* Tres columnes; amb el text gran (rem), menys (WCAG 1.4.10). */
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 6rem), 1fr));
      gap: 0.5rem;
      margin: 0;
      text-align: center;
    }
    dt {
      font-size: 0.85rem;
    }
    dd {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 800;
    }
    progress {
      width: 100%;
      height: 0.6rem;
      accent-color: #ffffff;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class HomePage {
  protected readonly store = inject(AuthStore);
  protected readonly appName = APP_NAME;
  protected readonly isPatient = computed(() => this.store.user()?.role === 'PATIENT');
  private readonly api = inject(PlanApi);
  private readonly i18n = inject(I18n);
  protected readonly summary = this.api.summary(this.isPatient);

  constructor() {
    addIcons({ personCircleOutline });
    // Ionic conserva la pàgina: quan es registra una sessió o una valoració, es refan les dades.
    let first = true;
    effect(() => {
      this.api.changes();
      if (first) {
        first = false;
        return;
      }
      untracked(() => this.summary.reload());
    });
  }

  /** En tornar a la pestanya (p. ex., l'endemà), es refan les dades. */
  ionViewWillEnter(): void {
    if (this.isPatient() && !this.summary.isLoading()) this.summary.reload();
  }

  protected status(session: LocalSession): string {
    return sessionStatusLabel(session);
  }

  protected date(localDate: string): string {
    return this.i18n.longDate(localDate);
  }

  protected phase(plan: PlanView): string | null {
    return phaseSummary(plan);
  }

  protected adherence(plan: PlanView): string {
    return adherenceLabel(plan);
  }
}
