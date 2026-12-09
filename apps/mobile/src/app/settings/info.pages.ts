import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DEMO_CONTENT_NOTICE, type InjuryHistoryItem, MEDICAL_DISCLAIMER } from '@e-rehab/shared';
import { IonButton, IonContent, IonRouterLink, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { NotificationSettingsComponent } from '../notifications/notification-settings.component';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ErExternalLinkDirective } from '../ui/external-link.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { AccountApi } from './account.api';

/** Xarxes de confiança (RF-13): els canals oficials, configurables a l'`AppSetting` `app.links`. */
@Component({
  selector: 'er-settings-social',
  imports: [
    IonContent,
    IonButton,
    ScreenHeaderComponent,
    ErButtonDirective,
    ErExternalLinkDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.social.title' | translate" backHref="/tabs/configuracio" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <p>{{ 'settings.social.intro' | translate }}</p>
        @for (link of account.links()?.social ?? []; track link.url) {
          <ion-button
            erButton
            erExternalLink
            expand="block"
            [href]="link.url"
            target="_blank"
            rel="noopener noreferrer"
            >{{ link.network }}
            <span class="er-visually-hidden">{{ 'settings.newTab' | translate }}</span></ion-button
          >
        }
        @if (account.links()?.website; as website) {
          <ion-button
            erButton
            erExternalLink
            expand="block"
            [href]="website"
            target="_blank"
            rel="noopener noreferrer"
            >{{ 'settings.social.website' | translate }}
            <span class="er-visually-hidden">{{ 'settings.newTab' | translate }}</span></ion-button
          >
        }
        @if (!account.links()?.social?.length && !account.links()?.website) {
          <p>{{ 'settings.social.none' | translate }}</p>
        }
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
    }
  `,
})
export class SocialPage implements OnInit {
  protected readonly account = inject(AccountApi);

  ngOnInit(): void {
    void this.account.loadLinks();
  }
}

/** Notificacions (RF-13): el mateix formulari que el Calendari (ADR-048). */
@Component({
  selector: 'er-settings-notifications',
  imports: [IonContent, ScreenHeaderComponent, NotificationSettingsComponent, TranslatePipe],
  template: `
    <er-screen-header
      [title]="'settings.notifications.title' | translate"
      backHref="/tabs/configuracio"
    />
    <ion-content class="er-brand-bg ion-padding">
      <er-notification-settings />
    </ion-content>
  `,
})
export class NotificationsPage {}

/** Historial de lesions (RF-13, ADR-057): plans actius i tancats. */
@Component({
  selector: 'er-settings-history',
  imports: [IonContent, IonSpinner, ScreenHeaderComponent, TranslatePipe],
  template: `
    <er-screen-header
      [title]="'settings.history.title' | translate"
      backHref="/tabs/configuracio"
    />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <p>{{ 'settings.history.intro' | translate }}</p>
        @if (items() === null) {
          <ion-spinner name="crescent" [attr.aria-label]="'common.actions.loading' | translate" />
        } @else {
          @for (item of items(); track item.planId) {
            <article class="card" [attr.aria-labelledby]="'plan-' + item.planId">
              <h2 class="card-title" [id]="'plan-' + item.planId">
                {{ item.treatments.join(' → ') }}
              </h2>
              <p class="zones">{{ item.zones.join(', ') }}</p>
              <p>
                {{
                  'settings.history.dates'
                    | translate: { from: date(item.startDate), to: date(item.endDate) }
                }}
              </p>
              <p>
                <strong>{{ 'settings.history.status.' + item.status | translate }}</strong> ·
                {{
                  'settings.history.sessions'
                    | translate: { done: item.sessionsDone, total: item.sessionsTotal }
                }}
              </p>
              @if (item.decision) {
                <p>{{ 'settings.history.decision.' + item.decision | translate }}</p>
              }
              @if (item.finalQuestionnaireAnswered) {
                <p>{{ 'settings.history.questionnaire' | translate }}</p>
              }
            </article>
          } @empty {
            <p>{{ 'settings.history.empty' | translate }}</p>
          }
        }
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
    }
    .card {
      display: grid;
      gap: 0.35rem;
      padding: 1rem;
      border-radius: 16px;
      background: rgb(11 18 32 / 35%);
    }
    .card-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
    }
    .zones {
      font-weight: 600;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class HistoryPage implements OnInit {
  private readonly account = inject(AccountApi);
  private readonly i18n = inject(I18n);
  protected readonly items = signal<InjuryHistoryItem[] | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.items.set(await this.account.history());
    } catch {
      this.items.set([]);
    }
  }

  protected date(localDate: string): string {
    return this.i18n.longDate(localDate);
  }
}

const FAQ = ['plan', 'offline', 'pain', 'chat', 'tele', 'data'] as const;

/**
 * Mini-tutorials de l'ajuda (Fase 9): els passos són claus de `settings.help.tutorials.<id>.steps` i
 * el botó obre la pantalla on es fa. Són instruccions d'ús de la app, no contingut clínic.
 */
export const HELP_TUTORIALS = [
  { id: 'session', steps: ['open', 'start', 'done', 'rate', 'send'], route: '/tabs/inici' },
  { id: 'chat', steps: ['open', 'write', 'attach', 'reply'], route: '/tabs/xat' },
  { id: 'tele', steps: ['open', 'request', 'submit', 'join'], route: '/tabs/tele-fisio' },
  { id: 'offline', steps: ['sync', 'videos', 'offline', 'back'], route: '/tabs/inici' },
] as const;

/** Ajuda (RF-13, RF-LEG-1, RF-LEG-3): mini-tutorials, preguntes freqüents, contacte i «Sobre Fisiorecuperación». */
@Component({
  selector: 'er-settings-help',
  imports: [
    IonContent,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.help.title' | translate" backHref="/tabs/configuracio" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <section aria-labelledby="tutorials-title" class="er-stack" data-testid="help-tutorials">
          <h2 class="er-section-title" id="tutorials-title">
            {{ 'settings.help.tutorials.title' | translate }}
          </h2>
          <p>{{ 'settings.help.tutorials.intro' | translate }}</p>
          @for (tutorial of tutorials; track tutorial.id) {
            <article
              class="tutorial"
              [attr.aria-labelledby]="'tutorial-' + tutorial.id"
              [attr.data-tutorial]="tutorial.id"
            >
              <h3 class="tutorial-title" [id]="'tutorial-' + tutorial.id">
                {{ 'settings.help.tutorials.' + tutorial.id + '.title' | translate }}
              </h3>
              <ol>
                @for (step of tutorial.steps; track step) {
                  <li>
                    {{ 'settings.help.tutorials.' + tutorial.id + '.steps.' + step | translate }}
                  </li>
                }
              </ol>
              <ion-button erButton expand="block" [routerLink]="tutorial.route">{{
                'settings.help.tutorials.' + tutorial.id + '.action' | translate
              }}</ion-button>
            </article>
          }
        </section>

        <section aria-labelledby="faq-title" class="er-stack">
          <h2 class="er-section-title" id="faq-title">
            {{ 'settings.help.faqTitle' | translate }}
          </h2>
          @for (item of faq; track item) {
            <details>
              <summary>{{ 'settings.help.faq.' + item + '.q' | translate }}</summary>
              <p>{{ 'settings.help.faq.' + item + '.a' | translate }}</p>
            </details>
          }
        </section>

        <section aria-labelledby="contact-title" class="er-stack">
          <h2 class="er-section-title" id="contact-title">
            {{ 'settings.help.contactTitle' | translate }}
          </h2>
          <p>{{ 'settings.help.contact' | translate }}</p>
          @if (account.links()?.supportEmail; as email) {
            <ion-button erButton expand="block" [href]="'mailto:' + email">{{
              'settings.help.write' | translate: { email }
            }}</ion-button>
          } @else {
            <p>{{ 'settings.help.noEmail' | translate }}</p>
          }
        </section>

        <section aria-labelledby="about-title" class="er-stack">
          <h2 class="er-section-title" id="about-title">
            {{ 'settings.help.aboutTitle' | translate }}
          </h2>
          <p>{{ 'settings.help.about' | translate }}</p>
          <p>{{ 'settings.help.funding' | translate }}</p>
          <p class="demo">{{ demo() }}</p>
        </section>

        <section aria-labelledby="disclaimer-title" class="er-stack">
          <h2 class="er-section-title" id="disclaimer-title">
            {{ 'settings.help.disclaimerTitle' | translate }}
          </h2>
          <p>{{ disclaimer() }}</p>
        </section>
      </div>
    </ion-content>
  `,
  styles: `
    p {
      margin: 0;
    }
    details {
      padding: 0.75rem 1rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 35%);
    }
    summary {
      min-height: 44px;
      display: flex;
      align-items: center;
      font-weight: 700;
      cursor: pointer;
    }
    summary:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    details p {
      margin-top: 0.5rem;
    }
    .tutorial {
      display: grid;
      gap: 0.75rem;
      padding: 1rem;
      border-radius: 16px;
      background: rgb(11 18 32 / 35%);
    }
    .tutorial-title {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
    }
    ol {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding-inline-start: 1.5rem;
      line-height: 1.45;
    }
    li::marker {
      font-weight: 800;
    }
    .demo {
      font-size: 0.9rem;
      font-style: italic;
    }
  `,
})
export class HelpPage implements OnInit {
  protected readonly account = inject(AccountApi);
  private readonly i18n = inject(I18n);
  protected readonly faq = FAQ;
  protected readonly tutorials = HELP_TUTORIALS;
  protected readonly demo = computed(() => DEMO_CONTENT_NOTICE[this.i18n.lang()]);
  protected readonly disclaimer = computed(() => MEDICAL_DISCLAIMER[this.i18n.lang()]);

  ngOnInit(): void {
    void this.account.loadLinks();
  }
}

/** Privadesa i termes legals (RF-14): els textos complets els serveix l'API. */
@Component({
  selector: 'er-settings-legal',
  imports: [
    IonContent,
    IonButton,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'settings.legal.title' | translate" backHref="/tabs/configuracio" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        <p class="subtitle">{{ 'settings.legal.subtitle' | translate }}</p>
        <ion-button erButton expand="block" routerLink="/legal/terms">{{
          'settings.legal.terms' | translate
        }}</ion-button>
        <ion-button erButton expand="block" routerLink="/legal/privacy">{{
          'settings.legal.privacy' | translate
        }}</ion-button>
        <ion-button erButton expand="block" routerLink="/legal/informed-consent">{{
          'settings.legal.informed' | translate
        }}</ion-button>
        <ion-button erButton expand="block" routerLink="/legal/health-data">{{
          'settings.legal.health' | translate
        }}</ion-button>
      </div>
    </ion-content>
  `,
  styles: `
    .subtitle {
      margin: 0;
      text-align: center;
      font-size: 1.1rem;
      font-weight: 600;
    }
  `,
})
export class PrivacyPage {}
