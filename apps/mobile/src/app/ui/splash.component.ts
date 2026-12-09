import { HttpClient } from '@angular/common/http';
import { afterNextRender, Component, inject, Injector, type OnInit, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { APP_NAME, type PublicConfig, type PublicSponsor } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { filter, firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { LogoComponent } from './logo.component';

/** Temps que es mostra la pantalla de benvinguda en obrir l'app. */
export const SPLASH_MS = 900;
/** Durada de la transició de sortida (`.splash`, 300 ms) i un marge. */
export const SPLASH_LEAVE_MS = 350;

/**
 * Marca de rendiment (`performance.mark`): la primera pantalla de debò ja es veu, sense la de benvinguda
 * (arrencada en menys de 3 s). Una sola vegada per càrrega; la mesura l'e2e `perf`.
 */
export const READY_MARK = 'er:ready';

/** Posa la marca `READY_MARK` si encara no hi és. */
export function markReady(): void {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  if (performance.getEntriesByName(READY_MARK, 'mark').length === 0) performance.mark(READY_MARK);
}

/**
 * Pantalla de benvinguda (RF-01): degradat blau, logo, "Fisiorecuperación" i "FISIOTERÀPIA ONLINE". A baix, els
 * logotips dels patrocinadors visibles, que es configuren al backoffice (ADR-062) i arriben amb
 * `/config`; si no n'hi ha, no hi arriben a temps o no hi ha connexió, l'espai queda ocult. Un logotip
 * que no es pot carregar s'amaga. No intercepta els tocs mentre desapareix.
 */
@Component({
  selector: 'er-splash',
  imports: [LogoComponent, TranslatePipe],
  template: `
    @if (visible()) {
      <div class="splash" [class.leaving]="leaving()" aria-hidden="true">
        <div class="brand">
          <er-logo [size]="120" />
          <p class="name">{{ appName }}</p>
          <p class="tagline">{{ 'ui.brand.tagline' | translate }}</p>
        </div>
        @if (sponsors().length) {
          <div class="sponsors">
            @for (sponsor of sponsors(); track sponsor.logoUrl) {
              <img
                [src]="sponsor.logoUrl"
                [alt]="sponsor.name"
                height="40"
                (error)="hide(sponsor)"
                data-testid="splash-sponsor"
              />
            }
          </div>
        }
      </div>
    }
  `,
  styles: `
    .splash {
      position: fixed;
      inset: 0;
      z-index: 10000;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      background: var(--er-gradient);
      color: #ffffff;
      transition: opacity 300ms ease;
    }
    .leaving {
      opacity: 0;
      pointer-events: none;
    }
    .brand {
      padding: 0 1rem;
      text-align: center;
      overflow-wrap: anywhere;
    }
    /* El nom (17 lletres) cap en una línia a partir de 320 px; amb el text gran, es parteix. */
    .name {
      margin: 1rem 0 0;
      font-size: clamp(2rem, 10vw, 3rem);
      font-weight: 800;
    }
    .tagline {
      margin: 0.25rem 0 0;
      letter-spacing: 0.25em;
      font-weight: 300;
    }
    .sponsors {
      position: absolute;
      bottom: max(1.5rem, env(safe-area-inset-bottom));
      display: flex;
      gap: 1.5rem;
    }
    @media (prefers-reduced-motion: reduce) {
      .splash {
        transition: none;
      }
    }
  `,
})
export class SplashComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  protected readonly sponsors = signal<readonly PublicSponsor[]>([]);

  protected readonly appName = APP_NAME;
  protected readonly visible = signal(true);
  protected readonly leaving = signal(false);

  ngOnInit(): void {
    setTimeout(() => this.leaving.set(true), SPLASH_MS);
    setTimeout(() => {
      this.visible.set(false);
      void this.firstScreenShown();
    }, SPLASH_MS + SPLASH_LEAVE_MS);
    void this.loadSponsors();
  }

  /** Quan la primera navegació ha acabat i la pantalla ja s'ha pintat sense l'splash: `READY_MARK`. */
  private async firstScreenShown(): Promise<void> {
    if (!this.router.navigated) {
      await firstValueFrom(this.router.events.pipe(filter((e) => e instanceof NavigationEnd)));
    }
    afterNextRender(() => markReady(), { injector: this.injector });
  }

  protected hide(sponsor: PublicSponsor): void {
    this.sponsors.update((list) => list.filter((s) => s !== sponsor));
  }

  private async loadSponsors(): Promise<void> {
    try {
      const config = await firstValueFrom(this.http.get<PublicConfig>(`${this.api}/config`));
      if (this.visible()) this.sponsors.set(config.sponsors ?? []);
    } catch {
      // Sense connexió: la pantalla de benvinguda es mostra sense logotips.
    }
  }
}
