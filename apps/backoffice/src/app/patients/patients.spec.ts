import { type HttpRequest, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import type {
  BoPatientSummary,
  BoUserView,
  InjuryHistoryItem,
  PhysioRef,
  Role,
} from '@e-rehab/shared';
import { of } from 'rxjs';
import type { ConfirmDialogData } from '../admin/confirm-dialog.component';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { historyRow, PatientHistoryComponent } from './patient-history.component';
import { PatientPhysioComponent } from './patient-physio.component';
import { filterPatients, PatientsPage } from './patients.pages';

const item = (overrides: Partial<InjuryHistoryItem> = {}): InjuryHistoryItem => ({
  planId: 'plan-1',
  status: 'FINISHED',
  zones: ['Genoll'],
  treatments: ['Pròtesi de genoll (Fase 1)', 'Pròtesi de genoll (Fase 2)'],
  startDate: '2026-09-01',
  endDate: '2026-10-27',
  sessionsDone: 20,
  sessionsTotal: 24,
  decision: 'FINISHED',
  decidedAt: '2026-10-30T09:00:00.000Z',
  finalQuestionnaireAnswered: true,
  ...overrides,
});

describe('injury history', () => {
  it('describes each plan of the history', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    const i18n = TestBed.inject(I18n);
    const t = (key: string, params?: Record<string, unknown>) => i18n.t(key, params);

    expect(historyRow(item(), t, 'ca')).toEqual({
      planId: 'plan-1',
      zones: 'Genoll',
      treatments: 'Pròtesi de genoll (Fase 1) → Pròtesi de genoll (Fase 2)',
      period: '01/09/2026 – 27/10/2026',
      sessions: '20 de 24',
      status: 'Finalitzat',
      decision: 'Tractament finalitzat (30/10/2026)',
    });
    expect(
      historyRow(item({ status: 'ACTIVE', decision: null, decidedAt: null }), t, 'ca'),
    ).toMatchObject({ status: 'Actiu', decision: 'Qüestionari final respost, pendent de decisió' });
    expect(
      historyRow(
        item({ decision: null, decidedAt: null, finalQuestionnaireAnswered: false, zones: [] }),
        t,
        'ca',
      ),
    ).toMatchObject({ zones: '—', decision: '—' });
  });

  it('shows the history as a table named by its heading', async () => {
    await TestBed.configureTestingModule({
      imports: [PatientHistoryComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(PatientHistoryComponent);
    fixture.componentRef.setInput('patientId', 'p1');
    fixture.detectChanges();
    TestBed.tick();
    TestBed.inject(HttpTestingController).expectOne('/api/bo/patients/p1/history').flush([item()]);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const table = element.querySelector('table[aria-labelledby="history-title"]');
    expect(element.querySelector('#history-title')?.textContent).toContain('Historial de lesions');
    expect(table?.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(table?.textContent).toContain('20 de 24');
  });
});

const summary = (overrides: Partial<BoPatientSummary> = {}): BoPatientSummary => ({
  id: 'p1',
  fullName: 'Anna Puig',
  email: 'anna@example.test',
  age: 34,
  status: 'ACTIVE',
  physio: { id: 'f1', fullName: 'Marta Soler' },
  ...overrides,
});

const physioUser = (id: string, fullName: string): BoUserView => ({
  id,
  email: `${id}@example.test`,
  fullName,
  role: 'PHYSIO',
  status: 'ACTIVE',
  locale: 'ca',
  totpEnabled: true,
  lastLoginAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  professional: { collegiateNumber: null, specialty: null },
});

/** Sessió simulada amb un rol. */
const session = (role: Role) => ({
  provide: AuthStore,
  useValue: {
    user: signal({ id: 'me', fullName: 'Persona', role }),
    hasRole: (...roles: Role[]) => roles.includes(role),
  },
});

/** Espera la petició (els recursos la fan en un cicle posterior) i la retorna. */
async function nextRequest(
  http: HttpTestingController,
  match: string | ((req: HttpRequest<unknown>) => boolean),
): Promise<TestRequest> {
  for (let attempt = 0; attempt < 50; attempt++) {
    TestBed.tick();
    const [request] = http.match(match);
    if (request) return request;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`No s'ha fet la petició ${String(match)}`);
}

describe('patients list', () => {
  afterEach(() => localStorage.removeItem('er.bo.locale'));

  it('filters the patients without a physiotherapist', () => {
    const list = [summary(), summary({ id: 'p2', physio: null })];
    expect(filterPatients(list, 'ALL').map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(filterPatients(list, 'UNASSIGNED').map((p) => p.id)).toEqual(['p2']);
  });

  async function render(role: Role) {
    await TestBed.configureTestingModule({
      imports: [PatientsPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        session(role),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PatientsPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, element: fixture.nativeElement as HTMLElement };
  }

  const rows = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('tr.mat-mdc-row')).map((row) =>
      Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim()),
    );

  it('lets the administration see who has no physiotherapist and filter them', async () => {
    const { fixture, http, element } = await render('ADMIN');
    (await nextRequest(http, '/api/bo/patients')).flush([
      summary(),
      summary({ id: 'p2', fullName: 'Pau Vidal', physio: null }),
    ]);
    await fixture.whenStable();
    expect(rows(element)).toEqual([
      ['Anna Puig', '34', 'Actiu', 'Marta Soler'],
      ['Pau Vidal', '34', 'Actiu', 'Sense assignar'],
    ]);
    const filter = element.querySelector('[data-testid="patients-filter"]')!;
    expect(filter.getAttribute('aria-label')).toBe('Quins pacients es mostren');
    expect(element.querySelector('[data-testid="patients-count"]')?.textContent).toContain(
      '2 pacients',
    );

    filter.querySelectorAll<HTMLButtonElement>('button')[1]!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.filter()).toBe('UNASSIGNED');
    expect(rows(element)).toEqual([['Pau Vidal', '34', 'Actiu', 'Sense assignar']]);
    expect(element.querySelector('[data-testid="patients-count"]')?.textContent).toContain(
      '1 pacient',
    );
  });

  it('says so when every patient has a physiotherapist', async () => {
    const { fixture, http, element } = await render('ADMIN');
    (await nextRequest(http, '/api/bo/patients')).flush([summary()]);
    await fixture.whenStable();
    fixture.componentInstance.filter.set('UNASSIGNED');
    await fixture.whenStable();
    expect(element.querySelector('table')).toBeNull();
    expect(element.textContent).toContain('Tots els pacients tenen un fisioterapeuta assignat.');
  });

  it('shows no filter to a physiotherapist', async () => {
    const { fixture, http, element } = await render('PHYSIO');
    (await nextRequest(http, '/api/bo/patients')).flush([summary()]);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="patients-filter"]')).toBeNull();
    expect(rows(element)).toEqual([['Anna Puig', '34', 'Actiu', 'Marta Soler']]);
  });
});

describe('PatientPhysioComponent', () => {
  afterEach(() => localStorage.removeItem('er.bo.locale'));

  async function render(role: Role, physio: PhysioRef | null, confirm = true) {
    const open = vi.fn(() => ({ afterClosed: () => of(confirm ? true : undefined) }));
    await TestBed.configureTestingModule({
      imports: [PatientPhysioComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        session(role),
        { provide: MatDialog, useValue: { open } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PatientPhysioComponent);
    fixture.componentRef.setInput('patientId', 'p1');
    fixture.componentRef.setInput('patientName', 'Anna Puig');
    fixture.componentRef.setInput('physio', physio);
    const assigned: BoPatientSummary[] = [];
    fixture.componentInstance.assigned.subscribe((value) => assigned.push(value));
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, open, assigned, element: fixture.nativeElement as HTMLElement };
  }

  /** Les promeses de la pàgina (`await` de la petició) necessiten més d'un torn. */
  async function settle(fixture: ComponentFixture<unknown>) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
  }

  /** Obre el desplegable i tria l'opció pel nom. */
  async function choose(fixture: ComponentFixture<unknown>, element: HTMLElement, name: string) {
    element
      .querySelector<HTMLElement>('[data-testid="assign-physio"] .mat-mdc-select-trigger')!
      .click();
    await fixture.whenStable();
    const option = Array.from(document.querySelectorAll<HTMLElement>('mat-option')).find(
      (o) => o.textContent?.trim() === name,
    );
    expect(option, name).toBeDefined();
    option!.click();
    await fixture.whenStable();
  }

  it('lets the administration assign an active physiotherapist after confirming', async () => {
    const { fixture, http, open, assigned, element } = await render('ADMIN', {
      id: 'f1',
      fullName: 'Marta Soler',
    });
    const users = await nextRequest(http, '/api/bo/users?role=PHYSIO&status=ACTIVE');
    users.flush([physioUser('f2', 'Pere Roca'), physioUser('f1', 'Marta Soler')]);
    await fixture.whenStable();

    expect(element.querySelector('h2')?.textContent).toContain('Fisioterapeuta assignat');
    expect(element.querySelector('[data-testid="patient-physio"]')?.textContent?.trim()).toBe(
      'Marta Soler',
    );
    const save = element.querySelector<HTMLButtonElement>('[data-testid="assign-physio-save"]')!;
    // El mateix fisioterapeuta que ja té: res a desar.
    expect(save.disabled).toBe(true);

    await choose(fixture, element, 'Pere Roca');
    expect(save.disabled).toBe(false);
    save.click();
    await fixture.whenStable();
    expect(open).toHaveBeenCalledOnce();
    const [, config] = open.mock.calls[0] as unknown as [unknown, { data: ConfirmDialogData }];
    expect(config.data.message).toBe(
      'Pere Roca substituirà Marta Soler com a fisioterapeuta de Anna Puig. Marta Soler deixarà de tenir accés a la fitxa.',
    );

    const put = await nextRequest(http, '/api/bo/patients/p1/physio');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ physioId: 'f2' });
    put.flush(summary({ physio: { id: 'f2', fullName: 'Pere Roca' } }));
    await settle(fixture);

    expect(element.querySelector('[data-testid="patient-physio"]')?.textContent?.trim()).toBe(
      'Pere Roca',
    );
    expect(element.querySelector('[role="status"]')?.textContent).toContain(
      'S’ha assignat Pere Roca com a fisioterapeuta de Anna Puig.',
    );
    expect(assigned.map((s) => s.physio?.id)).toEqual(['f2']);
    expect(save.disabled).toBe(true);
    http.verify();
  });

  it('does nothing if the confirmation is cancelled, and shows the API errors', async () => {
    const { fixture, http, open, element } = await render('ADMIN', null, false);
    (await nextRequest(http, '/api/bo/users?role=PHYSIO&status=ACTIVE')).flush([
      physioUser('f2', 'Pere Roca'),
    ]);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="patient-physio"]')?.textContent?.trim()).toBe(
      'Sense assignar',
    );

    await choose(fixture, element, 'Pere Roca');
    element.querySelector<HTMLButtonElement>('[data-testid="assign-physio-save"]')!.click();
    await fixture.whenStable();
    const [, config] = open.mock.calls[0] as unknown as [unknown, { data: ConfirmDialogData }];
    expect(config.data.message).toBe('Pere Roca passarà a ser el fisioterapeuta de Anna Puig.');
    http.expectNone('/api/bo/patients/p1/physio');

    // Amb confirmació, un error de l'API es mostra com a alerta.
    open.mockReturnValue({ afterClosed: () => of(true) });
    element.querySelector<HTMLButtonElement>('[data-testid="assign-physio-save"]')!.click();
    (await nextRequest(http, '/api/bo/patients/p1/physio')).flush(
      {
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'El fisioterapeuta no existeix o no està actiu',
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle(fixture);
    expect(element.querySelector('[role="alert"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="patient-physio"]')?.textContent?.trim()).toBe(
      'Sense assignar',
    );
  });

  it('only shows the name to a physiotherapist', async () => {
    const { fixture, http, element } = await render('PHYSIO', {
      id: 'f1',
      fullName: 'Marta Soler',
    });
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="patient-physio"]')?.textContent?.trim()).toBe(
      'Marta Soler',
    );
    expect(element.querySelector('[data-testid="assign-physio"]')).toBeNull();
    expect(element.querySelector('[data-testid="assign-physio-save"]')).toBeNull();
    http.expectNone((req) => req.url.startsWith('/api/bo/users'));
  });
});
