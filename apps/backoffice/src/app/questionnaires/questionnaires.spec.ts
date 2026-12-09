import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { BoQuestionnaireVersion, QuestionTemplate } from '@e-rehab/shared';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import {
  emptyQuestion,
  emptyText,
  errorText,
  nextVersion,
  type QuestionnaireDraft,
  serverErrorPaths,
  toDraft,
  toInput,
  toTemplate,
  validateQuestionnaire,
  validateQuestions,
} from './questionnaire-builder';
import { QuestionnairesPage } from './questionnaires.page';

const scale: QuestionTemplate = {
  id: 'pain',
  type: 'SCALE',
  label: { ca: 'Dolor', es: 'Dolor' },
  required: true,
  min: 0,
  max: 10,
  minLabel: { ca: 'Gens' },
  maxLabel: { ca: 'Molt' },
};
const choice: QuestionTemplate = {
  id: 'visits',
  type: 'SINGLE_CHOICE',
  label: { ca: 'Visites presencials' },
  required: false,
  options: [
    { value: 'none', label: { ca: 'Cap' } },
    { value: 'some', label: { ca: 'Alguna' } },
  ],
};

describe('validateQuestions (the same rules as the API)', () => {
  it('accepts a well-formed questionnaire', () => {
    const text: QuestionTemplate = {
      id: 'comments',
      type: 'TEXT',
      label: { ca: 'Comentaris' },
      required: false,
      maxLength: 500,
    };
    const yesNo: QuestionTemplate = {
      id: 'again',
      type: 'YES_NO',
      label: { ca: 'Repetiries?' },
      required: true,
    };
    expect(validateQuestions([scale, choice, text, yesNo])).toEqual([]);
  });

  it('needs between 1 and 40 questions', () => {
    expect(validateQuestions([])).toEqual(['questions']);
    const many = Array.from({ length: 41 }, (_, i) => ({ ...scale, id: `q${i}` }));
    expect(validateQuestions(many)).toEqual(['questions']);
  });

  it('checks ids, types, labels and the required flag', () => {
    expect(
      validateQuestions([
        { ...scale, id: 'Dolor' },
        { ...scale, id: 'pain' },
        { ...scale, id: 'pain' },
        { ...scale, id: 'x', type: 'RANGE' as never },
        { ...scale, id: 'y', label: { ca: '  ' } },
        { ...scale, id: 'z', required: 'yes' as never },
      ]),
    ).toEqual([
      'questions.0.id',
      'questions.2.id',
      'questions.3.type',
      'questions.4.label',
      'questions.5.required',
    ]);
  });

  it('checks the scale range, the text length and the options', () => {
    expect(validateQuestions([{ ...scale, min: 5, max: 5 }])).toEqual(['questions.0.max']);
    expect(validateQuestions([{ ...scale, min: -1 }])).toEqual(['questions.0.max']);
    expect(validateQuestions([{ ...scale, max: 101 }])).toEqual(['questions.0.max']);
    expect(validateQuestions([{ ...scale, min: undefined, max: undefined }])).toEqual([]);
    const text: QuestionTemplate = { id: 't', type: 'TEXT', label: { ca: 'T' }, required: true };
    expect(validateQuestions([{ ...text, maxLength: 0 }])).toEqual(['questions.0.maxLength']);
    expect(validateQuestions([{ ...text, maxLength: 4001 }])).toEqual(['questions.0.maxLength']);
    expect(validateQuestions([{ ...choice, options: [choice.options![0]!] }])).toEqual([
      'questions.0.options',
    ]);
    expect(
      validateQuestions([
        {
          ...choice,
          options: [
            { value: 'a', label: { ca: 'A' } },
            { value: 'a', label: { ca: '' } },
          ],
        },
      ]),
    ).toEqual(['questions.0.options', 'questions.0.options.1']);
  });
});

describe('questionnaire builder', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  const draft = (questions = [toDraft(scale)]): QuestionnaireDraft => ({
    version: '1.1',
    title: { ...emptyText(), ca: 'Qüestionari final' },
    questions,
  });

  it('round-trips the templates and keeps only the fields of each type', () => {
    expect(toTemplate(toDraft(scale))).toEqual(scale);
    expect(toTemplate(toDraft(choice))).toEqual(choice);
    // En canviar de tipus, els camps de l'anterior no s'envien.
    expect(toTemplate({ ...toDraft(scale), type: 'YES_NO' })).toEqual({
      id: 'pain',
      type: 'YES_NO',
      label: { ca: 'Dolor', es: 'Dolor' },
      required: true,
    });
    expect(toInput(draft())).toEqual({
      version: '1.1',
      title: { ca: 'Qüestionari final' },
      questions: [scale],
    });
  });

  it('suggests the next version', () => {
    expect(nextVersion('1.0')).toBe('1.1');
    expect(nextVersion('2.3.1')).toBe('2.4');
    expect(nextVersion(null)).toBe('1.0');
  });

  it('adds the version format, the title and the scale end labels', () => {
    expect(validateQuestionnaire(draft())).toEqual([]);
    expect(validateQuestionnaire({ ...draft(), version: 'v2' })).toEqual(['version']);
    expect(validateQuestionnaire(draft(), ['1.0', '1.1'])).toEqual(['version.taken']);
    expect(validateQuestionnaire({ ...draft(), title: emptyText() })).toEqual(['title']);
    const question = {
      ...toDraft(scale),
      maxLabel: { ca: '', es: 'Mucho', en: '' },
    };
    expect(validateQuestionnaire(draft([question]))).toEqual(['questions.0.maxLabel']);
    expect(validateQuestionnaire(draft([emptyQuestion('SINGLE_CHOICE')]))).toEqual([
      'questions.0.id',
      'questions.0.label',
      'questions.0.options',
      'questions.0.options.0',
      'questions.0.options.1',
    ]);
  });

  it('explains each error in the active language', () => {
    expect(errorText('version.taken')).toBe('Aquesta versió ja existeix: tria’n una altra.');
    expect(errorText('questions')).toBe('Hi ha d’haver entre 1 i 40 preguntes.');
    expect(errorText('questions.1.max')).toContain('Pregunta 2: l’escala');
    expect(errorText('questions.0.options.2')).toContain('Pregunta 1, opció 3');
    expect(errorText('questions.0.weird')).toBe('Revisa el camp questions.0.weird.');
    TestBed.inject(I18n).use('en', false);
    expect(errorText('questions.0.label')).toBe(
      'Question 1: the question text is required in Catalan.',
    );
    TestBed.inject(I18n).use('ca', false);
  });

  it('reads the paths of the API errors', () => {
    const error = (status: number, details: Record<string, unknown>) =>
      new HttpErrorResponse({
        status,
        error: { statusCode: status, code: 'VALIDATION_FAILED', message: 'x', details },
      });
    expect(serverErrorPaths(error(400, { fields: ['questions.0.max'] }))).toEqual([
      'questions.0.max',
    ]);
    expect(serverErrorPaths(error(400, { fields: { version: ['matches'] } }))).toEqual(['version']);
    expect(serverErrorPaths(error(409, { field: 'version' }))).toEqual(['version.taken']);
    expect(serverErrorPaths(new Error('x'))).toEqual([]);
  });
});

describe('QuestionnairesPage', () => {
  const v1: BoQuestionnaireVersion = {
    id: 'q1',
    kind: 'FINAL',
    version: '1.0',
    title: { ca: 'Qüestionari final' },
    questions: [scale, choice],
    active: true,
    createdAt: '2026-11-01T09:00:00.000Z',
    responses: 3,
  };

  async function nextRequest(http: HttpTestingController, url: string): Promise<TestRequest> {
    for (let attempt = 0; attempt < 50; attempt++) {
      TestBed.tick();
      const [request] = http.match(url);
      if (request) return request;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    throw new Error(`No s'ha fet la petició ${url}`);
  }

  it('builds a new version from the current one and publishes it', async () => {
    await TestBed.configureTestingModule({
      imports: [QuestionnairesPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(QuestionnairesPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    (await nextRequest(http, '/api/bo/questionnaires')).flush([v1]);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[data-testid="questionnaire-current"]')?.textContent).toContain(
      'Versió 1.0',
    );
    expect(element.textContent).toContain('3 respostes');

    element.querySelector<HTMLButtonElement>('[data-testid="questionnaire-new"]')!.click();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    expect(page.form.controls.version.value).toBe('1.1');
    expect(page.form.controls.questions.length).toBe(2);

    // La versió ja existeix: no s'envia i es diu per què.
    page.form.controls.version.setValue('1.0');
    element.querySelector<HTMLButtonElement>('[data-testid="questionnaire-publish"]')!.click();
    await fixture.whenStable();
    http.expectNone('/api/bo/questionnaires/final');
    expect(element.querySelector('[data-testid="questionnaire-errors"]')?.textContent).toContain(
      'Aquesta versió ja existeix',
    );

    page.form.controls.version.setValue('1.1');
    element.querySelector<HTMLButtonElement>('[data-testid="question-add"]')!.click();
    await fixture.whenStable();
    const added = page.form.controls.questions.at(2);
    added.patchValue({ id: 'again', type: 'YES_NO', label: { ca: 'Ho tornaries a fer?' } });
    element.querySelector<HTMLButtonElement>('[data-testid="questionnaire-preview"]')!.click();
    await fixture.whenStable();
    expect(
      element.querySelector('[data-testid="questionnaire-preview-panel"]')?.textContent,
    ).toContain('Ho tornaries a fer?');

    element.querySelector<HTMLButtonElement>('[data-testid="questionnaire-publish"]')!.click();
    const request = http.expectOne({ method: 'POST', url: '/api/bo/questionnaires/final' });
    expect(request.request.body).toEqual({
      version: '1.1',
      title: { ca: 'Qüestionari final' },
      questions: [
        scale,
        choice,
        { id: 'again', type: 'YES_NO', label: { ca: 'Ho tornaries a fer?' }, required: true },
      ],
    });
    request.flush({ ...v1, id: 'q2', version: '1.1', responses: 0 });
    (await nextRequest(http, '/api/bo/questionnaires')).flush([
      { ...v1, id: 'q2', version: '1.1', responses: 0 },
      { ...v1, active: false },
    ]);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="questionnaire-publish"]')).toBeNull();
    expect(element.textContent).toContain('Versions anteriors');
  });
});
