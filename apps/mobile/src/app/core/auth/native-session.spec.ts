import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import type { MeResponse, SessionResponse } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { provideI18nTesting } from '../../i18n/testing';
import { LOCAL_DB_KEY } from '../../offline/device-key';
import { LocalDb } from '../../offline/local-db';
import { authInterceptor } from './auth.interceptor';
import { AuthStore } from './auth.store';
import { NativeSession, REFRESH_TOKEN_KEY } from './native-session';

/** Plataforma dels tests: `Capacitor.isNativePlatform` la llegeix d'aquí. */
const native = { value: true };
const secure = vi.hoisted(() => {
  const items = new Map<string, unknown>();
  return {
    items,
    plugin: {
      get: vi.fn(async (key: string) => items.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown) => void items.set(key, value)),
      remove: vi.fn(async (key: string) => items.delete(key)),
    },
  };
});

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { whenUnlocked: 0, whenUnlockedThisDeviceOnly: 1 },
  SecureStorage: secure.plugin,
}));

/** A l'app nativa, l'API és absoluta (sense `ER_API_URL`, la local). */
const API = 'http://localhost:3000';

const session = (token: string, refreshToken?: string): SessionResponse => ({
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
  ...(refreshToken && { refreshToken }),
});

const me = (): MeResponse => ({
  user: session('x').user,
  patient: null,
  pendingEmail: null,
  hasPassword: true,
  pendingConsents: [],
  wardsCount: 0,
});

describe('native session', () => {
  let http: HttpTestingController;

  /** Espera la petició (abans hi pot haver feina asíncrona: emmagatzematge segur, IndexedDB). */
  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 100; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthStore);
  }

  /** La sessió que l'AuthStore té a la memòria (privada). */
  const inMemory = (store: AuthStore) =>
    (store as unknown as { session: () => SessionResponse | null }).session();

  /** Inicia la sessió amb la resposta nativa (amb el refresh token al cos). */
  async function login(store: AuthStore, refreshToken = 'refresh-1'): Promise<void> {
    const done = store.login('anna@example.test', 'contrasenya-llarga');
    (await next(`${API}/auth/login`)).flush(session('access-1', refreshToken));
    (await next(`${API}/me`)).flush(me());
    await done;
  }

  beforeEach(async () => {
    native.value = true;
    vi.spyOn(Capacitor, 'isNativePlatform').mockImplementation(() => native.value);
    // Buidar el dispositiu també n'oblida la clau de les dades (ADR-076): abans de comptar les crides.
    await new LocalDb().clearAll();
    secure.items.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('identifies the native client in every API request, and only there', async () => {
    setup();
    const client = TestBed.inject(HttpClient);
    void firstValueFrom(client.get(`${API}/catalog/zones`));
    const req = http.expectOne(`${API}/catalog/zones`);
    expect(req.request.headers.get('X-Client')).toBe('native');
    expect(req.request.headers.get('X-Requested-With')).toBe('e-rehab');
    req.flush([]);
    TestBed.resetTestingModule();

    native.value = false;
    setup();
    void firstValueFrom(TestBed.inject(HttpClient).get('/api/catalog/zones'));
    const web = http.expectOne('/api/catalog/zones');
    expect(web.request.headers.has('X-Client')).toBe(false);
    web.flush([]);
  });

  it('keeps the refresh token in secure storage, never in memory', async () => {
    const store = setup();
    await login(store);
    expect(secure.plugin.set).toHaveBeenCalledWith(REFRESH_TOKEN_KEY, 'refresh-1', false, false, 1);
    expect(store.accessToken()).toBe('access-1');
    expect(inMemory(store)).not.toHaveProperty('refreshToken');
    expect(JSON.stringify(inMemory(store))).not.toContain('refresh-1');
  });

  it('restores the session with the stored token and keeps the rotated one', async () => {
    secure.items.set(REFRESH_TOKEN_KEY, 'refresh-1');
    const store = setup();
    const restored = store.restore();
    const refresh = await next(`${API}/auth/refresh`);
    expect(refresh.request.body).toEqual({ refreshToken: 'refresh-1' });
    refresh.flush(session('access-2', 'refresh-2'));
    (await next(`${API}/me`)).flush(me());
    await restored;
    expect(store.status()).toBe('authenticated');
    expect(store.accessToken()).toBe('access-2');
    expect(secure.items.get(REFRESH_TOKEN_KEY)).toBe('refresh-2');
  });

  it('is anonymous without a stored token, without asking the server', async () => {
    const store = setup();
    expect(await store.refresh()).toBe(false);
    expect(store.status()).toBe('anonymous');
    http.expectNone(`${API}/auth/refresh`);
  });

  it('forgets the token when the server rejects it', async () => {
    secure.items.set(REFRESH_TOKEN_KEY, 'revoked');
    const store = setup();
    const refreshed = store.refresh();
    (await next(`${API}/auth/refresh`)).flush(
      { code: 'SESSION_EXPIRED' },
      { status: 401, statusText: 'Unauthorized' },
    );
    expect(await refreshed).toBe(false);
    expect(store.status()).toBe('anonymous');
    expect(secure.items.has(REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('keeps the token without a connection or with the server down', async () => {
    secure.items.set(REFRESH_TOKEN_KEY, 'refresh-1');
    const store = setup();
    const offline = store.refresh();
    (await next(`${API}/auth/refresh`)).error(new ProgressEvent('error'), { status: 0 });
    expect(await offline).toBe(false);
    expect(secure.items.get(REFRESH_TOKEN_KEY)).toBe('refresh-1');

    const down = store.refresh();
    (await next(`${API}/auth/refresh`)).flush(null, {
      status: 503,
      statusText: 'Service Unavailable',
    });
    expect(await down).toBe(false);
    expect(secure.items.get(REFRESH_TOKEN_KEY)).toBe('refresh-1');
    expect(secure.plugin.remove).not.toHaveBeenCalled();
  });

  it('sends the token to log out and then removes it, with the key of the device data', async () => {
    const store = setup();
    await login(store);
    // En iniciar la sessió, el perfil es desa xifrat amb la clau del dispositiu (ADR-076).
    expect(secure.items.has(LOCAL_DB_KEY)).toBe(true);
    const loggingOut = store.logout();
    const logout = await next(`${API}/auth/logout`);
    expect(logout.request.body).toEqual({ refreshToken: 'refresh-1' });
    expect(secure.items.has(REFRESH_TOKEN_KEY)).toBe(true);
    logout.flush(null, { status: 204, statusText: 'No Content' });
    await loggingOut;
    expect(store.status()).toBe('anonymous');
    expect(secure.items.has(REFRESH_TOKEN_KEY)).toBe(false);
    expect(secure.items.has(LOCAL_DB_KEY)).toBe(false);
  });

  it('does nothing with secure storage on the web', async () => {
    native.value = false;
    setup();
    const storage = TestBed.inject(NativeSession);
    await storage.store('refresh-1');
    expect(await storage.read()).toBeNull();
    await storage.remove();
    expect(secure.plugin.set).not.toHaveBeenCalled();
    expect(secure.plugin.get).not.toHaveBeenCalled();
    expect(secure.plugin.remove).not.toHaveBeenCalled();
  });
});
