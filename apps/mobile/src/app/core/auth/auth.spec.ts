import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { MeResponse, SessionResponse } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { provideI18nTesting } from '../../i18n/testing';
import { LocalDb } from '../../offline/local-db';
import { NetworkStatus } from '../../offline/network-status';
import { authInterceptor } from './auth.interceptor';
import { AuthStore } from './auth.store';

const session = (token: string): SessionResponse => ({
  kind: 'session',
  accessToken: token,
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  user: {
    id: 'u1',
    email: 'anna@example.test',
    fullName: 'Anna Puig',
    role: 'PATIENT',
    status: 'ACTIVE',
    locale: 'ca',
    emailVerified: true,
    totpEnabled: false,
  },
});

const me = (pending: MeResponse['pendingConsents'] = []): MeResponse => ({
  user: session('x').user,
  patient: null,
  pendingEmail: null,
  hasPassword: true,
  pendingConsents: pending,
  wardsCount: 0,
});

/** Espera que el codi asíncron arribi a fer la petició següent. */
const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('AuthStore and authInterceptor', () => {
  let http: HttpTestingController;
  let store: AuthStore;
  let client: HttpClient;

  /** Espera la petició (abans hi pot haver feina asíncrona, p. ex., amb IndexedDB). */
  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 100; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  beforeEach(async () => {
    await new LocalDb().clearAll();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(AuthStore);
    client = TestBed.inject(HttpClient);
  });

  afterEach(() => http.verify());

  it('logs in, loads /me and exposes the pending consents', async () => {
    const result = store.login('anna@example.test', 'contrasenya-llarga');
    const login = http.expectOne('/api/auth/login');
    expect(login.request.headers.get('X-Requested-With')).toBe('e-rehab');
    expect(login.request.headers.has('Authorization')).toBe(false);
    login.flush(session('token-1'));
    const meReq = await next('/api/me');
    expect(meReq.request.headers.get('Authorization')).toBe('Bearer token-1');
    meReq.flush(me(['TERMS']));
    await result;

    expect(store.status()).toBe('authenticated');
    expect(store.user()?.fullName).toBe('Anna Puig');
    expect(store.pendingConsents()).toEqual(['TERMS']);
  });

  it('shares a single refresh between concurrent callers', async () => {
    const a = store.refresh();
    const b = store.refresh();
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    (await next('/api/me')).flush(me());
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(store.accessToken()).toBe('token-2');
  });

  it('becomes anonymous when there is no session to restore', async () => {
    const restored = store.restore();
    http
      .expectOne('/api/auth/refresh')
      .flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });
    await restored;
    expect(store.status()).toBe('anonymous');
    // Només es restaura una vegada.
    await store.restore();
  });

  it('retries once when another tab has just rotated the cookie', async () => {
    const refreshed = store.refresh();
    http
      .expectOne('/api/auth/refresh')
      .flush(
        { code: 'SESSION_EXPIRED', details: { retry: true } },
        { status: 401, statusText: 'Unauthorized' },
      );
    await new Promise((resolve) => setTimeout(resolve, 350));
    http.expectOne('/api/auth/refresh').flush(session('token-3'));
    (await next('/api/me')).flush(me());
    expect(await refreshed).toBe(true);
    expect(store.accessToken()).toBe('token-3');
  });

  it('refreshes the session on a 401 and retries the request once', async () => {
    const login = store.login('anna@example.test', 'x');
    http.expectOne('/api/auth/login').flush(session('old'));
    (await next('/api/me')).flush(me());
    await login;

    const response = firstValueFrom(client.get<{ ok: boolean }>('/api/me/consents'));
    const first = http.expectOne('/api/me/consents');
    expect(first.request.headers.get('Authorization')).toBe('Bearer old');
    first.flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });

    http.expectOne('/api/auth/refresh').flush(session('new'));
    (await next('/api/me')).flush(me());

    const retry = await next('/api/me/consents');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({ ok: true });
    expect(await response).toEqual({ ok: true });
  });

  it('keeps an offline session with the saved profile and renews it when the network is back', async () => {
    // Una sessió anterior va desar el perfil al dispositiu.
    const login = store.login('anna@example.test', 'x');
    http.expectOne('/api/auth/login').flush(session('t1'));
    (await next('/api/me')).flush(me());
    await login;
    store.clear();

    // Sense xarxa en arrencar: no es perd la sessió.
    const network = TestBed.inject(NetworkStatus);
    network.reportFailure();
    const refreshed = store.refresh();
    http.expectOne('/api/auth/refresh').error(new ProgressEvent('error'), { status: 0 });
    expect(await refreshed).toBe(false);
    expect(store.status()).toBe('authenticated');
    expect(store.offline()).toBe(true);
    expect(store.user()?.fullName).toBe('Anna Puig');
    expect(store.accessToken()).toBeNull();

    // Torna la xarxa: es renova sola.
    network.reportSuccess();
    TestBed.tick();
    (await next('/api/auth/refresh')).flush(session('t2'));
    (await next('/api/me')).flush(me());
    await flushMicrotasks();
    expect(store.offline()).toBe(false);
    expect(store.accessToken()).toBe('t2');
  });

  it('logs out without a saved profile when there was none', async () => {
    const refreshed = store.refresh();
    http.expectOne('/api/auth/refresh').error(new ProgressEvent('error'), { status: 0 });
    expect(await refreshed).toBe(false);
    expect(store.status()).toBe('anonymous');
  });

  it('leaves requests to other origins untouched', () => {
    void firstValueFrom(client.get('https://example.org/data'));
    const req = http.expectOne('https://example.org/data');
    expect(req.request.headers.has('X-Requested-With')).toBe(false);
    expect(req.request.withCredentials).toBe(false);
    req.flush({});
  });
});
