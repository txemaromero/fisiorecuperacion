import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { API_BASE_URL } from '../core/api';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { isMinorBirthDate, RegisterPage } from './register.page';

describe('isMinorBirthDate', () => {
  const now = new Date('2026-11-19T12:00:00Z');

  it('detects under-16s from the birth date', () => {
    expect(isMinorBirthDate('2012-01-01', now)).toBe(true);
    expect(isMinorBirthDate('2010-11-20', now)).toBe(true);
    expect(isMinorBirthDate('2010-11-19', now)).toBe(false);
    expect(isMinorBirthDate('1985-05-05', now)).toBe(false);
    expect(isMinorBirthDate('', now)).toBe(false);
    expect(isMinorBirthDate('19-11-2010', now)).toBe(false);
  });
});

describe('RegisterPage', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(RegisterPage);
    await fixture.whenStable();
    return fixture;
  }

  it("asks for the guardian's email only for under-16s", async () => {
    const fixture = await render();
    const page = fixture.componentInstance;
    const element = fixture.nativeElement as HTMLElement;
    const { form } = page;

    expect(element.querySelector('[data-testid="minor-notice"]')).toBeNull();

    form.controls.birthDate.setValue(`${new Date().getUTCFullYear() - 14}-06-01`);
    await fixture.whenStable();
    expect(page.minor()).toBe(true);
    expect(element.querySelector('[data-testid="minor-notice"]')).not.toBeNull();
    expect(element.textContent).toContain('Email de la mare, el pare o el tutor');

    form.controls.birthDate.setValue('1985-05-05');
    await fixture.whenStable();
    expect(page.minor()).toBe(false);
    expect(element.querySelector('[data-testid="minor-notice"]')).toBeNull();
  });

  it('does not move to the consents step with missing data', async () => {
    const fixture = await render();
    fixture.componentInstance.next();
    await fixture.whenStable();
    expect(fixture.componentInstance.step()).toBe('data');
    const alert = (fixture.nativeElement as HTMLElement).querySelector('ion-note[role="alert"]');
    expect(alert?.textContent).toContain('Revisa el nom, l’email i la data de naixement.');
  });

  it('shows the texts in the chosen language', async () => {
    const fixture = await render();
    TestBed.inject(I18n).use('es', false);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Paso 1 de 2 · Tus datos');
    fixture.componentInstance.next();
    await fixture.whenStable();
    expect(element.querySelector('ion-note[role="alert"]')?.textContent).toContain(
      'Revisa el nombre, el email y la fecha de nacimiento.',
    );
  });

  it('registers with the current app language', async () => {
    const fixture = await render();
    TestBed.inject(I18n).use('en', false);
    const page = fixture.componentInstance;
    page.form.setValue({
      fullName: 'Anna Puig',
      email: 'anna@example.com',
      birthDate: '1985-05-05',
      password: 'una frase llarga',
      guardianEmail: '',
    });
    const done = page.submit();

    const http = TestBed.inject(HttpTestingController);
    const api = TestBed.inject(API_BASE_URL);
    http.expectOne(`${api}/legal`).flush([]);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve));
    const request = http.expectOne(`${api}/auth/register`);
    expect(request.request.body).toMatchObject({ locale: 'en', email: 'anna@example.com' });
    request.flush({});
    await done;
    expect(page.step()).toBe('done');
  });
});
