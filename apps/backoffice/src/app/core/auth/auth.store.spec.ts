import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Role, SessionResponse } from '@e-rehab/shared';
import { authInterceptor } from './auth.interceptor';
import { AuthStore, NotProfessionalError } from './auth.store';

const session = (role: Role): SessionResponse => ({
  kind: 'session',
  accessToken: `token-${role}`,
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  user: {
    id: 'u1',
    email: 'user@example.test',
    fullName: 'Marta Riera',
    role,
    status: 'ACTIVE',
    locale: 'ca',
    emailVerified: true,
    totpEnabled: true,
  },
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Backoffice AuthStore', () => {
  let http: HttpTestingController;
  let store: AuthStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(AuthStore);
  });

  afterEach(() => http.verify());

  it('goes through the second factor before opening the session', async () => {
    const login = store.login('fisio@example.test', 'contrasenya');
    http
      .expectOne('/api/auth/login')
      .flush({ kind: 'mfa', mfaToken: 'mfa-1', enrollmentRequired: false });
    expect(await login).toEqual({ enrollmentRequired: false });
    expect(store.status()).toBe('unknown');
    expect(store.challenge()?.mfaToken).toBe('mfa-1');

    const verify = store.verifyTotp({ code: '123456' });
    const req = http.expectOne('/api/auth/totp/verify');
    expect(req.request.body).toEqual({ mfaToken: 'mfa-1', code: '123456' });
    req.flush(session('PHYSIO'));
    await verify;

    expect(store.status()).toBe('authenticated');
    expect(store.challenge()).toBeNull();
    expect(store.homeUrl()).toBe('/inici');
  });

  it('returns the recovery codes when the second factor is enabled', async () => {
    store.challenge.set({ mfaToken: 'mfa-2', enrollmentRequired: true });
    const enable = store.enableTotp('654321');
    http
      .expectOne('/api/auth/totp/enable')
      .flush({ ...session('CONTENT_EDITOR'), recoveryCodes: ['abcde-fghjk'] });
    expect(await enable).toEqual(['abcde-fghjk']);
    expect(store.user()?.role).toBe('CONTENT_EDITOR');
    expect(store.homeUrl()).toBe('/cataleg');
  });

  it('rejects patients and closes the session they just opened', async () => {
    const login = store.login('pacient@example.test', 'contrasenya');
    http.expectOne('/api/auth/login').flush(session('PATIENT'));
    await tick();
    http.expectOne('/api/auth/logout').flush(null);
    await expect(login).rejects.toBeInstanceOf(NotProfessionalError);
    expect(store.status()).toBe('anonymous');
  });
});
