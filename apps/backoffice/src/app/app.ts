import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatToolbarModule } from '@angular/material/toolbar';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { APP_NAME, LOCALE_NAMES, SUPPORTED_LOCALES } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { BoChatStore } from './chat/bo-chat.store';
import { AuthStore } from './core/auth/auth.store';
import { I18n } from './i18n/i18n.service';
import { BoTeleApi } from './tele/bo-tele.api';

@Component({
  selector: 'er-root',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatToolbarModule,
    MatButtonModule,
    MatMenuModule,
    TranslatePipe,
  ],
  template: `
    <!-- Primer element amb focus (WCAG 2.4.1): salta la barra i porta el focus al contingut. -->
    <a class="skip-link" href="#contingut" (click)="skipToContent($event, content)">{{
      'common.skipToContent' | translate
    }}</a>
    <mat-toolbar role="banner">
      <span class="brand">{{ appName }}</span>
      <span class="section">{{ 'common.section' | translate }}</span>
      @if (store.user(); as user) {
        <nav [attr.aria-label]="'common.nav.label' | translate">
          @if (store.hasRole('PHYSIO', 'ADMIN')) {
            <a
              mat-button
              routerLink="/inici"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
            >
              {{ 'common.nav.home' | translate }}
            </a>
            <a
              mat-button
              routerLink="/pacients"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
            >
              {{ 'common.nav.patients' | translate }}
            </a>
            <a mat-button routerLink="/xat" routerLinkActive="active" ariaCurrentWhenActive="page">
              {{ 'common.nav.chat' | translate }}
              @if (chat.totalUnread() > 0) {
                <span class="unread">{{ chat.totalUnread() }}</span>
                <span class="er-visually-hidden">{{ 'common.nav.unread' | translate }}</span>
              }
            </a>
            <a
              mat-button
              routerLink="/tele-consultes"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
            >
              {{ 'common.nav.tele' | translate }}
              @if (tele.pending() > 0) {
                <span class="unread">{{ tele.pending() }}</span>
                <span class="er-visually-hidden">{{ 'common.nav.pending' | translate }}</span>
              }
            </a>
            <a
              mat-button
              routerLink="/alertes"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
            >
              {{ 'common.nav.alerts' | translate }}
            </a>
            <a
              mat-button
              routerLink="/metriques"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
            >
              {{ 'common.nav.metrics' | translate }}
            </a>
          }
          <a
            mat-button
            routerLink="/cataleg"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
          >
            {{ 'common.nav.catalog' | translate }}
          </a>
          @if (store.hasRole('ADMIN')) {
            <button mat-button type="button" [matMenuTriggerFor]="adminMenu">
              {{ 'common.nav.admin' | translate }} ▾
            </button>
            <mat-menu #adminMenu="matMenu">
              @for (item of adminLinks; track item.path) {
                <a mat-menu-item [routerLink]="item.path">{{ item.label | translate }}</a>
              }
            </mat-menu>
          }
        </nav>
      }
      <span class="spacer"></span>
      <button
        mat-button
        type="button"
        data-testid="language-menu"
        [matMenuTriggerFor]="languages"
        [attr.aria-label]="'common.language.current' | translate: { name: localeName() }"
      >
        {{ localeName() }} ▾
      </button>
      <mat-menu #languages="matMenu">
        @for (locale of locales; track locale) {
          <button
            mat-menu-item
            type="button"
            [attr.lang]="locale"
            [attr.aria-current]="locale === i18n.lang() ? 'true' : null"
            (click)="i18n.use(locale)"
          >
            {{ names[locale] }}
          </button>
        }
      </mat-menu>
      @if (store.user(); as user) {
        <span class="user" data-testid="current-user">{{ user.fullName }}</span>
        <button mat-button (click)="logout()">{{ 'common.nav.logout' | translate }}</button>
      }
    </mat-toolbar>
    <main id="contingut" tabindex="-1" #content>
      <router-outlet />
    </main>
  `,
  styles: `
    /* Material força el color dels botons de la barra al del text de la barra: per això es canvien
       els tokens de la barra i no els dels botons (contrast AA, comprovat amb axe). Si no hi cap tot,
       la barra creix en lloc de deixar elements fora del fons. */
    mat-toolbar {
      --mat-toolbar-container-background-color: var(--mat-sys-primary);
      --mat-toolbar-container-text-color: var(--mat-sys-on-primary);
      --mat-button-text-label-text-color: var(--mat-sys-on-primary);
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      gap: 0.75rem;
      flex-wrap: wrap;
      height: auto;
      min-height: 64px;
      padding-block: 0.5rem;
    }
    .brand {
      font-weight: 700;
    }
    .section {
      font-weight: 300;
    }
    /* La barra de Material no parteix línies (white-space: nowrap): en pantalles estretes, els enllaços
       passen a la línia següent dins del fons de la barra. */
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      margin-left: 1.5rem;
      white-space: normal;
    }
    .active {
      text-decoration: underline;
      text-underline-offset: 0.3em;
    }
    .spacer {
      flex: 1;
    }
    .unread {
      margin-left: 0.35rem;
      padding: 0 0.45rem;
      border-radius: 999px;
      background: var(--mat-sys-error);
      color: var(--mat-sys-on-error);
      font: var(--mat-sys-label-small);
    }
    .user {
      font: var(--mat-sys-body-medium);
    }
    main {
      padding: 1.5rem;
    }
    /* El contingut rep el focus des de l'enllaç de salt: és un contenidor, no un control. */
    main:focus {
      outline: none;
    }
    /* Fora de la vista fins que rep el focus (llavors, a dalt de tot i amb contrast alt). */
    .skip-link {
      position: fixed;
      top: 0.5rem;
      left: 0.5rem;
      z-index: 1000;
      padding: 0.75rem 1rem;
      border-radius: 4px;
      background: var(--mat-sys-inverse-surface);
      color: var(--mat-sys-inverse-on-surface);
      font: var(--mat-sys-label-large);
      text-decoration: underline;
      transform: translateY(calc(-100% - 1rem));
    }
    .skip-link:focus {
      transform: none;
      outline: 3px solid var(--mat-sys-inverse-primary);
      outline-offset: 2px;
    }
  `,
})
export class App {
  protected readonly store = inject(AuthStore);
  protected readonly chat = inject(BoChatStore);
  protected readonly tele = inject(BoTeleApi);
  private readonly router = inject(Router);
  protected readonly i18n = inject(I18n);
  protected readonly appName = APP_NAME;
  protected readonly locales = SUPPORTED_LOCALES;
  protected readonly names = LOCALE_NAMES;
  protected readonly localeName = computed(() => LOCALE_NAMES[this.i18n.lang()]);
  /** Seccions de l'administració (menú «Administració»). */
  protected readonly adminLinks = [
    { path: '/administracio/usuaris', label: 'common.nav.users' },
    { path: '/administracio/textos-legals', label: 'common.nav.legal' },
    { path: '/administracio/ajustos', label: 'common.nav.settings' },
    { path: '/administracio/respostes-rapides', label: 'common.nav.quickReplies' },
    { path: '/administracio/auditoria', label: 'common.nav.audit' },
    { path: '/drets', label: 'common.nav.rights' },
    { path: '/questionaris', label: 'common.nav.questionnaires' },
    { path: '/estudi', label: 'common.nav.study' },
  ] as const;

  /** Enllaç «Saltar al contingut»: el focus va al `main` (sense canviar la URL ni navegar). */
  protected skipToContent(event: Event, content: HTMLElement): void {
    event.preventDefault();
    content.focus();
  }

  protected async logout(): Promise<void> {
    await this.store.logout();
    await this.router.navigateByUrl('/login');
  }
}
