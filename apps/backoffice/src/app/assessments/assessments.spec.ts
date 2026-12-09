import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  type AssessmentComparison,
  type AssessmentView,
  compareAssessments,
  emptyAssessment,
} from '@e-rehab/shared';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { AssessmentComparisonComponent } from './assessment-comparison.component';
import {
  apiFieldErrors,
  applyFieldErrors,
  assessmentDraft,
  assessmentInput,
  createAssessmentForm,
  muscleStrengthRow,
  patchAssessmentForm,
  rangeOfMotionRow,
} from './assessment-form';
import { AssessmentFormPage } from './assessment-form.page';
import {
  comparisonChangeLabel,
  comparisonDelta,
  comparisonRowLabel,
  comparisonValue,
  danielsLabel,
} from './assessment-labels';
import { newestFirst } from './patient-assessments.component';

const view = (overrides: Partial<AssessmentView> = {}): AssessmentView => ({
  id: 'a1',
  patientId: 'p1',
  kind: 'INITIAL',
  assessedOn: '2026-11-02',
  planId: null,
  physio: { id: 'f1', fullName: 'Marta Soler' },
  data: {
    ...emptyAssessment(),
    rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 90 }],
    muscleStrength: [{ muscle: 'Quàdriceps', side: 'RIGHT', grade: 3 }],
    pain: 7,
    specificScale: { name: 'KOOS', score: 40, max: 100, higherIsBetter: true },
    adherence: { exercisesPerWeek: 3, doubts: 6 },
  },
  notes: 'Molèsties en baixar escales',
  createdAt: '2026-11-02T09:00:00.000Z',
  updatedAt: '2026-11-02T09:00:00.000Z',
  ...overrides,
});

describe('assessment form helpers', () => {
  it('builds the request from the form and back', () => {
    const form = createAssessmentForm('2026-11-02');
    patchAssessmentForm(form, view({ planId: 'plan-1' }));
    expect(form.controls.rangeOfMotion.length).toBe(1);
    expect(form.controls.specificScale.controls.name.value).toBe('KOOS');
    expect(assessmentInput(form.getRawValue())).toEqual({
      ok: true,
      input: {
        kind: 'INITIAL',
        assessedOn: '2026-11-02',
        planId: 'plan-1',
        data: view().data,
        notes: 'Molèsties en baixar escales',
      },
    });
  });

  it('treats a blank specific scale as not assessed and keeps final-only fields for the final', () => {
    const form = createAssessmentForm('2026-11-20');
    form.patchValue({ satisfaction: 9, perceivedImprovement: 8, notes: '   ' });
    expect(assessmentDraft(form.getRawValue())).toMatchObject({
      specificScale: null,
      satisfaction: null,
      perceivedImprovement: null,
    });
    form.controls.kind.setValue('FINAL');
    const result = assessmentInput(form.getRawValue());
    expect(result.ok && result.input.data).toMatchObject({
      satisfaction: 9,
      perceivedImprovement: 8,
    });
    expect(result.ok && result.input.notes).toBeNull();
  });

  it('maps validation errors (client or API) to the form controls', () => {
    const form = createAssessmentForm('2026-11-20');
    form.controls.muscleStrength.push(muscleStrengthRow({ muscle: 'Isquiotibials' }));
    form.controls.rangeOfMotion.push(rangeOfMotionRow({ joint: 'Genoll', movement: 'Flexió' }));
    form.controls.rangeOfMotion.at(0).patchValue({ side: 'LEFT', degrees: 400 });
    form.controls.specificScale.patchValue({ name: 'Lysholm', score: 120, max: 100 });

    const result = assessmentInput(form.getRawValue());
    expect(result).toEqual({
      ok: false,
      errors: [
        'rangeOfMotion.0.degrees',
        'muscleStrength.0.side',
        'muscleStrength.0.grade',
        'specificScale.score',
      ],
    });
    const unmatched = applyFieldErrors(form, [...(result.ok ? [] : result.errors), 'data']);
    expect(unmatched).toEqual(['data']);
    expect(form.get('muscleStrength.0.grade')?.hasError('invalid')).toBe(true);
    expect(form.get('muscleStrength.0.grade')?.touched).toBe(true);
    expect(form.get('specificScale.score')?.invalid).toBe(true);
    expect(form.controls.pain.valid).toBe(true);

    // L'error desapareix quan es corregeix el valor.
    form.get('muscleStrength.0.grade')?.setValue(4);
    expect(form.get('muscleStrength.0.grade')?.valid).toBe(true);

    const apiError = new HttpErrorResponse({
      status: 400,
      error: {
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'Revisa els valors de la valoració',
        details: { fields: ['pain', 'planId'] },
      },
    });
    expect(apiFieldErrors(apiError)).toEqual(['pain', 'planId']);
    expect(apiFieldErrors(new Error('x'))).toEqual([]);
  });

  it('lists the newest assessments first', () => {
    const list = [
      view({ id: 'old' }),
      view({ id: 'new', assessedOn: '2026-12-01' }),
      view({ id: 'same-day-later', createdAt: '2026-11-02T10:00:00.000Z' }),
    ];
    expect(newestFirst(list).map((a) => a.id)).toEqual(['new', 'same-day-later', 'old']);
  });
});

describe('assessment labels', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('says in words whether each change is an improvement', () => {
    const latest = view({
      kind: 'FINAL',
      data: {
        ...view().data,
        rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 120 }],
        pain: 9,
        adherence: { exercisesPerWeek: 3, doubts: 2 },
      },
    }).data;
    const rows = compareAssessments(view().data, latest);
    const rom = rows.find((r) => r.metric === 'rangeOfMotion')!;
    const pain = rows.find((r) => r.metric === 'pain')!;
    const doubts = rows.find((r) => r.metric === 'doubts')!;
    const perWeek = rows.find((r) => r.metric === 'exercisesPerWeek')!;
    const satisfaction = rows.find((r) => r.metric === 'satisfaction')!;

    expect(comparisonChangeLabel(rom)).toBe('Millora');
    expect(comparisonChangeLabel(pain)).toBe('Empitjora');
    expect(comparisonChangeLabel(doubts)).toBe('Millora');
    expect(comparisonChangeLabel(perWeek)).toBe('Sense canvis');
    expect(comparisonChangeLabel(satisfaction)).toBe('Sense dades');

    expect(comparisonRowLabel(rom)).toBe('Balanç articular: Genoll · Flexió (dret)');
    expect(comparisonRowLabel(rows.find((r) => r.metric === 'muscleStrength')!)).toBe(
      'Balanç muscular: Quàdriceps (dret)',
    );
    expect(comparisonRowLabel(rows.find((r) => r.metric === 'specificScale')!)).toBe(
      'Escala específica: KOOS',
    );
    expect(comparisonRowLabel(pain)).toBe('Dolor');

    expect(comparisonValue(rom, 120)).toBe('120°');
    expect(comparisonValue(pain, 9)).toBe('9/10');
    expect(comparisonValue({ metric: 'muscleStrength' }, 4)).toBe('4/5');
    expect(comparisonValue({ metric: 'specificScale' }, 62, 100)).toBe('62/100');
    expect(comparisonValue(pain, null)).toBe('—');
    expect(comparisonDelta(rom)).toBe('+30°');
    expect(comparisonDelta({ metric: 'doubts', delta: -4 })).toBe('−4');
    expect(comparisonDelta(perWeek)).toBe('0');
    expect(danielsLabel(3)).toBe('3 · Moviment contra la gravetat');
  });
});

describe('AssessmentComparisonComponent', () => {
  async function render(comparison: AssessmentComparison) {
    await TestBed.configureTestingModule({
      imports: [AssessmentComparisonComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(AssessmentComparisonComponent);
    fixture.componentRef.setInput('comparison', comparison);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the initial and latest values with the difference and the trend in words', async () => {
    const initial = view();
    const latest = view({
      id: 'a2',
      kind: 'FINAL',
      assessedOn: '2026-12-20',
      data: {
        ...view().data,
        rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 125 }],
        pain: 8,
        satisfaction: 9,
      },
    });
    const element = await render({
      initial,
      latest,
      rows: compareAssessments(initial.data, latest.data),
    });
    const table = element.querySelector('[data-testid="assessment-comparison"] table');
    expect(table?.querySelector('caption')?.textContent).toContain(
      'Valoració inicial del 02/11/2026 comparada amb la final del 20/12/2026',
    );
    const rows = Array.from(table!.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th, td')).map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toContainEqual([
      'Balanç articular: Genoll · Flexió (dret)',
      '90°',
      '125°',
      '+35°',
      '▲ Millora',
    ]);
    expect(rows).toContainEqual(['Dolor', '7/10', '8/10', '+1', '▼ Empitjora']);
    expect(rows).toContainEqual(['Satisfacció', '—', '9/10', '—', 'Sense dades']);
    // Les mesures que no s'han valorat a cap de les dues no surten.
    expect(rows.some((row) => row[0] === 'Afectació a la vida diària')).toBe(false);
  });

  it('explains what is missing when there is nothing to compare', async () => {
    const element = await render({ initial: view(), latest: null, rows: [] });
    expect(element.querySelector('table')).toBeNull();
    expect(element.textContent).toContain('Quan hi hagi una valoració de seguiment o final');
  });
});

describe('AssessmentFormPage', () => {
  const buttonWithText = (element: HTMLElement, text: string) =>
    Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

  async function render(assessmentId = 'nova', existing: AssessmentView[] = []) {
    await TestBed.configureTestingModule({
      imports: [AssessmentFormPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(AssessmentFormPage);
    fixture.componentRef.setInput('id', 'p1');
    fixture.componentRef.setInput('assessmentId', assessmentId);
    fixture.detectChanges();
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/bo/patients/p1').flush({ id: 'p1', fullName: 'Anna Puig' });
    http.expectOne('/api/bo/patients/p1/plans').flush([]);
    if (assessmentId !== 'nova') {
      http.expectOne('/api/bo/patients/p1/assessments').flush(existing);
    }
    await fixture.whenStable();
    return { fixture, http, navigate, element: fixture.nativeElement as HTMLElement };
  }

  it('asks for satisfaction and perceived improvement only in the final assessment', async () => {
    const { fixture, element } = await render();
    expect(element.querySelector('h1')?.textContent).toContain(
      'Nova valoració clínica per a Anna Puig',
    );
    expect(element.querySelector('[data-testid="assessment-final"]')).toBeNull();
    expect(element.textContent).not.toContain('Millora percebuda');

    fixture.componentInstance.form.controls.kind.setValue('FINAL');
    await fixture.whenStable();
    const final = element.querySelector('[data-testid="assessment-final"]');
    expect(final?.textContent).toContain('Satisfacció');
    expect(final?.textContent).toContain('Millora percebuda');

    fixture.componentInstance.form.controls.kind.setValue('FOLLOW_UP');
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="assessment-final"]')).toBeNull();
  });

  it('validates on the client and does not send an invalid assessment', async () => {
    const { fixture, http, element } = await render();
    const page = fixture.componentInstance;
    buttonWithText(element, 'Afegir una mesura articular').click();
    await fixture.whenStable();
    expect(element.querySelector('[role="group"][aria-label="Mesura articular 1"]')).not.toBeNull();
    (element.querySelector('[data-testid="assessment-save"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    http.expectNone('/api/bo/patients/p1/assessments');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Revisa els 4 camps marcats.',
    );
    expect(page.form.get('rangeOfMotion.0.joint')?.hasError('invalid')).toBe(true);
    expect(element.querySelectorAll('mat-error').length).toBeGreaterThanOrEqual(4);
  });

  it('sends the assessment and goes back to the patient record', async () => {
    const { fixture, http, navigate } = await render();
    const page = fixture.componentInstance;
    page.form.controls.kind.setValue('FINAL');
    page.form.controls.assessedOn.setValue('2026-12-20');
    page.addRangeOfMotion();
    page.form.controls.rangeOfMotion
      .at(0)
      .setValue({ joint: ' Genoll ', movement: 'Flexió', side: 'RIGHT', degrees: 125 });
    page.addMuscleStrength();
    page.form.controls.muscleStrength
      .at(0)
      .setValue({ muscle: 'Quàdriceps', side: 'BILATERAL', grade: 5 });
    page.form.patchValue({
      pain: 2,
      specificScale: { name: 'DASH', score: 15, max: null, higherIsBetter: false },
      adherence: { exercisesPerWeek: 5, doubts: 1 },
      saturation: { inPersonNeed: 1, externalInfo: null },
      satisfaction: 9,
      perceivedImprovement: 8,
      notes: 'Alta',
    });
    await fixture.whenStable();

    const saving = page.save();
    const req = http.expectOne('/api/bo/patients/p1/assessments');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      kind: 'FINAL',
      assessedOn: '2026-12-20',
      planId: null,
      data: {
        rangeOfMotion: [{ joint: 'Genoll', movement: 'Flexió', side: 'RIGHT', degrees: 125 }],
        muscleStrength: [{ muscle: 'Quàdriceps', side: 'BILATERAL', grade: 5 }],
        pain: 2,
        dailyLifeImpact: null,
        specificScale: { name: 'DASH', score: 15, max: null, higherIsBetter: false },
        adherence: { exercisesPerWeek: 5, doubts: 1 },
        saturation: { inPersonNeed: 1, externalInfo: null },
        satisfaction: 9,
        perceivedImprovement: 8,
      },
      notes: 'Alta',
    });
    req.flush(view({ kind: 'FINAL' }));
    await saving;
    expect(navigate).toHaveBeenCalledWith(['/pacients', 'p1']);
  });

  it('edits an existing assessment with PUT and marks the fields the API rejects', async () => {
    const { fixture, http, navigate } = await render('a1', [view()]);
    const page = fixture.componentInstance;
    expect(page.form.controls.pain.value).toBe(7);
    expect(fixture.nativeElement.querySelector('h1')?.textContent).toContain(
      'Valoració clínica de Anna Puig',
    );

    page.form.controls.pain.setValue(5);
    const saving = page.save();
    const req = http.expectOne('/api/bo/patients/p1/assessments/a1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body.data.pain).toBe(5);
    req.flush(
      {
        statusCode: 400,
        code: 'VALIDATION_FAILED',
        message: 'Revisa els valors de la valoració',
        details: { fields: ['pain'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await saving;
    expect(page.form.controls.pain.hasError('invalid')).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});
