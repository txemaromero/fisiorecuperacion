import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { MeResponse } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { profileChanges } from '../profile/profile.page';
import { HELP_TUTORIALS, HelpPage } from './info.pages';
import { SettingsPage } from './settings.page';

const me = (patient: Partial<NonNullable<MeResponse['patient']>> = {}): MeResponse => ({
  user: {
    id: 'u1',
    email: 'clara@example.test',
    fullName: 'Clara Vidal',
    role: 'PATIENT',
    status: 'ACTIVE',
    locale: 'ca',
    emailVerified: true,
    totpEnabled: false,
  },
  patient: {
    birthDate: '1990-05-09',
    heightCm: 168,
    weightKg: null,
    usualSport: null,
    photoUrl: null,
    guardian: null,
    ...patient,
  },
  pendingEmail: null,
  hasPassword: true,
  pendingConsents: [],
  wardsCount: 0,
});

describe('profileChanges', () => {
  it('sends only what changed, with empty fields as null', () => {
    const form = {
      fullName: ' Clara Vidal ',
      birthDate: '1990-05-09',
      heightCm: '168',
      weightKg: '61,5',
      usualSport: '',
    };
    expect(profileChanges(form, me())).toEqual({ weightKg: 61.5 });
    expect(profileChanges({ ...form, heightCm: '', usualSport: 'Natació' }, me())).toEqual({
      heightCm: null,
      weightKg: 61.5,
      usualSport: 'Natació',
    });
    expect(profileChanges({ ...form, weightKg: '' }, me())).toEqual({});
    // Els ion-input numèrics donen números.
    expect(profileChanges({ ...form, heightCm: 175, weightKg: 70.5 }, me())).toEqual({
      heightCm: 175,
      weightKg: 70.5,
    });
  });
});

describe('SettingsPage', () => {
  function render(role: string | null) {
    TestBed.configureTestingModule({
      imports: [SettingsPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: AuthStore, useValue: { user: signal(role ? { ...me().user, role } : null) } },
      ],
    });
    const fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/config')
      .flush({
        googleClientId: null,
        links: { social: [], appStore: null, googlePlay: null, supportEmail: null, website: null },
      });
    return fixture;
  }

  const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ') ?? '';

  it('shows only the public options without a session and changes the language at once', async () => {
    const fixture = render(null);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(text(element)).toContain('Xarxes de confiança');
    expect(text(element)).toContain('Privadesa i termes legals');
    expect(text(element)).not.toContain('Els meus drets');
    expect(text(element)).toContain('Inicia sessió per gestionar el teu compte');

    const spanish = element.querySelector<HTMLInputElement>('input[value="es"]')!;
    spanish.checked = true;
    spanish.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(TestBed.inject(I18n).lang()).toBe('es');
    expect(text(element)).toContain('Redes de confianza');
    expect(text(element)).toContain('Inicia sesión para gestionar tu cuenta');
  });

  it('adds the account options for patients and guardians', async () => {
    const patient = render('PATIENT');
    await patient.whenStable();
    const element = patient.nativeElement as HTMLElement;
    expect(text(element)).toContain('Historial de lesions');
    expect(text(element)).toContain('Els meus drets (RGPD)');
    expect(text(element)).not.toContain('Els meus menors');
    TestBed.resetTestingModule();

    const guardian = render('GUARDIAN');
    await guardian.whenStable();
    expect(text(guardian.nativeElement as HTMLElement)).toContain('Els meus menors');
    expect(text(guardian.nativeElement as HTMLElement)).not.toContain('Historial de lesions');
  });
});

@Component({ template: '' })
class BlankPage {}

describe('HelpPage', () => {
  function render() {
    TestBed.configureTestingModule({
      imports: [HelpPage],
      providers: [
        provideIonicAngular(),
        provideRouter(
          ['tabs/inici', 'tabs/xat', 'tabs/tele-fisio'].map((path) => ({
            path,
            component: BlankPage,
          })),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    });
    const fixture = TestBed.createComponent(HelpPage);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/config')
      .flush({
        googleClientId: null,
        links: { social: [], appStore: null, googlePlay: null, supportEmail: null, website: null },
        sponsors: [],
      });
    return fixture;
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('shows four mini-tutorials with numbered steps and a link to each screen', async () => {
    const fixture = render();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const section = element.querySelector('[data-testid="help-tutorials"]')!;
    expect(text(section.querySelector('h2'))).toBe('Mini-tutorials');

    const tutorials = [...section.querySelectorAll('article')];
    expect(tutorials.map((t) => t.dataset['tutorial'])).toEqual([
      'session',
      'chat',
      'tele',
      'offline',
    ]);
    for (const tutorial of tutorials) {
      const title = tutorial.querySelector('h3')!;
      expect(tutorial.getAttribute('aria-labelledby')).toBe(title.id);
      const steps = tutorial.querySelectorAll('ol > li');
      expect(steps.length).toBeGreaterThanOrEqual(3);
      expect(steps.length).toBeLessThanOrEqual(5);
      // Cap clau sense traduir.
      expect(text(tutorial)).not.toContain('settings.help');
    }
    expect(text(tutorials[0]!.querySelector('h3'))).toBe('Fer la sessió d’avui i valorar-la');
    expect(text(tutorials[2])).toContain('«Demanar la tele-consulta»');
    // Els tutorials van abans de les preguntes freqüents.
    expect([...element.querySelectorAll('h2')].map((h) => text(h))[1]).toBe('Preguntes freqüents');
  });

  it('opens the related screen from each tutorial', async () => {
    const fixture = render();
    await fixture.whenStable();
    const router = TestBed.inject(Router);
    const buttons = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '[data-testid="help-tutorials"] article ion-button',
      ),
    ];
    expect(buttons.map((b) => text(b))).toEqual([
      'Anar a la sessió d’avui',
      'Obrir el xat',
      'Anar a Tele Fisio',
      'Anar a descarregar els vídeos',
    ]);
    for (const [i, button] of buttons.entries()) {
      button.click();
      await fixture.whenStable();
      expect(router.url).toBe(HELP_TUTORIALS[i]!.route);
    }
  });

  it('follows the language of the app', async () => {
    const fixture = render();
    await fixture.whenStable();
    TestBed.inject(I18n).use('es', false);
    await fixture.whenStable();
    fixture.detectChanges();
    const section = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="help-tutorials"]',
    );
    expect(text(section?.querySelector('h2'))).toBe('Minitutoriales');
    expect(text(section)).toContain('Pedir una Tele Fisio');
  });
});
