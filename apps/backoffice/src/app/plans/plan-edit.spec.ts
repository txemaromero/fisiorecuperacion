import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { BoCatalogExercise, BoPlanDetail, ExerciseLoad, PlanPhaseView } from '@e-rehab/shared';
import { provideI18nTesting } from '../i18n/testing';
import {
  keptOverrides,
  loadOverride,
  loadRowForm,
  phaseEditForm,
  phaseOverrides,
  phaseUpdate,
} from './plan-edit';
import { PlanEditPage } from './plan-edit.page';

const phase = (overrides: Partial<PlanPhaseView> = {}): PlanPhaseView => ({
  id: 'ph1',
  order: 0,
  treatment: { id: 't1', name: 'Pròtesi de genoll (Fase 1)', pathology: 'Pròtesi', phase: 1 },
  startDate: '2026-11-02',
  durationDays: 14,
  weekdays: [1, 3, 5],
  suggestedTime: '18:00',
  maxSessions: null,
  advanceAfterSessions: null,
  completedAt: null,
  current: true,
  ...overrides,
});

const plan = (
  phases: PlanPhaseView[],
  overrides: BoPlanDetail['overrides'] = [],
): BoPlanDetail => ({
  id: 'plan-1',
  status: 'ACTIVE',
  goal: 'Tornar a caminar sense crosses',
  startDate: '2026-11-02',
  endDate: '2026-12-14',
  patient: { id: 'p1', fullName: 'Anna Puig' },
  physio: { id: 'f1', fullName: 'Marta Soler' },
  phases,
  currentPhase: phases.find((p) => p.current) ?? null,
  progress: { done: 3, missed: 1, scheduledToDate: 4, total: 18, adherence: 0.75, streak: 2 },
  finalQuestionnaire: { requested: false, answered: false },
  decision: null,
  sessions: [],
  feedback: [],
  finalResponses: [],
  overrides,
});

const exercise = (id: string, title: string, defaultLoad: BoCatalogExercise['defaultLoad']) =>
  ({ id, title: { ca: title }, defaultLoad, status: 'PUBLISHED' }) as BoCatalogExercise;

describe('plan editor helpers', () => {
  it('keeps only the load fields that differ from the catalogue', () => {
    expect(loadOverride({ sets: 3, reps: 10 }, { sets: 3, reps: 15, restSec: null })).toEqual({
      reps: 15,
    });
    expect(loadOverride({ sets: 3 }, { sets: null, durationSec: 30, restSec: 0 })).toEqual({
      durationSec: 30,
      restSec: 0,
    });
    expect(loadOverride({ sets: 3 }, {})).toEqual({});
  });

  it('builds the phase update, with the loads only when they are being adjusted', () => {
    const form = phaseEditForm(phase({ maxSessions: 12 }));
    form.patchValue({ weekdays: [5, 1, 2], maxSessions: null, advanceAfterSessions: 8 });
    form.controls.loads.push(loadRowForm('e1'));
    form.controls.loads.push(loadRowForm('e2'));
    form.controls.loads.at(0).patchValue({ sets: 2, reps: 10 });
    const defaults = new Map([
      ['e1', { sets: 3, reps: 10 }],
      ['e2', { durationSec: 30 }],
    ]);

    const schedule = {
      durationDays: 14,
      weekdays: [1, 2, 5],
      suggestedTime: '18:00',
      maxSessions: null,
      advanceAfterSessions: 8,
    };
    expect(phaseUpdate(form.getRawValue(), defaults)).toEqual(schedule);

    form.controls.adjustLoads.setValue(true);
    expect(phaseUpdate(form.getRawValue(), defaults)).toEqual({
      ...schedule,
      overrides: [{ exerciseId: 'e1', load: { sets: 2 } }],
    });
    // Sense els exercicis carregats no s'envien ajustos (l'API els substituiria tots).
    expect(phaseUpdate(form.getRawValue(), null)).toEqual(schedule);
  });

  it('keeps the adjustments of exercises that are no longer published', () => {
    const current = phaseOverrides(
      [
        { phaseId: 'ph1', exerciseId: 'e1', load: { sets: 2 } },
        { phaseId: 'ph1', exerciseId: 'e3', load: { reps: 20, restSec: 30 } },
      ],
      'ph1',
    );
    const kept = keptOverrides(current, ['e1', 'e2']);
    expect(kept).toEqual([{ exerciseId: 'e3', load: { reps: 20, restSec: 30 } }]);

    const form = phaseEditForm(phase());
    form.controls.adjustLoads.setValue(true);
    form.controls.loads.push(loadRowForm('e1', current.get('e1')));
    form.controls.loads.push(loadRowForm('e2'));
    const defaults = new Map<string, ExerciseLoad>([
      ['e1', { sets: 3 }],
      ['e2', { reps: 12 }],
    ]);
    expect(phaseUpdate(form.getRawValue(), defaults, kept).overrides).toEqual([
      { exerciseId: 'e1', load: { sets: 2 } },
      { exerciseId: 'e3', load: { reps: 20, restSec: 30 } },
    ]);
    // Si l'exercici torna a ser a la llista, mana el que s'hi ha editat.
    expect(
      phaseUpdate(form.getRawValue(), new Map([...defaults, ['e3', {}]]), kept).overrides,
    ).toEqual([{ exerciseId: 'e1', load: { sets: 2 } }]);
  });

  it('reads the current load adjustments of a phase', () => {
    const overrides: BoPlanDetail['overrides'] = [
      { phaseId: 'ph1', exerciseId: 'e1', load: { sets: 2, reps: 15, unknown: 9 } },
      { phaseId: 'ph2', exerciseId: 'e1', load: { sets: 4 } },
    ];
    expect([...phaseOverrides(overrides, 'ph1')]).toEqual([['e1', { sets: 2, reps: 15 }]]);
    expect(phaseOverrides(overrides, 'ph3').size).toBe(0);
  });

  it('validates the schedule and the load limits', () => {
    const form = phaseEditForm(phase());
    form.patchValue({ durationDays: 0, weekdays: [], suggestedTime: '25:00' });
    expect(form.controls.durationDays.invalid).toBe(true);
    expect(form.controls.weekdays.invalid).toBe(true);
    expect(form.controls.suggestedTime.invalid).toBe(true);
    const row = loadRowForm('e1');
    row.patchValue({ sets: 21, restSec: 0, reps: 2.5 });
    expect(row.controls.sets.invalid).toBe(true);
    expect(row.controls.restSec.valid).toBe(true);
    expect(row.controls.reps.hasError('integer')).toBe(true);
  });
});

describe('PlanEditPage', () => {
  async function render(phases: PlanPhaseView[], overrides: BoPlanDetail['overrides'] = []) {
    await TestBed.configureTestingModule({
      imports: [PlanEditPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PlanEditPage);
    fixture.componentRef.setInput('id', 'plan-1');
    fixture.detectChanges();
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/bo/plans/plan-1').flush(plan(phases, overrides));
    await fixture.whenStable();
    return { fixture, http, element: fixture.nativeElement as HTMLElement };
  }

  /** Els exercicis de la fase s'acaben de preparar uns quants torns després de l'última resposta. */
  async function untilReady(editor: { exercisesState: () => string }) {
    for (let i = 0; i < 20 && editor.exercisesState() !== 'ready'; i++) {
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  /** Les peticions encadenades surten després d'uns quants torns de microtasques. */
  async function respond(http: HttpTestingController, url: string, body: object) {
    for (let i = 0; i < 20; i++) {
      const [req] = http.match(url);
      if (req) {
        req.flush(body);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve));
    }
    throw new Error(`Cap petició a ${url}`);
  }

  it('edits a phase schedule and its exercise loads', async () => {
    const done = phase({ completedAt: '2026-11-16T10:00:00.000Z', current: false });
    const next = phase({
      id: 'ph2',
      order: 1,
      treatment: { id: 't2', name: 'Pròtesi de genoll (Fase 2)', pathology: 'Pròtesi', phase: 2 },
      startDate: '2026-11-17',
    });
    const { fixture, http, element } = await render([done, next]);
    expect(element.querySelector('h1')?.textContent).toContain('Editar el pla de Anna Puig');
    expect(element.textContent).toContain('només regeneren les sessions futures pendents');
    expect(element.textContent).toContain('Aquesta fase va acabar el 16/11/2026');
    expect(element.querySelector('[data-testid="plan-phase-save-1"]')).toBeNull();

    const page = fixture.componentInstance;
    const editor = page['editors']()[1]!;
    editor.form.patchValue({ durationDays: 21, weekdays: [2, 4] });
    editor.form.controls.adjustLoads.setValue(true);
    void page.toggleLoads(editor);
    await respond(http, '/api/bo/catalog/treatments/t2', { id: 't2', exerciseIds: ['e1', 'e2'] });
    await respond(http, '/api/bo/catalog/exercises/e1', exercise('e1', 'Esquat', { sets: 3 }));
    await respond(
      http,
      '/api/bo/catalog/exercises/e2',
      exercise('e2', 'Pont de glutis', { reps: 12 }),
    );
    await untilReady(editor);
    await fixture.whenStable();
    expect(element.querySelectorAll('fieldset legend')[0]?.textContent).toContain('Esquat');
    expect(element.textContent).toContain('Catàleg: 12');
    editor.form.controls.loads.at(1).patchValue({ reps: 8 });

    (element.querySelector('[data-testid="plan-phase-save-2"]') as HTMLButtonElement).click();
    const req = http.expectOne('/api/bo/plans/plan-1/phases/ph2');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({
      durationDays: 21,
      weekdays: [2, 4],
      suggestedTime: '18:00',
      maxSessions: null,
      advanceAfterSessions: null,
      overrides: [{ exerciseId: 'e2', load: { reps: 8 } }],
    });
    req.flush(plan([done, { ...next, durationDays: 21, weekdays: [2, 4] }]));
    await fixture.whenStable();
    expect(editor.form.pristine).toBe(true);
  });

  it('preloads the current load adjustments and keeps them when saving', async () => {
    const { fixture, http, element } = await render(
      [phase()],
      [{ phaseId: 'ph1', exerciseId: 'e2', load: { reps: 8, restSec: 45 } }],
    );
    // La fase ja té ajustos: la casella surt marcada i els exercicis es carreguen sols.
    const editor = fixture.componentInstance['editors']()[0]!;
    expect(editor.form.controls.adjustLoads.value).toBe(true);
    await respond(http, '/api/bo/catalog/treatments/t1', { id: 't1', exerciseIds: ['e1', 'e2'] });
    await respond(http, '/api/bo/catalog/exercises/e1', exercise('e1', 'Esquat', { sets: 3 }));
    await respond(
      http,
      '/api/bo/catalog/exercises/e2',
      exercise('e2', 'Pont de glutis', { reps: 12 }),
    );
    await untilReady(editor);
    await fixture.whenStable();
    const checkbox = element.querySelector<HTMLInputElement>('mat-checkbox input');
    expect(checkbox?.checked).toBe(true);
    expect(editor.form.controls.loads.getRawValue()).toEqual([
      { exerciseId: 'e1', sets: null, reps: null, durationSec: null, restSec: null, perWeek: null },
      { exerciseId: 'e2', sets: null, reps: 8, durationSec: null, restSec: 45, perWeek: null },
    ]);
    const inputs = element
      .querySelectorAll<HTMLInputElement>('fieldset')[1]!
      .querySelectorAll('input');
    expect(Array.from(inputs).map((input) => input.value)).toEqual(['', '8', '', '45', '']);

    (element.querySelector('[data-testid="plan-phase-save-1"]') as HTMLButtonElement).click();
    const req = http.expectOne('/api/bo/plans/plan-1/phases/ph1');
    expect(req.request.body.overrides).toEqual([
      { exerciseId: 'e2', load: { reps: 8, restSec: 45 } },
    ]);
    req.flush(plan([phase()]));
    await fixture.whenStable();
  });

  it('shows the adjustments of unpublished exercises read-only and keeps them when saving', async () => {
    const { fixture, http, element } = await render(
      [phase()],
      [
        { phaseId: 'ph1', exerciseId: 'e2', load: { reps: 8 } },
        // Encara és al tractament, però en esborrany.
        { phaseId: 'ph1', exerciseId: 'e3', load: { sets: 2 } },
        // Ja no és al tractament.
        { phaseId: 'ph1', exerciseId: 'e9', load: { durationSec: 40, perWeek: 3 } },
      ],
    );
    const editor = fixture.componentInstance['editors']()[0]!;
    await respond(http, '/api/bo/catalog/treatments/t1', {
      id: 't1',
      exerciseIds: ['e1', 'e2', 'e3'],
    });
    await respond(http, '/api/bo/catalog/exercises/e1', exercise('e1', 'Esquat', { sets: 3 }));
    await respond(
      http,
      '/api/bo/catalog/exercises/e2',
      exercise('e2', 'Pont de glutis', { reps: 12 }),
    );
    await respond(http, '/api/bo/catalog/exercises/e3', {
      ...exercise('e3', 'Planxa lateral', { sets: 3 }),
      status: 'DRAFT',
    });
    await untilReady(editor);
    await fixture.whenStable();

    // Només els publicats es poden editar.
    expect(
      Array.from(element.querySelectorAll('fieldset legend')).map((l) => l.textContent?.trim()),
    ).toEqual(['Esquat', 'Pont de glutis']);
    const rows = Array.from(
      element.querySelectorAll<HTMLElement>('[data-testid="plan-unpublished-override"]'),
    );
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Exercici no publicat: Planxa lateral',
      'Exercici no publicat',
    ]);
    expect(rows[0]!.textContent).toContain('Sèries: 2');
    expect(rows[1]!.textContent).toContain('Durada (s): 40 · Dies per setmana: 3');
    expect(rows[0]!.querySelector('input')).toBeNull();
    expect(element.textContent).toContain('l’ajust es conserva en desar la fase');

    editor.form.controls.loads.at(0).patchValue({ sets: 4 });
    (element.querySelector('[data-testid="plan-phase-save-1"]') as HTMLButtonElement).click();
    const req = http.expectOne('/api/bo/plans/plan-1/phases/ph1');
    expect(req.request.body.overrides).toEqual([
      { exerciseId: 'e1', load: { sets: 4 } },
      { exerciseId: 'e2', load: { reps: 8 } },
      { exerciseId: 'e3', load: { sets: 2 } },
      { exerciseId: 'e9', load: { durationSec: 40, perWeek: 3 } },
    ]);
    req.flush(plan([phase()]));
    await fixture.whenStable();
    // Després de desar, els ajustos conservats continuen a la vista.
    expect(element.querySelectorAll('[data-testid="plan-unpublished-override"]')).toHaveLength(2);
  });

  it('saves the goal and the status of the plan', async () => {
    const { fixture, http } = await render([phase()]);
    const page = fixture.componentInstance;
    expect(page.planForm.getRawValue()).toEqual({
      goal: 'Tornar a caminar sense crosses',
      status: 'ACTIVE',
    });
    page.planForm.setValue({ goal: '  Pujar escales  ', status: 'PAUSED' });
    const saving = page.savePlan();
    const req = http.expectOne('/api/bo/plans/plan-1');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ goal: 'Pujar escales', status: 'PAUSED' });
    req.flush({ ...plan([phase()]), goal: 'Pujar escales', status: 'PAUSED' });
    await saving;
    expect(page.planForm.getRawValue().status).toBe('PAUSED');
  });

  it('does not offer editing for a closed plan', async () => {
    await TestBed.configureTestingModule({
      imports: [PlanEditPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PlanEditPage);
    fixture.componentRef.setInput('id', 'plan-1');
    fixture.detectChanges();
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/bo/plans/plan-1')
      .flush({ ...plan([phase()]), status: 'FINISHED' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Aquest pla ja està tancat');
    expect(element.querySelector('form')).toBeNull();
  });
});
