import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import {
  ANALYTICS_MAX_AGE_DAYS,
  ANALYTICS_MAX_COUNT,
  ANALYTICS_MAX_VISITS,
  type AnalyticsAccepted,
  type AnalyticsBatch,
  type ConsentsResponse,
  isAnonymousScreen,
  Role,
  type ScreenVisitInput,
} from '@e-rehab/shared';
import { filter, firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { type AuthStatus, AuthStore } from '../core/auth/auth.store';
import { NetworkStatus } from '../offline/network-status';
import { addDays, todayLocal } from '../ui/calendar/calendar-dates';
import { AnalyticsConsent, analyticsGranted } from './analytics-consent';

/** Visites pendents d'enviar, al `localStorage` (sobreviuen a una recàrrega de la app). */
export const ANALYTICS_STORAGE_KEY = 'er.analytics.pending';
/** Cada quant s'envien les visites pendents (i també quan la app passa a segon pla). */
export const ANALYTICS_FLUSH_EVERY_MS = 5 * 60_000;

const TRACKED_ROLES: readonly string[] = [Role.PATIENT, Role.GUARDIAN];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Errors temporals: el lot es torna a enviar més tard. */
const RETRYABLE = [401, 408, 429];

/** El servidor ha rebutjat el lot (4xx): tornar-lo a enviar no serviria de res. */
const rejected = (error: unknown) =>
  error instanceof HttpErrorResponse &&
  error.status >= 400 &&
  error.status < 500 &&
  !RETRYABLE.includes(error.status);

/**
 * Visites pendents d'una persona. Només n'hi ha mentre té el consentiment `ANALYTICS` donat: que hi
 * siguin és l'últim estat conegut del consentiment (serveix per comptar sense connexió).
 */
export interface AnalyticsBuffer {
  user: string;
  visits: ScreenVisitInput[];
}

// ---------------------------------------------------------------------------
// Funcions pures (es proven soles)
// ---------------------------------------------------------------------------

/**
 * Plantilla de la ruta activa: el `path` de la configuració de cada nivell (`/sessio/:id`), mai la URL
 * real, que pot dur identificadors o paràmetres de consulta.
 */
export function screenTemplate(root: ActivatedRouteSnapshot): string {
  const paths: string[] = [];
  for (let route: ActivatedRouteSnapshot | null = root; route; route = route.firstChild) {
    const path = route.routeConfig?.path;
    if (path) paths.push(path);
  }
  return `/${paths.join('/')}`;
}

/** Fora les visites que el servidor ja no accepta (de fa més d'`ANALYTICS_MAX_AGE_DAYS` dies o futures). */
export function pruneVisits(
  visits: readonly ScreenVisitInput[],
  today: string,
): ScreenVisitInput[] {
  const oldest = addDays(today, -ANALYTICS_MAX_AGE_DAYS);
  return visits.filter((visit) => visit.day >= oldest && visit.day <= today);
}

/**
 * Suma una visita, agrupada per dia i pantalla. Amb els límits del lot: com a molt
 * `ANALYTICS_MAX_COUNT` per pantalla i dia, i `ANALYTICS_MAX_VISITS` files (si n'hi ha més, fora les
 * dels dies més antics).
 */
export function addVisit(
  visits: readonly ScreenVisitInput[],
  screen: string,
  day: string,
): ScreenVisitInput[] {
  const index = visits.findIndex((visit) => visit.screen === screen && visit.day === day);
  if (index >= 0) {
    return visits.map((visit, i) =>
      i === index ? { ...visit, count: Math.min(visit.count + 1, ANALYTICS_MAX_COUNT) } : visit,
    );
  }
  const next = [...visits, { screen, day, count: 1 }];
  if (next.length <= ANALYTICS_MAX_VISITS) return next;
  return next.sort((a, b) => a.day.localeCompare(b.day)).slice(-ANALYTICS_MAX_VISITS);
}

/** Després d'enviar un lot: es resten les visites enviades i es conserven les comptades mentrestant. */
export function subtractVisits(
  visits: readonly ScreenVisitInput[],
  sent: readonly ScreenVisitInput[],
): ScreenVisitInput[] {
  return visits
    .map((visit) => {
      const done = sent.find((s) => s.screen === visit.screen && s.day === visit.day);
      return done ? { ...visit, count: visit.count - done.count } : visit;
    })
    .filter((visit) => visit.count > 0);
}

const isVisit = (value: unknown): value is ScreenVisitInput => {
  const visit = value as Partial<ScreenVisitInput> | null;
  return (
    typeof visit?.screen === 'string' &&
    isAnonymousScreen(visit.screen) &&
    typeof visit.day === 'string' &&
    DAY.test(visit.day) &&
    Number.isInteger(visit.count) &&
    visit.count! >= 1 &&
    visit.count! <= ANALYTICS_MAX_COUNT
  );
};

/** Llegeix el que hi ha desat; qualsevol cosa estranya es descarta. */
export function parseBuffer(raw: string | null): AnalyticsBuffer | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<AnalyticsBuffer> | null;
    if (typeof value?.user !== 'string' || !Array.isArray(value.visits)) return null;
    return {
      user: value.user,
      visits: value.visits.filter(isVisit).slice(0, ANALYTICS_MAX_VISITS),
    };
  } catch {
    return null;
  }
}

function loadBuffer(): AnalyticsBuffer | null {
  try {
    return parseBuffer(localStorage.getItem(ANALYTICS_STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveBuffer(buffer: AnalyticsBuffer | null): void {
  try {
    if (buffer) localStorage.setItem(ANALYTICS_STORAGE_KEY, JSON.stringify(buffer));
    else localStorage.removeItem(ANALYTICS_STORAGE_KEY);
  } catch {
    // Sense emmagatzematge (navegació privada, espai ple): el que hi ha en memòria continua valent.
  }
}

// ---------------------------------------------------------------------------
// Comptador
// ---------------------------------------------------------------------------

/**
 * Analítica pròpia i mínima (ADR-073): quantes vegades s'obre cada pantalla cada dia
 * (hora de Madrid). Només es compta d'un pacient o d'un tutor amb sessió i amb el consentiment
 * `ANALYTICS` donat, i només la plantilla de la ruta (`/sessio/:id`). Les visites s'agrupen al dispositiu
 * i s'envien cada 5 minuts i quan la app passa a segon pla; si no hi ha connexió, es tornen a provar
 * més tard. Res d'això pot fer fallar la navegació ni mostrar cap error.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsTracker {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly network = inject(NetworkStatus);

  /** Pacient o tutor amb sessió (també la recuperada sense connexió). */
  private readonly person = computed(() => {
    const user = this.auth.user();
    return user && TRACKED_ROLES.includes(user.role) ? user.id : null;
  });

  private buffer = loadBuffer();
  /** Persona a qui corresponen `granted` i `checked`. */
  private current: string | null = null;
  /** Consentiment `ANALYTICS` de `current`: `null` mentre no se sap. */
  private granted: boolean | null = null;
  /** S'ha llegit el consentiment al servidor durant aquesta sessió. */
  private checked = false;
  /** Pantalla oberta abans de saber si es podia comptar (p. ex., en arrencar, mentre es recupera la sessió). */
  private uncounted: string | null = null;
  private checking: Promise<void> | null = null;
  private flushing: Promise<void> | null = null;

  constructor() {
    effect(() => {
      const person = this.person();
      const connected = person !== null && !this.auth.offline();
      const status = this.auth.status();
      untracked(() => this.safely(() => this.sessionChanged(person, connected, status)));
    });
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.safely(() => this.visit()));
    // Canvis des de «Els meus drets» (o qualsevol altra lectura de `/me/consents`).
    inject(AnalyticsConsent)
      .changes.pipe(takeUntilDestroyed())
      .subscribe((granted) => this.safely(() => this.applyConsent(granted)));
    this.auth.onLogout(() => this.loggingOut());

    const timer = setInterval(() => void this.flush(), ANALYTICS_FLUSH_EVERY_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void this.flush();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    });
  }

  /** Envia les visites pendents. Si falla (sense connexió), es conserven per al proper intent. */
  flush(): Promise<void> {
    this.flushing ??= this.send()
      .catch(() => undefined)
      .finally(() => (this.flushing = null));
    return this.flushing;
  }

  private sessionChanged(person: string | null, connected: boolean, status: AuthStatus): void {
    if (person !== this.current) {
      this.current = person;
      this.granted = null;
      this.checked = false;
      if (person && this.buffer) {
        // Un altre usuari al mateix dispositiu: fora les visites de l'anterior (ADR-045).
        if (this.buffer.user !== person) this.setBuffer(null);
        // Hi ha visites desades d'aquesta persona: tenia el consentiment donat.
        else this.granted = true;
      }
    }
    if (!person) {
      // Sense sessió (o un professional): no es compta res.
      if (status !== 'unknown') this.uncounted = null;
      return;
    }
    if (this.granted) this.countUncounted();
    if (connected && !this.checked) void this.checkConsent();
  }

  private visit(): void {
    this.uncounted = null;
    const screen = screenTemplate(this.router.routerState.snapshot.root);
    if (!isAnonymousScreen(screen)) return;
    const person = this.person();
    const pending =
      this.auth.status() === 'unknown' ||
      (person !== null && (person !== this.current || this.granted === null));
    if (pending) {
      // Encara no se sap si es pot comptar: es decidirà quan se sàpiga.
      this.uncounted = screen;
      return;
    }
    if (person && this.granted) this.count(screen);
  }

  private applyConsent(granted: boolean): void {
    const person = this.current;
    if (!person) return;
    this.checked = true;
    if (!granted) {
      // Revocat (o mai donat): fora les visites pendents. El servidor ja esborra les que tenia.
      this.granted = false;
      this.uncounted = null;
      this.setBuffer(null);
      return;
    }
    this.granted = true;
    if (this.buffer?.user !== person) this.setBuffer({ user: person, visits: [] });
    this.countUncounted();
    // En iniciar la sessió s'envia el que hagi quedat pendent.
    void this.flush();
  }

  private checkConsent(): Promise<void> {
    this.checking ??= (async () => {
      const person = this.current;
      try {
        const response = await firstValueFrom(
          this.http.get<ConsentsResponse>(`${this.api}/me/consents`),
        );
        if (person === this.current) this.applyConsent(analyticsGranted(response));
      } catch {
        // Sense connexió: es manté l'últim estat conegut i es torna a provar en el proper enviament.
      } finally {
        this.checking = null;
      }
    })();
    return this.checking;
  }

  private async send(): Promise<void> {
    const person = this.current;
    if (!person || this.auth.offline() || !this.network.deviceOnline()) return;
    if (!this.checked) await this.checkConsent();
    const buffer = this.buffer;
    if (this.granted !== true || !buffer || buffer.user !== person) return;
    const visits = pruneVisits(buffer.visits, todayLocal());
    if (visits.length === 0) {
      if (buffer.visits.length > 0) this.setBuffer({ user: person, visits });
      return;
    }
    const body: AnalyticsBatch = { visits };
    try {
      // `keepalive`: l'enviament continua encara que la app es tanqui just després de passar a segon pla.
      await firstValueFrom(
        this.http.post<AnalyticsAccepted>(`${this.api}/me/analytics`, body, { keepalive: true }),
      );
    } catch (error) {
      // Sense connexió o error del servidor: es torna a provar. Si el servidor rebutja el lot, es descarta.
      if (!rejected(error)) throw error;
    }
    const latest = this.buffer;
    if (latest?.user === person) {
      this.setBuffer({ user: person, visits: subtractVisits(latest.visits, visits) });
    }
  }

  /** En tancar la sessió: s'intenta enviar el que queda (encara hi ha token) i després s'esborra. */
  private async loggingOut(): Promise<void> {
    await this.flush();
    this.granted = null;
    this.uncounted = null;
    this.setBuffer(null);
  }

  private count(screen: string): void {
    const buffer = this.buffer;
    if (!buffer || buffer.user !== this.current) return;
    const today = todayLocal();
    this.setBuffer({
      user: buffer.user,
      visits: addVisit(pruneVisits(buffer.visits, today), screen, today),
    });
  }

  private countUncounted(): void {
    const screen = this.uncounted;
    this.uncounted = null;
    if (screen) this.count(screen);
  }

  private setBuffer(buffer: AnalyticsBuffer | null): void {
    this.buffer = buffer;
    saveBuffer(buffer);
  }

  /** L'analítica mai no pot fer fallar la app. */
  private safely(action: () => void): void {
    try {
      action();
    } catch {
      // Es perd, com a molt, una visita.
    }
  }
}
