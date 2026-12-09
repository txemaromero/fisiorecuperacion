import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type Routes } from '@angular/router';
import {
  ANALYTICS_MAX_COUNT,
  ANALYTICS_MAX_VISITS,
  type AuthUser,
  type ConsentsResponse,
  type ScreenVisitInput,
} from '@e-rehab/shared';
import { type AuthStatus, AuthStore } from '../core/auth/auth.store';
import { NetworkStatus } from '../offline/network-status';
import { AnalyticsConsent } from './analytics-consent';
import {
  ANALYTICS_FLUSH_EVERY_MS,
  ANALYTICS_STORAGE_KEY,
  type AnalyticsBuffer,
  AnalyticsTracker,
  addVisit,
  parseBuffer,
  pruneVisits,
  screenTemplate,
  subtractVisits,
} from './analytics-tracker';

@Component({ template: '' })
class BlankPage {}

const routes: Routes = [
  { path: 'login', component: BlankPage },
  { path: 'sessio/:id', component: BlankPage },
  { path: 'sessio/:id/valoracio', component: BlankPage },
  {
    path: 'tabs',
    children: [
      {
        path: '',
        children: [
          { path: 'inici', component: BlankPage },
          {
            path: 'exercicis',
            children: [
              { path: '', component: BlankPage },
              { path: 'zona/:slug', component: BlankPage },
            ],
          },
        ],
      },
    ],
  },
];

const SESSION_ID = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
// 23:30 a Madrid del 28 de novembre (UTC+1): el dia local encara no ha canviat.
const NOW = new Date('2026-11-28T22:30:00.000Z');

const user = (id: string, role: AuthUser['role'] = 'PATIENT'): AuthUser => ({
  id,
  email: `${id}@example.test`,
  fullName: 'Anna Puig',
  role,
  status: 'ACTIVE',
  locale: 'ca',
  emailVerified: true,
  totpEnabled: false,
});

const consents = (granted: boolean): ConsentsResponse => ({
  consents: [
    {
      type: 'HEALTH_DATA',
      required: true,
      granted: true,
      version: '1.0',
      updatedAt: null,
      outdated: false,
    },
    {
      type: 'ANALYTICS',
      required: false,
      granted,
      version: granted ? '1.0' : null,
      updatedAt: null,
      outdated: false,
    },
  ],
  pending: [],
});

const visit = (screen: string, day: string, count = 1): ScreenVisitInput => ({
  screen,
  day,
  count,
});

/** Espera que el codi asíncron (promeses, respostes) acabi. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const stored = (): AnalyticsBuffer | null =>
  parseBuffer(localStorage.getItem(ANALYTICS_STORAGE_KEY));

describe('analytics helpers', () => {
  it('builds the route template, keeping the parameters and never the real values', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const router = TestBed.inject(Router);
    const template = async (url: string) => {
      await router.navigateByUrl(url);
      return screenTemplate(router.routerState.snapshot.root);
    };
    expect(await template(`/sessio/${SESSION_ID}`)).toBe('/sessio/:id');
    expect(await template(`/sessio/${SESSION_ID}/valoracio`)).toBe('/sessio/:id/valoracio');
    expect(await template('/tabs/inici?email=anna@example.test')).toBe('/tabs/inici');
    expect(await template('/tabs/exercicis')).toBe('/tabs/exercicis');
    expect(await template('/tabs/exercicis/zona/genoll')).toBe('/tabs/exercicis/zona/:slug');
  });

  it('adds up the visits per day and screen, within the batch limits', () => {
    let visits = addVisit([], '/tabs/inici', '2026-11-28');
    visits = addVisit(visits, '/tabs/inici', '2026-11-28');
    visits = addVisit(visits, '/sessio/:id', '2026-11-28');
    visits = addVisit(visits, '/tabs/inici', '2026-11-29');
    expect(visits).toEqual([
      visit('/tabs/inici', '2026-11-28', 2),
      visit('/sessio/:id', '2026-11-28'),
      visit('/tabs/inici', '2026-11-29'),
    ]);

    expect(
      addVisit(
        [visit('/tabs/inici', '2026-11-28', ANALYTICS_MAX_COUNT)],
        '/tabs/inici',
        '2026-11-28',
      ),
    ).toEqual([visit('/tabs/inici', '2026-11-28', ANALYTICS_MAX_COUNT)]);

    const full = Array.from({ length: ANALYTICS_MAX_VISITS }, (_, i) =>
      visit(`/pantalla/p${i}`, i < 50 ? '2026-11-27' : '2026-11-28'),
    );
    const capped = addVisit(full, '/tabs/xat', '2026-11-29');
    expect(capped).toHaveLength(ANALYTICS_MAX_VISITS);
    expect(capped.at(-1)).toEqual(visit('/tabs/xat', '2026-11-29'));
    expect(capped.filter((v) => v.day === '2026-11-27')).toHaveLength(49);
  });

  it('drops the days the server no longer accepts and subtracts what was sent', () => {
    expect(
      pruneVisits(
        [
          visit('/tabs/inici', '2026-11-20'),
          visit('/tabs/inici', '2026-11-21'),
          visit('/tabs/inici', '2026-11-28'),
          visit('/tabs/inici', '2026-11-29'),
        ],
        '2026-11-28',
      ).map((v) => v.day),
    ).toEqual(['2026-11-21', '2026-11-28']);

    expect(
      subtractVisits(
        [visit('/tabs/inici', '2026-11-28', 3), visit('/tabs/xat', '2026-11-28', 1)],
        [visit('/tabs/inici', '2026-11-28', 2), visit('/tabs/xat', '2026-11-28', 1)],
      ),
    ).toEqual([visit('/tabs/inici', '2026-11-28', 1)]);
  });

  it('ignores a corrupt or tampered buffer', () => {
    expect(parseBuffer(null)).toBeNull();
    expect(parseBuffer('{no és json')).toBeNull();
    expect(parseBuffer(JSON.stringify({ visits: [] }))).toBeNull();
    expect(
      parseBuffer(
        JSON.stringify({
          user: 'u1',
          visits: [
            visit('/tabs/inici', '2026-11-28', 2),
            visit(`/sessio/${SESSION_ID}`, '2026-11-28'),
            visit('/tabs/xat', '28/11/2026'),
            visit('/tabs/xat', '2026-11-28', 0),
            { screen: '/tabs/xat', day: '2026-11-28', count: '3' },
          ],
        }),
      ),
    ).toEqual({ user: 'u1', visits: [visit('/tabs/inici', '2026-11-28', 2)] });
  });
});

describe('AnalyticsTracker', () => {
  let http: HttpTestingController;
  let router: Router;
  let logoutHooks: (() => Promise<void> | void)[];
  const auth = {
    user: signal<AuthUser | null>(null),
    offline: signal(false),
    status: signal<AuthStatus>('unknown'),
    onLogout: (hook: () => Promise<void> | void) => logoutHooks.push(hook),
  };
  const network = { deviceOnline: signal(true) };

  function setup(): AnalyticsTracker {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthStore, useValue: auth },
        { provide: NetworkStatus, useValue: network },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    const tracker = TestBed.inject(AnalyticsTracker);
    TestBed.tick();
    return tracker;
  }

  function login(id = 'u1', role: AuthUser['role'] = 'PATIENT'): void {
    auth.user.set(user(id, role));
    auth.status.set('authenticated');
    TestBed.tick();
  }

  /** Inicia la sessió i respon el consentiment ANALYTICS. */
  async function loginWithConsent(granted: boolean, id = 'u1'): Promise<void> {
    login(id);
    http.expectOne('/api/me/consents').flush(consents(granted));
    await settle();
  }

  async function open(url: string): Promise<void> {
    expect(await router.navigateByUrl(url)).toBe(true);
  }

  function hide(): void {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }

  /** Espera la petició (abans hi pot haver feina asíncrona). */
  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 50; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await settle();
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  beforeEach(() => {
    localStorage.clear();
    logoutHooks = [];
    auth.user.set(null);
    auth.offline.set(false);
    auth.status.set('unknown');
    network.deviceOnline.set(true);
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    localStorage.clear();
  });

  it('counts route templates per local day only with the ANALYTICS consent', async () => {
    setup();
    await loginWithConsent(true);
    await open(`/sessio/${SESSION_ID}`);
    await open('/tabs/inici');
    await open(`/sessio/${SESSION_ID}`);
    // A Madrid ja és 29 de novembre.
    vi.setSystemTime(new Date('2026-11-28T23:30:00.000Z'));
    await open('/tabs/inici');

    expect(stored()).toEqual({
      user: 'u1',
      visits: [
        visit('/sessio/:id', '2026-11-28', 2),
        visit('/tabs/inici', '2026-11-28'),
        visit('/tabs/inici', '2026-11-29'),
      ],
    });
    expect(localStorage.getItem(ANALYTICS_STORAGE_KEY)).not.toContain(SESSION_ID);
  });

  it('does not track anonymous people, professionals or anyone without the consent', async () => {
    setup();
    auth.status.set('anonymous');
    TestBed.tick();
    await open('/login');
    await open('/tabs/inici');
    expect(stored()).toBeNull();

    login('physio', 'PHYSIO');
    await open('/tabs/exercicis');
    expect(stored()).toBeNull();

    auth.user.set(null);
    TestBed.tick();
    await loginWithConsent(false);
    await open('/tabs/inici');
    hide();
    await settle();
    expect(stored()).toBeNull();
    http.expectNone('/api/me/analytics');
  });

  it('counts the screen opened while the session was being restored', async () => {
    setup();
    await open('/tabs/inici');
    await loginWithConsent(true);
    expect(stored()?.visits).toEqual([visit('/tabs/inici', '2026-11-28')]);
    // En iniciar la sessió s'envia el que hi hagi pendent.
    const batch = await next('/api/me/analytics');
    expect(batch.request.body).toEqual({ visits: [visit('/tabs/inici', '2026-11-28')] });
    batch.flush({ accepted: 1 });
    await settle();
    expect(stored()?.visits).toEqual([]);
  });

  it('does not count the screen opened before the session turned out to be anonymous', async () => {
    setup();
    await open('/login');
    auth.status.set('anonymous');
    TestBed.tick();
    await loginWithConsent(true);
    expect(stored()).toEqual({ user: 'u1', visits: [] });
  });

  it('sends the batch when the app goes to the background and every 5 minutes, and keeps it if it fails', async () => {
    setup();
    await loginWithConsent(true);
    await open('/tabs/inici');
    await open(`/sessio/${SESSION_ID}/valoracio`);
    await open('/tabs/inici');

    hide();
    const first = await next('/api/me/analytics');
    expect(first.request.method).toBe('POST');
    expect(first.request.body).toEqual({
      visits: [visit('/tabs/inici', '2026-11-28', 2), visit('/sessio/:id/valoracio', '2026-11-28')],
    });
    first.error(new ProgressEvent('error'));
    await settle();
    expect(stored()?.visits).toHaveLength(2);

    vi.advanceTimersByTime(ANALYTICS_FLUSH_EVERY_MS);
    const second = await next('/api/me/analytics');
    expect(second.request.body).toEqual(first.request.body);
    second.flush({ message: 'error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(stored()?.visits).toHaveLength(2);

    vi.advanceTimersByTime(ANALYTICS_FLUSH_EVERY_MS);
    const third = await next('/api/me/analytics');
    // Una visita mentre s'envia: es queda per al lot següent.
    await open(`/sessio/${SESSION_ID}/valoracio`);
    third.flush({ accepted: 2 });
    await settle();
    expect(stored()).toEqual({
      user: 'u1',
      visits: [visit('/sessio/:id/valoracio', '2026-11-28')],
    });
  });

  it('sends what was pending from before on login and skips the timer without visits', async () => {
    localStorage.setItem(
      ANALYTICS_STORAGE_KEY,
      JSON.stringify({ user: 'u1', visits: [visit('/tabs/xat', '2026-11-27', 3)] }),
    );
    setup();
    await loginWithConsent(true);
    const pending = await next('/api/me/analytics');
    expect(pending.request.body).toEqual({ visits: [visit('/tabs/xat', '2026-11-27', 3)] });
    pending.flush({ accepted: 1 });
    await settle();
    expect(stored()?.visits).toEqual([]);

    vi.advanceTimersByTime(ANALYTICS_FLUSH_EVERY_MS);
    await settle();
    http.expectNone('/api/me/analytics');
  });

  it('discards a batch the server rejects instead of retrying it forever', async () => {
    setup();
    await loginWithConsent(true);
    await open('/tabs/inici');
    hide();
    (await next('/api/me/analytics')).flush(
      { statusCode: 400, code: 'VALIDATION_ERROR', message: 'invalid' },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(stored()).toEqual({ user: 'u1', visits: [] });
  });

  it('keeps counting without a connection (and after a reload) and sends it when back online', async () => {
    localStorage.setItem(
      ANALYTICS_STORAGE_KEY,
      JSON.stringify({ user: 'u1', visits: [visit('/tabs/inici', '2026-11-28')] }),
    );
    // Sessió recuperada del dispositiu, sense token.
    auth.offline.set(true);
    setup();
    login();
    await open('/tabs/inici');
    hide();
    await settle();
    http.expectNone('/api/me/consents');
    http.expectNone('/api/me/analytics');
    expect(stored()?.visits).toEqual([visit('/tabs/inici', '2026-11-28', 2)]);

    auth.offline.set(false);
    TestBed.tick();
    http.expectOne('/api/me/consents').flush(consents(true));
    const batch = await next('/api/me/analytics');
    expect(batch.request.body).toEqual({ visits: [visit('/tabs/inici', '2026-11-28', 2)] });
    batch.flush({ accepted: 1 });
    await settle();
  });

  it('drops the buffer when the consent is revoked', async () => {
    setup();
    await loginWithConsent(true);
    await open('/tabs/inici');
    expect(stored()?.visits).toHaveLength(1);

    // «Els meus drets»: AccountApi informa de la resposta de `/me/consents`.
    TestBed.inject(AnalyticsConsent).report(consents(false));
    expect(localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBeNull();
    await open('/tabs/exercicis');
    hide();
    await settle();
    expect(stored()).toBeNull();
    http.expectNone('/api/me/analytics');

    // Si el torna a donar, es torna a comptar des de zero.
    TestBed.inject(AnalyticsConsent).report(consents(true));
    await open('/tabs/inici');
    expect(stored()).toEqual({ user: 'u1', visits: [visit('/tabs/inici', '2026-11-28')] });
  });

  it('tries to send the buffer on logout and then drops it', async () => {
    setup();
    await loginWithConsent(true);
    await open('/tabs/inici');

    const loggingOut = Promise.all(logoutHooks.map((hook) => hook()));
    (await next('/api/me/analytics')).flush({ accepted: 1 });
    await loggingOut;
    expect(localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBeNull();

    auth.user.set(null);
    auth.status.set('anonymous');
    TestBed.tick();
    await open('/login');
    expect(stored()).toBeNull();
  });

  it('drops the visits of another person who used the device', async () => {
    localStorage.setItem(
      ANALYTICS_STORAGE_KEY,
      JSON.stringify({ user: 'u1', visits: [visit('/tabs/inici', '2026-11-28', 4)] }),
    );
    setup();
    login('u2');
    expect(localStorage.getItem(ANALYTICS_STORAGE_KEY)).toBeNull();
    http.expectOne('/api/me/consents').flush(consents(true));
    await settle();
    await open('/tabs/inici');
    expect(stored()).toEqual({ user: 'u2', visits: [visit('/tabs/inici', '2026-11-28')] });
  });

  it('never breaks navigation, even without storage', async () => {
    setup();
    await loginWithConsent(true);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      await open('/tabs/inici');
      await open(`/sessio/${SESSION_ID}`);
    } finally {
      setItem.mockRestore();
    }
  });
});
