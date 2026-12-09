import { TestBed } from '@angular/core/testing';
import type { QuestionView } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { RatingSliderComponent } from '../ui/rating-slider.component';
import { encouragement, observationsDraft } from './feedback.page';
import { sessionNotice } from './plan-session.page';
import { QuestionnaireFormComponent } from './questionnaire-form.component';

describe('RatingSliderComponent', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [RatingSliderComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(RatingSliderComponent);
    fixture.componentRef.setInput('label', 'Com valores la sessió?');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const range = element.querySelector<HTMLInputElement>('input[type="range"]')!;
    return { fixture, element, range, slider: fixture.componentInstance };
  }

  it('is a labelled native range that starts without a value', async () => {
    const { element, range, slider } = await render();
    expect(slider.value()).toBeNull();
    expect(element.querySelector('label')?.getAttribute('for')).toBe(range.id);
    expect(range.min).toBe('1');
    expect(range.max).toBe('10');
    expect(range.getAttribute('aria-valuetext')).toBe('Sense valorar');
    expect(element.querySelector('.value')?.textContent).toBe('–');
  });

  it('updates the value and its spoken text', async () => {
    const { fixture, element, range, slider } = await render();
    range.value = '3';
    range.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(slider.value()).toBe(3);
    expect(range.getAttribute('aria-valuetext')).toBe('3 de 10');
    expect(element.querySelector('.value')?.textContent).toBe('3');
    range.value = '10';
    range.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(range.getAttribute('aria-valuetext')).toBe('10 de 10 (Molt bé)');
  });
});

describe('encouragement', () => {
  it('reassures the patient when the physio has been notified', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
    expect(encouragement({ id: 'x', rating: 3, hasDoubt: false, alerted: true })).toContain(
      'fisioterapeuta ho revisarà',
    );
    expect(encouragement({ id: 'x', rating: 9, hasDoubt: false, alerted: false })).toContain(
      'Molt bé',
    );
  });
});

describe('plan texts in other languages', () => {
  it('translates the notices and the observations draft', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    const i18n = TestBed.inject(I18n);
    const session = {
      localDate: '2026-11-16',
      phaseOrder: 0,
      treatment: { id: 't', name: 'Pròtesi de genoll (Fase 1)', phase: 1, pathology: 'Pròtesi' },
    };
    expect(observationsDraft(session, 3, 'es')).toBe(
      'Sobre la sesión del lunes, 16 de noviembre (Pròtesi de genoll (Fase 1), fase 1 del plan), que he valorado con un 3/10: ',
    );
    expect(observationsDraft(session, null, 'en')).toBe(
      'About the session on Monday, 16 November (Pròtesi de genoll (Fase 1), phase 1 of the plan): ',
    );

    i18n.use('es', false);
    expect(encouragement({ id: 'x', rating: 9, hasDoubt: false, alerted: false })).toBe(
      '¡Muy bien! Una sesión más hacia la recuperación.',
    );
    expect(
      sessionNotice(
        { ...session, status: 'PENDING' } as Parameters<typeof sessionNotice>[0],
        '2026-11-10',
      ),
    ).toBe('Esta sesión es para el lunes, 16 de noviembre. Ahora puedes repasar los ejercicios.');
    i18n.use('ca', false);
    expect(
      sessionNotice({ ...session, status: 'DONE' } as Parameters<typeof sessionNotice>[0], 'x'),
    ).toBe('Sessió feta. Bona feina!');
  });
});

describe('QuestionnaireFormComponent', () => {
  const QUESTIONS: QuestionView[] = [
    { id: 'pain', type: 'SCALE', label: 'Quant dolor tens?', required: true, min: 1, max: 10 },
    { id: 'visits', type: 'YES_NO', label: 'Visites presencials?', required: true },
    { id: 'notes', type: 'TEXT', label: 'Què milloraries?', required: false },
    {
      id: 'mood',
      type: 'SINGLE_CHOICE',
      label: 'Com estàs?',
      required: false,
      options: [
        { value: 'good', label: 'Bé' },
        { value: 'bad', label: 'Malament' },
      ],
    },
  ];

  async function render() {
    await TestBed.configureTestingModule({
      imports: [QuestionnaireFormComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(QuestionnaireFormComponent);
    fixture.componentRef.setInput('questions', QUESTIONS);
    await fixture.whenStable();
    const submitted: unknown[] = [];
    fixture.componentInstance.submitted.subscribe((a) => submitted.push(a));
    return {
      fixture,
      form: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
      submitted,
    };
  }

  it('renders every question type with its label', async () => {
    const { element } = await render();
    expect(element.querySelector('input[type="range"]')).not.toBeNull();
    expect(element.querySelector('legend')?.textContent).toBe('2. Visites presencials?');
    expect(element.querySelector('textarea')).not.toBeNull();
    expect(element.textContent).toContain('3. Què milloraries? (opcional)');
    expect(element.querySelectorAll('input[type="radio"]')).toHaveLength(2);
  });

  it('flags missing answers and only submits valid ones', async () => {
    const { fixture, form, element, submitted } = await render();
    form.submit();
    await fixture.whenStable();
    expect(form.invalid()).toEqual(['pain', 'visits']);
    expect(element.querySelector('[role="alert"]')).not.toBeNull();
    expect(submitted).toEqual([]);

    form.set('pain', 4);
    form.set('visits', false);
    const textarea = element.querySelector('textarea')!;
    textarea.value = 'Més vídeos';
    textarea.dispatchEvent(new Event('input'));
    element.querySelector<HTMLInputElement>('input[value="good"]')!.click();
    await fixture.whenStable();
    expect(form.invalid()).toEqual([]);
    form.submit();
    expect(submitted).toEqual([{ pain: 4, visits: false, notes: 'Més vídeos', mood: 'good' }]);
  });
});
