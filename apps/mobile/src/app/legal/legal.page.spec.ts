import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { LegalDocumentResponse } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { LegalPage } from './legal.page';

const DOC: LegalDocumentResponse = {
  id: 'd1',
  type: 'TERMS',
  version: '1.0',
  locale: 'ca',
  title: 'Avís legal',
  publishedAt: '2026-01-15T10:00:00Z',
  body: '# Avís legal\n\nText de prova.',
};

/** Deixa córrer el `resource` i les respostes (sense `whenStable`: espera les peticions pendents). */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('LegalPage', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [LegalPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(LegalPage);
    fixture.componentRef.setInput('type', 'terms');
    fixture.detectChanges();
    await settle();
    return { fixture, http: TestBed.inject(HttpTestingController) };
  }

  it('reloads the text in the new language and says when it is only in Catalan', async () => {
    const { fixture, http } = await render();
    const element = fixture.nativeElement as HTMLElement;

    http.expectOne('/api/legal/terms/latest').flush(DOC);
    await settle();
    fixture.detectChanges();
    expect(element.textContent).toContain('Versió 1.0');
    expect(element.textContent).not.toContain('només està disponible en català');

    TestBed.inject(I18n).use('es', false);
    fixture.detectChanges();
    await settle();
    http.expectOne('/api/legal/terms/latest').flush(DOC);
    await settle();
    fixture.detectChanges();
    expect(element.textContent).toContain('Versión 1.0');
    expect(element.querySelector('[role="note"]')?.textContent).toContain(
      'Este texto solo está disponible en catalán.',
    );
    http.verify();
  });
});
