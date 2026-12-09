import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import type { LegalDocumentResponse } from '@e-rehab/shared';
import { IonButton, provideIonicAngular } from '@ionic/angular';
import { GoogleSignInService } from '../auth/google-sign-in.service';
import { provideI18nTesting } from '../i18n/testing';
import { LegalPage } from '../legal/legal.page';
import { PUSH_ENABLED } from '../notifications/push-registrar';
import { ErExternalLinkDirective } from '../ui/external-link.directive';
import { API_BASE_URL, apiBaseUrl } from './api';
import { BUILD_API_URL, BUILD_PUSH_ENABLED } from './build-env';
import { isNative, openExternal, prepareNativeChrome, purgeSavedFiles, saveFile } from './native';

/** Plataforma dels tests: `Capacitor.isNativePlatform` la llegeix d'aquí. */
const native = { value: false };
const plugins = vi.hoisted(() => ({
  browser: { open: vi.fn(async (_options: { url: string }) => undefined) },
  filesystem: {
    writeFile: vi.fn(
      async (_options: { path: string; data: string; directory: string; recursive: boolean }) => ({
        uri: 'file:///cache/exports/fisiorecuperacion.ics',
      }),
    ),
    rmdir: vi.fn(
      async (_options: { path: string; directory: string; recursive: boolean }) => undefined,
    ),
  },
  share: { share: vi.fn(async (_options: { title?: string; files?: string[] }) => ({})) },
  // Les pantalles en mode natiu fan servir `LocalDb`, que hi desa la clau de les dades (ADR-076).
  secureStorage: {
    get: vi.fn(async (_key: string) => null),
    set: vi.fn(async (_key: string, _value: unknown) => undefined),
    remove: vi.fn(async (_key: string) => true),
  },
  splash: { hide: vi.fn(async () => undefined) },
  statusBar: { setStyle: vi.fn(async (_options: { style: string }) => undefined) },
}));

vi.mock('@capacitor/browser', () => ({ Browser: plugins.browser }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: plugins.filesystem,
}));
vi.mock('@capacitor/share', () => ({ Share: plugins.share }));
vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { whenUnlocked: 0, whenUnlockedThisDeviceOnly: 1 },
  SecureStorage: plugins.secureStorage,
}));
vi.mock('@capacitor/splash-screen', () => ({ SplashScreen: plugins.splash }));
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: plugins.statusBar,
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}));

/** Deixa córrer les promeses i les importacions dinàmiques. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** jsdom no navega: s'atura qualsevol navegació que hagi quedat després dels gestors de l'app. */
function stopNavigation(event: Event): void {
  event.preventDefault();
}

beforeEach(() => {
  native.value = false;
  vi.clearAllMocks();
  vi.spyOn(Capacitor, 'isNativePlatform').mockImplementation(() => native.value);
  document.addEventListener('click', stopNavigation);
});

afterEach(() => {
  document.removeEventListener('click', stopNavigation);
  vi.restoreAllMocks();
});

describe('build environment', () => {
  it('has no API URL and no push outside the native build', () => {
    expect(BUILD_API_URL).toBeNull();
    expect(BUILD_PUSH_ENABLED).toBe(false);
    TestBed.configureTestingModule({});
    expect(TestBed.inject(PUSH_ENABLED)).toBe(false);
  });
});

describe('API base URL', () => {
  it('is the /api proxy on the web and the absolute build URL on native', () => {
    expect(apiBaseUrl(false, 'https://api.example.cat')).toBe('/api');
    expect(apiBaseUrl(true, 'https://api.example.cat/')).toBe('https://api.example.cat');
    expect(apiBaseUrl(true, 'https://example.cat/api//')).toBe('https://example.cat/api');
    expect(apiBaseUrl(true, null)).toBe('http://localhost:3000');
  });

  it('gives the token the value of the platform', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(API_BASE_URL)).toBe('/api');
    TestBed.resetTestingModule();

    native.value = true;
    expect(isNative()).toBe(true);
    TestBed.configureTestingModule({});
    expect(TestBed.inject(API_BASE_URL)).toBe('http://localhost:3000');
  });
});

describe('openExternal', () => {
  it('opens the system browser on native and a new tab on the web', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await openExternal('https://meet.example.org/abc');
    expect(open).toHaveBeenCalledWith('https://meet.example.org/abc', '_blank', 'noopener');
    expect(plugins.browser.open).not.toHaveBeenCalled();

    open.mockClear();
    native.value = true;
    await openExternal('https://meet.example.org/abc');
    expect(plugins.browser.open).toHaveBeenCalledWith({ url: 'https://meet.example.org/abc' });
    expect(open).not.toHaveBeenCalled();

    // Si el plugin falla, l'enllaç s'obre igualment.
    plugins.browser.open.mockRejectedValueOnce(new Error('not implemented'));
    await openExternal('https://meet.example.org/abc');
    expect(open).toHaveBeenCalledOnce();
  });
});

describe('saveFile', () => {
  it('downloads the file on the web', async () => {
    const createObjectURL = vi.fn(() => 'blob:fitxer');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });

    await saveFile(new Blob(['{}'], { type: 'application/json' }), 'fisiorecuperacion-dades.json');
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(clicked).toHaveLength(1);
    expect(clicked[0]!.download).toBe('fisiorecuperacion-dades.json');
    expect(clicked[0]!.href).toBe('blob:fitxer');
    expect(plugins.filesystem.writeFile).not.toHaveBeenCalled();
  });

  it('saves it to the cache and opens the share sheet on native', async () => {
    native.value = true;
    await saveFile(
      new Blob(['BEGIN:VCALENDAR'], { type: 'text/calendar' }),
      'fisiorecuperacion.ics',
    );
    expect(plugins.filesystem.writeFile).toHaveBeenCalledWith({
      path: 'exports/fisiorecuperacion.ics',
      data: btoa('BEGIN:VCALENDAR'),
      directory: 'CACHE',
      recursive: true,
    });
    expect(plugins.share.share).toHaveBeenCalledWith({
      title: 'fisiorecuperacion.ics',
      files: ['file:///cache/exports/fisiorecuperacion.ics'],
    });

    // Tancar el full de compartir no és cap error; un error de debò, sí.
    plugins.share.share.mockRejectedValueOnce(new Error('Share canceled'));
    await expect(saveFile(new Blob(['x']), 'fisiorecuperacion.ics')).resolves.toBeUndefined();
    plugins.share.share.mockRejectedValueOnce(new Error('No space left'));
    await expect(saveFile(new Blob(['x']), 'fisiorecuperacion.ics')).rejects.toThrow(
      'No space left',
    );
  });
});

describe('purgeSavedFiles', () => {
  it('deletes the shared files from the native cache, and never fails', async () => {
    await purgeSavedFiles();
    expect(plugins.filesystem.rmdir).not.toHaveBeenCalled();

    native.value = true;
    await purgeSavedFiles();
    expect(plugins.filesystem.rmdir).toHaveBeenCalledWith({
      path: 'exports',
      directory: 'CACHE',
      recursive: true,
    });

    // Si no n'hi ha cap, el plugin falla: no és cap error.
    plugins.filesystem.rmdir.mockRejectedValueOnce(new Error('Folder does not exist.'));
    await expect(purgeSavedFiles()).resolves.toBeUndefined();
  });
});

describe('prepareNativeChrome', () => {
  it('hides the native splash and uses light status bar text only on native', async () => {
    await prepareNativeChrome();
    expect(plugins.splash.hide).not.toHaveBeenCalled();
    expect(plugins.filesystem.rmdir).not.toHaveBeenCalled();

    native.value = true;
    await prepareNativeChrome();
    expect(plugins.statusBar.setStyle).toHaveBeenCalledWith({ style: 'DARK' });
    expect(plugins.splash.hide).toHaveBeenCalledOnce();
    // Els fitxers compartits l'última vegada (p. ex., l'exportació de les dades) ja no hi són.
    expect(plugins.filesystem.rmdir).toHaveBeenCalledOnce();

    // Si la barra d'estat falla, la pantalla de càrrega s'amaga igualment.
    plugins.statusBar.setStyle.mockRejectedValueOnce(new Error('unavailable'));
    await expect(prepareNativeChrome()).resolves.toBeUndefined();
    expect(plugins.splash.hide).toHaveBeenCalledTimes(2);
  });
});

@Component({
  imports: [ErExternalLinkDirective, IonButton],
  template: `
    <a id="web" erExternalLink href="https://example.org/guia" target="_blank" rel="noopener"
      >Web</a
    >
    <a id="mail" erExternalLink href="mailto:suport@example.org">Correu</a>
    <ion-button id="button" erExternalLink [href]="meeting" target="_blank">Unir-se</ion-button>
  `,
})
class LinksHost {
  readonly meeting = 'https://meet.example.org/abc';
}

describe('ErExternalLinkDirective', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [LinksHost], providers: [provideIonicAngular()] });
    const fixture = TestBed.createComponent(LinksHost);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const click = (id: string) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      // Es mira abans que `stopNavigation`, que també l'atura.
      let prevented = false;
      element.addEventListener('click', (e) => (prevented = e.defaultPrevented), { once: true });
      element.querySelector(`#${id}`)!.dispatchEvent(event);
      return prevented;
    };
    return { click };
  }

  it('does nothing on the web: the link opens in a new tab', async () => {
    const { click } = render();
    expect(click('web')).toBe(false);
    expect(click('button')).toBe(false);
    await settle();
    expect(plugins.browser.open).not.toHaveBeenCalled();
  });

  it('opens http(s) links in the system browser on native, but not mailto:', async () => {
    native.value = true;
    const { click } = render();
    expect(click('web')).toBe(true);
    expect(click('button')).toBe(true);
    expect(click('mail')).toBe(false);
    // El plugin es carrega amb `import()`: amb la cobertura activada pot trigar més d'una volta.
    await vi.waitFor(() =>
      expect(plugins.browser.open.mock.calls.map(([options]) => options.url)).toEqual([
        'https://example.org/guia',
        'https://meet.example.org/abc',
      ]),
    );
  });
});

describe('LegalPage links', () => {
  const DOC: LegalDocumentResponse = {
    id: 'd1',
    type: 'PRIVACY',
    version: '1.0',
    locale: 'ca',
    title: 'Privadesa',
    publishedAt: '2026-01-15T10:00:00Z',
    body: 'Consulta [l’autoritat](https://www.apd.cat/) o [els termes](/legal/terms).',
  };

  async function render() {
    TestBed.configureTestingModule({
      imports: [LegalPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: API_BASE_URL, useValue: '/api' },
      ],
    });
    const fixture = TestBed.createComponent(LegalPage);
    fixture.componentRef.setInput('type', 'privacy');
    fixture.detectChanges();
    await settle();
    TestBed.inject(HttpTestingController).expectOne('/api/legal/privacy/latest').flush(DOC);
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const link = (text: string) =>
      [...element.querySelectorAll<HTMLAnchorElement>('.legal-body a')].find((a) =>
        a.textContent?.includes(text),
      )!;
    return { link };
  }

  it('opens absolute links in a new tab on the web', async () => {
    const { link } = await render();
    const external = link('autoritat');
    external.click();
    expect(external.target).toBe('_blank');
    expect(external.rel).toBe('noopener noreferrer');
    const internal = link('termes');
    internal.click();
    expect(internal.target).toBe('');
  });

  it('opens them in the system browser on native', async () => {
    native.value = true;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { link } = await render();
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link('autoritat').dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    // Primer, que s'hagi obert d'alguna manera; després, que no hagi calgut la pestanya nova.
    await vi.waitFor(() =>
      expect(plugins.browser.open.mock.calls.length + open.mock.calls.length).toBe(1),
    );
    expect(open).not.toHaveBeenCalled();
    expect(plugins.browser.open).toHaveBeenCalledWith({ url: 'https://www.apd.cat/' });
  });
});

describe('Google Sign-In on native', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      google: TestBed.inject(GoogleSignInService),
      http: TestBed.inject(HttpTestingController),
    };
  }

  it('is offered on the web when the server has it configured', async () => {
    const { google, http } = setup();
    const loading = google.loadConfig();
    http.expectOne('/api/config').flush({ googleClientId: 'client.apps.googleusercontent.com' });
    await loading;
    expect(google.clientId()).toBe('client.apps.googleusercontent.com');
  });

  it('is hidden in the native app, where Google blocks embedded WebViews', async () => {
    native.value = true;
    const { google, http } = setup();
    await google.loadConfig();
    http.expectNone(() => true);
    expect(google.clientId()).toBeNull();
  });
});
