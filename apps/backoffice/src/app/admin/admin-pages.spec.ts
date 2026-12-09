import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import type {
  AuditEntryView,
  BoAppSettings,
  BoRightsRequestView,
  BoUserView,
  LegalDocumentSummary,
  QuickReplyView,
} from '@e-rehab/shared';
import { of } from 'rxjs';
import { AuthStore } from '../core/auth/auth.store';
import { provideI18nTesting } from '../i18n/testing';
import { AuditPage } from './audit.page';
import { LegalPage } from './legal.page';
import { QuickRepliesPage } from './quick-replies.page';
import { RightsPage } from './rights.page';
import { SettingsPage } from './settings.page';
import { UsersPage } from './users.page';

const user = (overrides: Partial<BoUserView>): BoUserView => ({
  id: 'u',
  email: 'u@example.test',
  fullName: 'Usuari',
  role: 'PHYSIO',
  status: 'ACTIVE',
  locale: 'ca',
  totpEnabled: true,
  lastLoginAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  professional: { collegiateNumber: null, specialty: null },
  ...overrides,
});

/** Renderitza una pàgina amb l'API simulada; la sessió és la de `me`. */
async function render<T>(page: Type<T>) {
  await TestBed.configureTestingModule({
    imports: [page],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideI18nTesting(),
      { provide: AuthStore, useValue: { user: signal({ id: 'me' }), hasRole: () => true } },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(page);
  const http = TestBed.inject(HttpTestingController);
  const element = fixture.nativeElement as HTMLElement;
  // Les cadenes de promeses de les pàgines (Promise.all, await) necessiten més d'una microtasca.
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const buttons = (label: string) =>
    Array.from(element.querySelectorAll('button')).filter((b) => b.textContent?.trim() === label);
  return { fixture, http, element, settle, buttons };
}

describe('UsersPage', () => {
  it('lists the accounts with their actions, but none on your own account', async () => {
    const { http, element, settle, buttons } = await render(UsersPage);
    http
      .expectOne('/api/bo/users')
      .flush([
        user({ id: 'me', fullName: 'Gestió Fisiorecuperación', role: 'ADMIN' }),
        user({ id: 'f1', fullName: 'Marta Fisio', lastLoginAt: '2026-11-27T09:30:00.000Z' }),
        user({ id: 'p1', fullName: 'Anna Puig', role: 'PATIENT', status: 'BLOCKED' }),
      ]);
    await settle();
    const table = element.querySelector('[data-testid="users-table"]')!;
    expect(table.getAttribute('aria-label')).toBe('Usuaris');
    expect(table.textContent).toContain('És el teu compte');
    expect(table.textContent).toContain("No s'aplica");
    expect(table.textContent).toContain('Bloquejat');
    expect(table.textContent).toContain('Mai');
    expect(buttons('Canviar el rol')).toHaveLength(1);
    expect(buttons('Bloquejar')).toHaveLength(1);
    expect(buttons('Desbloquejar')).toHaveLength(1);
    expect(buttons('Restablir el TOTP')).toHaveLength(1);
    expect(buttons("Donar d'alta un professional")).toHaveLength(1);
  });

  it('filters by role and text', async () => {
    const { fixture, http, settle } = await render(UsersPage);
    http.expectOne('/api/bo/users').flush([]);
    await settle();
    fixture.componentInstance.filters.setValue({ role: 'PHYSIO', status: null, q: ' marta ' });
    (fixture.componentInstance as unknown as { applyFilters(): void }).applyFilters();
    http.expectOne('/api/bo/users?role=PHYSIO&q=marta').flush([]);
    await settle();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'No hi ha cap usuari amb aquests filtres.',
    );
  });
});

describe('SettingsPage', () => {
  const settings: BoAppSettings = {
    links: {
      social: [{ network: 'Instagram', url: 'https://instagram.com/erehab' }],
      appStore: null,
      googlePlay: null,
      supportEmail: 'suport@example.test',
      website: null,
    },
    sponsors: [
      {
        id: 'a',
        name: 'Fundació',
        url: null,
        logoAssetId: '00000000-0000-4000-8000-000000000001',
        visible: true,
        logoUrl: 'https://cdn.example/a.png',
      },
      {
        id: 'b',
        name: 'Club',
        url: 'https://club.example',
        logoAssetId: '00000000-0000-4000-8000-000000000002',
        visible: false,
        logoUrl: 'https://cdn.example/b.png',
      },
    ],
    limits: { catalogVideoMb: 200, catalogImageMb: 10, chatVideoMb: 50, chatImageMb: 10 },
    limitDefaults: { catalogVideoMb: 200, catalogImageMb: 10, chatVideoMb: 50, chatImageMb: 10 },
    limitsFromEnv: true,
  };

  it('saves the sponsors in the new order and the limits back to the environment', async () => {
    const { http, element, settle, buttons } = await render(SettingsPage);
    http.expectOne('/api/bo/settings/app').flush(settings);
    await settle();
    expect(element.querySelector('img[alt="Fundació"]')?.getAttribute('src')).toBe(
      'https://cdn.example/a.png',
    );
    expect(element.textContent).toContain("Valor de l'entorn: 200 MB");
    expect(buttons("Tornar als valors de l'entorn")[0]!.disabled).toBe(true);

    // «Baixar» el primer: queda segon.
    buttons('▼ Baixar')[0]!.click();
    await settle();
    buttons('Guardar els patrocinadors')[0]!.click();
    const req = http.expectOne('/api/bo/settings/app');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      sponsors: [
        {
          id: 'b',
          name: 'Club',
          url: 'https://club.example',
          logoAssetId: '00000000-0000-4000-8000-000000000002',
          visible: false,
        },
        {
          id: 'a',
          name: 'Fundació',
          url: null,
          logoAssetId: '00000000-0000-4000-8000-000000000001',
          visible: true,
        },
      ],
    });
    req.flush({ ...settings, sponsors: [settings.sponsors[1]!, settings.sponsors[0]!] });
    await settle();

    const custom = {
      ...settings,
      limits: { ...settings.limits, chatVideoMb: 5 },
      limitsFromEnv: false,
    };
    buttons('Guardar els límits')[0]!.click();
    http.expectOne('/api/bo/settings/app').flush(custom);
    await settle();
    expect(element.textContent).toContain("tenen preferència sobre els de l'entorn");
    buttons("Tornar als valors de l'entorn")[0]!.click();
    const reset = http.expectOne('/api/bo/settings/app');
    expect(reset.request.body).toEqual({ limits: null });
    reset.flush(settings);
    await settle();
  });
});

describe('LegalPage', () => {
  it('shows the current and scheduled versions and renders the Markdown preview', async () => {
    const { fixture, http, element, settle, buttons } = await render(LegalPage);
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const docs: LegalDocumentSummary[] = [
      {
        id: 'v2',
        type: 'TERMS',
        version: '2.0',
        locale: 'ca',
        title: 'Termes 2',
        publishedAt: future,
      },
      {
        id: 'v1',
        type: 'TERMS',
        version: '1.0',
        locale: 'ca',
        title: 'Termes',
        publishedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    http.expectOne('/api/bo/legal').flush(docs);
    await settle();
    const terms = element.querySelector('[data-legal-type="TERMS"]')!;
    expect(terms.getAttribute('aria-label')).toBe('Termes legals');
    expect(terms.querySelector('[data-state="SCHEDULED"]')?.textContent?.trim()).toBe('Programada');
    expect(terms.querySelector('[data-state="CURRENT"]')?.textContent?.trim()).toBe('Vigent');

    buttons('Partir de la vigent')[0]!.click();
    http.expectOne('/api/bo/legal/v1').flush({ ...docs[1], body: '# Termes\n\n**Text**' });
    await settle();
    const form = fixture.componentInstance.form;
    expect(form.getRawValue()).toMatchObject({ title: 'Termes', version: '1.1' });
    expect(element.querySelector('.markdown h1')?.textContent).toBe('Termes');
    expect(element.querySelector('.markdown strong')?.textContent).toBe('Text');

    form.controls.publishedAt.setValue('2020-01-01T10:00');
    void fixture.componentInstance.publish();
    http.expectNone('/api/bo/legal');
    expect(form.controls.publishedAt.hasError('past')).toBe(true);
  });
});

describe('AuditPage', () => {
  it('filters by the patient of the URL and loads older entries', async () => {
    const { fixture, http, element, settle, buttons } = await render(AuditPage);
    fixture.componentRef.setInput('subjectUserId', 'p1');
    fixture.detectChanges();
    http.expectOne('/api/bo/users').flush([user({ id: 'f1', fullName: 'Marta Fisio' })]);
    http
      .expectOne('/api/bo/patients')
      .flush([
        { id: 'p1', fullName: 'Anna Puig', email: 'a@x', age: 30, status: 'ACTIVE', physio: null },
      ]);
    const entry = (i: number): AuditEntryView => ({
      id: `e${i}`,
      at: new Date(Date.UTC(2026, 10, 28, 10, 0) - i * 60_000).toISOString(),
      action: 'patient.read',
      entity: 'User',
      entityId: 'p1',
      actor: { id: 'f1', fullName: 'Marta Fisio', role: 'PHYSIO' },
      subjectUserId: 'p1',
      ip: '127.0.0.1',
      metadata: null,
    });
    const page = Array.from({ length: 50 }, (_, i) => entry(i));
    http.expectOne('/api/bo/audit?subjectUserId=p1&limit=50').flush(page);
    await settle();
    const table = element.querySelector('[data-testid="audit-table"]')!;
    expect(table.textContent).toContain('Anna Puig');
    expect(table.textContent).toContain('Fisioterapeuta');
    expect(element.textContent).toContain('50 entrades');

    buttons('Carregar-ne més')[0]!.click();
    http
      .expectOne(
        // HttpParams no codifica els «:» de l'ISO.
        `/api/bo/audit?subjectUserId=p1&before=${page[49]!.at}&limit=50`,
      )
      .flush([entry(50)]);
    await settle();
    expect(element.textContent).toContain('51 entrades');
    expect(buttons('Carregar-ne més')).toHaveLength(0);
  });
});

describe('RightsPage', () => {
  it('shows the deadline and resolves a request with a reply', async () => {
    const { fixture, http, element, settle, buttons } = await render(RightsPage);
    const open: BoRightsRequestView = {
      id: 'r1',
      type: 'RECTIFICATION',
      status: 'OPEN',
      message: 'El meu segon cognom és Ferrer',
      createdAt: '2020-01-10T10:00:00.000Z',
      user: { id: 'p1', fullName: 'Anna Puig', email: 'anna@example.test', role: 'PATIENT' },
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
    };
    http.expectOne('/api/bo/rights-requests').flush([open]);
    await settle();
    expect(element.textContent).toContain('Rectificació · Anna Puig');
    expect(element.textContent).toContain('Data límit: 10/02/2020');
    expect(element.textContent).toContain('Fora de termini');

    buttons('Resoldre i enviar la resposta')[0]!.click();
    http.expectNone('/api/bo/rights-requests/r1/resolve');
    const textarea = element.querySelector('textarea')!;
    textarea.value = ' Corregit al perfil. ';
    textarea.dispatchEvent(new Event('input'));
    buttons('Resoldre i enviar la resposta')[0]!.click();
    const req = http.expectOne('/api/bo/rights-requests/r1/resolve');
    expect(req.request.body).toEqual({ resolution: 'Corregit al perfil.' });
    req.flush(null);
    await fixture.whenStable();
    http.expectOne('/api/bo/rights-requests').flush([]);
    await settle();
    expect(element.textContent).toContain('No hi ha cap sol·licitud.');
  });
});

describe('QuickRepliesPage', () => {
  const gel: QuickReplyView = {
    id: 'gel',
    title: { ca: 'Gel', es: 'Hielo' },
    body: { ca: 'Posa’t gel.', es: 'Ponte hielo.' },
    shared: true,
  };
  const own: QuickReplyView = {
    id: 'own',
    title: { ca: 'Pròpia' },
    body: { ca: 'Només meva.' },
    shared: false,
  };
  const empty = { title: '', body: '' };

  it('lists the shared replies, adds one in Catalan and Spanish and edits another', async () => {
    const { fixture, http, element, settle, buttons } = await render(QuickRepliesPage);
    http.expectOne('/api/bo/quick-replies').flush([gel, own]);
    await settle();
    // Les pròpies de qui administra no surten: aquí només hi ha les compartides.
    const rows = element.querySelectorAll('[data-testid^="shared-reply-"]');
    expect(rows.length).toBe(1);
    expect(rows[0]!.textContent).toContain('Gel');
    expect(rows[0]!.textContent).toContain('Idiomes: Català, Castellano');

    // El català és obligatori.
    const page = fixture.componentInstance;
    void page.save();
    http.expectNone('/api/bo/quick-replies/shared');
    expect(page.form.controls.ca.controls['title']!.hasError('required')).toBe(true);

    page.form.setValue({
      ca: { title: 'Visita', body: 'Et trucarem.' },
      es: { title: ' Visita ', body: 'Te llamaremos.' },
      en: empty,
    });
    const creating = page.save();
    const create = http.expectOne({ method: 'POST', url: '/api/bo/quick-replies/shared' });
    // Retallat i sense els idiomes buits.
    expect(create.request.body).toEqual({
      title: { ca: 'Visita', es: 'Visita' },
      body: { ca: 'Et trucarem.', es: 'Te llamaremos.' },
    });
    const visit: QuickReplyView = { id: 'visit', ...create.request.body, shared: true };
    create.flush(visit);
    await settle();
    http.expectOne('/api/bo/quick-replies').flush([gel, visit]);
    await creating;
    await settle();
    expect(page.form.getRawValue()).toEqual({ ca: empty, es: empty, en: empty });

    // Editar: carrega els textos de tots els idiomes i hi porta el focus.
    buttons('Editar «Gel»')[0]!.click();
    await settle();
    const heading = element.querySelector('.editor h2')!;
    expect(heading.textContent?.trim()).toBe('Editar «Gel»');
    expect(document.activeElement).toBe(heading);
    expect(page.form.getRawValue()).toEqual({
      ca: { title: 'Gel', body: 'Posa’t gel.' },
      es: { title: 'Hielo', body: 'Ponte hielo.' },
      en: empty,
    });
    page.form.controls.en.setValue({ title: 'Ice', body: 'Put some ice on.' });
    const updating = page.save();
    const update = http.expectOne({ method: 'PUT', url: '/api/bo/quick-replies/shared/gel' });
    expect(update.request.body.title).toEqual({ ca: 'Gel', es: 'Hielo', en: 'Ice' });
    update.flush({ ...gel, ...update.request.body });
    await settle();
    http.expectOne('/api/bo/quick-replies').flush([gel, visit]);
    await updating;
    await settle();
    expect(heading.textContent?.trim()).toBe('Nova resposta');
  });

  it('asks before deleting a shared reply', async () => {
    const { http, settle, buttons } = await render(QuickRepliesPage);
    http.expectOne('/api/bo/quick-replies').flush([gel]);
    await settle();
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open');

    // Si es cancel·la, no s'esborra.
    open.mockReturnValueOnce({ afterClosed: () => of(undefined) } as never);
    buttons('Esborrar «Gel»')[0]!.click();
    await settle();
    http.expectNone('/api/bo/quick-replies/gel');
    expect(open.mock.calls[0]![1]!.data).toMatchObject({ title: 'Esborrar «Gel»' });

    open.mockReturnValueOnce({ afterClosed: () => of(true) } as never);
    buttons('Esborrar «Gel»')[0]!.click();
    await settle();
    http.expectOne({ method: 'DELETE', url: '/api/bo/quick-replies/gel' }).flush(null);
    await settle();
    http.expectOne('/api/bo/quick-replies').flush([]);
    await settle();
    expect(document.body.textContent).toContain('Encara no hi ha cap resposta compartida.');
  });
});
