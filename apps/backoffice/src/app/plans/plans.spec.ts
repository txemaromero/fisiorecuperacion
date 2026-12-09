import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { AlertView, BoFeedbackView } from '@e-rehab/shared';
import { alertSummary } from '../alerts/alerts.page';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { NewPlanPage } from './new-plan.page';
import {
  alertTypeLabel,
  answerLabel,
  scheduleLabel,
  shortDate,
  WEEKDAY_OPTIONS,
} from './plan-labels';
import { RatingsChartComponent } from './ratings-chart.component';

const feedback = (day: number, rating: number, hasDoubt = false): BoFeedbackView => ({
  sessionId: `s${day}`,
  localDate: `2026-11-${String(day).padStart(2, '0')}`,
  treatmentName: 'Pròtesi de genoll (Fase 1)',
  rating,
  hasDoubt,
  comment: null,
  attachments: [],
});

describe('RatingsChartComponent', () => {
  async function render(items: BoFeedbackView[]) {
    await TestBed.configureTestingModule({
      imports: [RatingsChartComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(RatingsChartComponent);
    fixture.componentRef.setInput('feedback', items);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('draws one focusable column per rating, with an accessible name', async () => {
    const { element } = await render([feedback(9, 7), feedback(10, 3), feedback(11, 8, true)]);
    const bars = Array.from(element.querySelectorAll('g.bar'));
    expect(bars).toHaveLength(3);
    expect(bars.map((b) => b.getAttribute('aria-label'))).toEqual([
      '09/11/2026: 7 de 10',
      '10/11/2026: 3 de 10',
      '11/11/2026: 8 de 10, amb dubte',
    ]);
    expect(bars.every((b) => b.getAttribute('tabindex') === '0')).toBe(true);
    expect(element.textContent).toContain('Alerta ≤ 4');
  });

  it('shows the tooltip on focus', async () => {
    const { fixture, element } = await render([feedback(9, 7), feedback(10, 3)]);
    element.querySelectorAll('g.bar')[1]!.dispatchEvent(new FocusEvent('focus'));
    await fixture.whenStable();
    expect(element.querySelector('.tooltip')?.textContent).toContain('3/10');
    expect(element.querySelector('.tooltip')?.textContent).toContain('10/11/2026');
  });

  it('says so when there is nothing to draw', async () => {
    const { element } = await render([]);
    expect(element.querySelector('svg')).toBeNull();
    expect(element.textContent).toContain('Encara no hi ha cap valoració');
  });
});

describe('labels', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('describes schedules, answers and alerts', () => {
    expect(scheduleLabel([1, 3, 5], '18:00')).toBe('dl, dc, dv a les 18:00');
    expect(scheduleLabel([1, 2, 3, 4, 5, 6, 7], '09:30')).toBe('cada dia a les 09:30');
    expect(answerLabel(true)).toBe('Sí');
    expect(answerLabel(undefined)).toBe('—');
    const alert: AlertView = {
      id: 'a',
      type: 'LOW_RATING',
      status: 'OPEN',
      createdAt: '2026-11-16T17:30:00.000Z',
      patient: { id: 'p', fullName: 'Anna Puig' },
      details: { treatment: 'Pròtesi', localDate: '2026-11-16', rating: 3, hasDoubt: false },
      resolvedAt: null,
      resolutionAction: null,
      resolutionNote: null,
    };
    expect(alertSummary(alert)).toBe('Pròtesi · 16/11/2026 · valoració 3/10');
    expect(alertSummary({ ...alert, type: 'MISSED_SESSIONS', details: { count: 3 } })).toBe(
      '3 sessions perdudes seguides',
    );
  });

  it('follows the active language', () => {
    const i18n = TestBed.inject(I18n);
    expect(alertTypeLabel('LOW_RATING')).toBe('Valoració baixa');
    i18n.use('es', false);
    expect(scheduleLabel([1, 3, 5], '18:00')).toBe('lun, mié, vie a las 18:00');
    expect(alertTypeLabel('LOW_RATING')).toBe('Valoración baja');
    expect(WEEKDAY_OPTIONS[0]!.long).toBe('Lunes');
    i18n.use('en', false);
    expect(scheduleLabel([1, 2, 3, 4, 5, 6, 7], '09:30')).toBe('every day at 09:30');
    expect(answerLabel(false)).toBe('No');
    expect(shortDate('2026-11-09')).toBe('09/11/2026');
    i18n.use('ca', false);
  });
});

describe('NewPlanPage', () => {
  it('builds the request from the form and requires a treatment', async () => {
    await TestBed.configureTestingModule({
      imports: [NewPlanPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(NewPlanPage);
    fixture.componentRef.setInput('id', 'patient-1');
    fixture.detectChanges();
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('/api/bo/patients/patient-1').flush({ id: 'patient-1', fullName: 'Anna Puig' });
    http.expectOne('/api/bo/catalog/treatments?status=PUBLISHED').flush([]);
    await fixture.whenStable();

    const page = fixture.componentInstance;
    expect(page.form.invalid).toBe(true);
    await page.save();
    expect(page.form.controls.phases.at(0).controls.treatmentId.touched).toBe(true);
    http.expectNone('/api/bo/plans');

    page.form.controls.startDate.setValue('2026-11-23');
    page.form.controls.phases.at(0).controls.treatmentId.setValue('t1');
    page.addPhase();
    page.form.controls.phases.at(1).patchValue({
      treatmentId: 't2',
      durationDays: 28,
      weekdays: [5, 1],
      advanceAfterSessions: 10,
    });
    expect(page.input()).toEqual({
      patientId: 'patient-1',
      goal: undefined,
      startDate: '2026-11-23',
      phases: [
        {
          treatmentId: 't1',
          durationDays: 14,
          weekdays: [1, 3, 5],
          suggestedTime: '18:00',
          advanceAfterSessions: null,
        },
        {
          treatmentId: 't2',
          durationDays: 28,
          weekdays: [1, 5],
          suggestedTime: '18:00',
          advanceAfterSessions: 10,
        },
      ],
    });

    // Els selectors hi deixen un Date: s'envia en text (ADR-092).
    page.form.controls.startDate.setValue(new Date(2026, 10, 30));
    page.form.controls.phases.at(0).controls.suggestedTime.setValue(new Date(2026, 10, 30, 7, 5));
    expect(page.input()).toMatchObject({
      startDate: '2026-11-30',
      phases: [{ suggestedTime: '07:05' }, { suggestedTime: '18:00' }],
    });
  });
});
