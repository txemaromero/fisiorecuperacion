import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { BoRightsRequestView, BoUserView, LegalDocumentSummary } from '@e-rehab/shared';
import { provideI18nTesting } from '../i18n/testing';
import {
  auditQueryOf,
  currentLegal,
  daysBetween,
  legalStates,
  limitsInput,
  linksInput,
  madridStartOfDay,
  moveItem,
  nextVersion,
  professionalInput,
  rightsDeadline,
  rightsOrder,
  sponsorsInput,
} from './admin-helpers';
import { ProfessionalFormComponent } from './professional-form.component';

const request = (overrides: Partial<BoRightsRequestView>): BoRightsRequestView => ({
  id: 'r',
  type: 'RECTIFICATION',
  status: 'OPEN',
  message: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  user: { id: 'u', fullName: 'Anna Puig', email: 'anna@example.test', role: 'PATIENT' },
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  ...overrides,
});

const legal = (overrides: Partial<LegalDocumentSummary>): LegalDocumentSummary => ({
  id: 'l',
  type: 'TERMS',
  version: '1.0',
  locale: 'ca',
  title: 'Termes',
  publishedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('rights requests (art. 12.3 RGPD)', () => {
  it('gives one month from the day it was received, in Madrid time', () => {
    expect(rightsDeadline('2026-11-28T10:00:00.000Z')).toBe('2026-12-28');
    expect(rightsDeadline('2026-12-15T10:00:00.000Z')).toBe('2027-01-15');
    // El 31 de gener passa a l'últim dia de febrer.
    expect(rightsDeadline('2026-01-31T12:00:00.000Z')).toBe('2026-02-28');
    expect(rightsDeadline('2028-01-31T12:00:00.000Z')).toBe('2028-02-29');
    // 22:30 UTC del 31 de març ja és l'1 d'abril a Madrid (CEST).
    expect(rightsDeadline('2026-03-31T22:30:00.000Z')).toBe('2026-05-01');
    expect(daysBetween('2026-11-28', '2026-12-28')).toBe(30);
    expect(daysBetween('2026-11-28', '2026-11-25')).toBe(-3);
  });

  it('lists the pending ones first, the oldest at the top', () => {
    const list = [
      request({ id: 'old-done', status: 'RESOLVED', resolvedAt: '2026-11-02T10:00:00.000Z' }),
      request({ id: 'new', createdAt: '2026-11-20T10:00:00.000Z' }),
      request({ id: 'recent-done', status: 'RESOLVED', resolvedAt: '2026-11-25T10:00:00.000Z' }),
      request({ id: 'old', createdAt: '2026-11-03T10:00:00.000Z' }),
    ];
    expect(rightsOrder(list).map((r) => r.id)).toEqual(['old', 'new', 'recent-done', 'old-done']);
  });
});

describe('app settings', () => {
  it('moves sponsors up and down without leaving the list', () => {
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('builds one block of the request body at a time', () => {
    expect(
      linksInput({
        social: [
          { network: ' Instagram ', url: ' https://instagram.com/erehab ' },
          { network: '', url: '' },
        ],
        appStore: '',
        googlePlay: '  ',
        supportEmail: ' suport@example.test ',
        website: 'https://example.org',
      }),
    ).toEqual({
      links: {
        social: [{ network: 'Instagram', url: 'https://instagram.com/erehab' }],
        appStore: null,
        googlePlay: null,
        supportEmail: 'suport@example.test',
        website: 'https://example.org',
      },
    });

    expect(
      sponsorsInput([
        { id: 'b', name: ' Fundació ', url: '', logoAssetId: 'asset-b', visible: true },
        {
          id: 'a',
          name: 'Club',
          url: 'https://club.example',
          logoAssetId: 'asset-a',
          visible: false,
        },
      ]),
    ).toEqual({
      sponsors: [
        { id: 'b', name: 'Fundació', url: null, logoAssetId: 'asset-b', visible: true },
        {
          id: 'a',
          name: 'Club',
          url: 'https://club.example',
          logoAssetId: 'asset-a',
          visible: false,
        },
      ],
    });

    expect(
      limitsInput({
        catalogVideoMb: '200',
        catalogImageMb: 0.5,
        chatVideoMb: 50,
        chatImageMb: '10',
      }),
    ).toEqual({
      limits: { catalogVideoMb: 200, catalogImageMb: 0.5, chatVideoMb: 50, chatImageMb: 10 },
    });
    expect(limitsInput(null)).toEqual({ limits: null });
  });
});

describe('legal texts', () => {
  const now = new Date('2026-11-28T10:00:00.000Z');
  const docs = [
    legal({ id: 'v2', version: '2.0', publishedAt: '2026-12-15T00:00:00.000Z' }),
    legal({ id: 'v1.1', version: '1.1', publishedAt: '2026-06-01T00:00:00.000Z' }),
    legal({ id: 'v1', version: '1.0' }),
    legal({ id: 'es', locale: 'es', publishedAt: '2026-02-01T00:00:00.000Z' }),
    legal({ id: 'privacy', type: 'PRIVACY', publishedAt: '2026-02-01T00:00:00.000Z' }),
  ];

  it('marks the current version for each type and language and the scheduled ones', () => {
    expect(Object.fromEntries(legalStates(docs, now))).toEqual({
      v2: 'SCHEDULED',
      'v1.1': 'CURRENT',
      v1: 'PREVIOUS',
      es: 'CURRENT',
      privacy: 'CURRENT',
    });
    expect(currentLegal(docs, 'TERMS', 'ca', now)?.id).toBe('v1.1');
    expect(currentLegal(docs, 'TERMS', 'es', now)?.id).toBe('es');
    // Sense versió en anglès, es parteix de la catalana.
    expect(currentLegal(docs, 'PRIVACY', 'en', now)?.id).toBe('privacy');
    expect(currentLegal(docs, 'HEALTH_DATA', 'ca', now)).toBeNull();
  });

  it('proposes the next version number', () => {
    expect(nextVersion('1.0')).toBe('1.1');
    expect(nextVersion('1.0.1')).toBe('1.0.2');
    expect(nextVersion('2.9')).toBe('2.10');
  });
});

describe('audit log filters', () => {
  it('uses whole days in Madrid time and pages back from the last entry', () => {
    expect(madridStartOfDay('2026-11-28').toISOString()).toBe('2026-11-27T23:00:00.000Z');
    expect(madridStartOfDay('2026-07-01').toISOString()).toBe('2026-06-30T22:00:00.000Z');
    // Dia del canvi d'hora (29 de març de 2026): la mitjanit encara és CET.
    expect(madridStartOfDay('2026-03-29').toISOString()).toBe('2026-03-28T23:00:00.000Z');
    const filter = {
      actorId: '',
      subjectUserId: 'p1',
      action: ' patient. ',
      from: '2026-11-01',
      to: '2026-11-28',
    };
    expect(auditQueryOf(filter)).toEqual({
      subjectUserId: 'p1',
      action: 'patient.',
      after: '2026-10-31T23:00:00.000Z',
      before: '2026-11-28T23:00:00.000Z',
    });
    expect(auditQueryOf(filter, '2026-11-20T08:00:00.000Z').before).toBe(
      '2026-11-20T08:00:00.000Z',
    );
    expect(auditQueryOf({ actorId: '', subjectUserId: '', action: '', from: '', to: '' })).toEqual(
      {},
    );
  });
});

describe('professional sign-up', () => {
  it('trims the fields and leaves out the empty optional ones', () => {
    expect(
      professionalInput({
        fullName: '  Pere Vila ',
        email: ' Pere@Example.test',
        role: 'CONTENT_EDITOR',
        locale: 'ca',
        collegiateNumber: '',
        specialty: ' Esportiva ',
      }),
    ).toEqual({
      fullName: 'Pere Vila',
      email: 'pere@example.test',
      role: 'CONTENT_EDITOR',
      locale: 'ca',
      specialty: 'Esportiva',
    });
  });
});

describe('ProfessionalFormComponent', () => {
  const created: BoUserView = {
    id: 'u-new',
    email: 'laia.ferrer@example.test',
    fullName: 'Laia Ferrer',
    role: 'PHYSIO',
    status: 'ACTIVE',
    locale: 'es',
    totpEnabled: false,
    lastLoginAt: null,
    createdAt: '2026-11-28T10:00:00.000Z',
    professional: { collegiateNumber: '08-12345', specialty: null },
  };

  async function render() {
    await TestBed.configureTestingModule({
      imports: [ProfessionalFormComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(ProfessionalFormComponent);
    await fixture.whenStable();
    const emitted: BoUserView[] = [];
    fixture.componentInstance.created.subscribe((user) => emitted.push(user));
    return {
      fixture,
      form: fixture.componentInstance.form,
      element: fixture.nativeElement as HTMLElement,
      http: TestBed.inject(HttpTestingController),
      emitted,
    };
  }

  it('creates the professional and explains the welcome email and TOTP', async () => {
    const { fixture, form, element, http, emitted } = await render();
    expect(element.textContent).toContain("haurà d'activar el segon factor (TOTP)");
    expect(element.querySelector('button[type="submit"]')?.textContent?.trim()).toBe(
      "Donar d'alta",
    );

    // Sense nom ni email no s'envia res.
    void fixture.componentInstance.submit();
    http.expectNone('/api/bo/users');
    expect(form.controls.fullName.hasError('required')).toBe(true);

    form.setValue({
      fullName: ' Laia Ferrer ',
      email: ' Laia.Ferrer@Example.test ',
      role: 'PHYSIO',
      locale: 'es',
      collegiateNumber: ' 08-12345 ',
      specialty: ' ',
    });
    const done = fixture.componentInstance.submit();
    const req = http.expectOne('/api/bo/users');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      fullName: 'Laia Ferrer',
      email: 'laia.ferrer@example.test',
      role: 'PHYSIO',
      locale: 'es',
      collegiateNumber: '08-12345',
    });
    req.flush(created);
    await done;
    await fixture.whenStable();

    expect(emitted.map((u) => u.id)).toEqual(['u-new']);
    expect(element.querySelector('[role="status"]')?.textContent).toContain(
      "S'ha donat d'alta Laia Ferrer. Li hem enviat un correu a laia.ferrer@example.test",
    );
    expect(form.getRawValue().fullName).toBe('');
    http.verify();
  });

  it('marks the email when there is already an account with it', async () => {
    const { fixture, form, element, http, emitted } = await render();
    form.patchValue({ fullName: 'Laia Ferrer', email: 'marta@erehab.test' });
    const done = fixture.componentInstance.submit();
    http.expectOne('/api/bo/users').flush(
      {
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Ja hi ha un compte',
        details: { field: 'email' },
      },
      { status: 409, statusText: 'Conflict' },
    );
    await done;
    await fixture.whenStable();
    expect(form.controls.email.hasError('taken')).toBe(true);
    expect(element.textContent).toContain('Ja hi ha un compte amb aquest email.');
    expect(emitted).toEqual([]);
  });
});
