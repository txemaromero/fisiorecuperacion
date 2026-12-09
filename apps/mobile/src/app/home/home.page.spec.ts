import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { APP_NAME, type MeSummary, type PlanView } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { adherenceLabel, HomePage, phaseSummary } from './home.page';

const PLAN: PlanView = {
  id: 'p1',
  status: 'ACTIVE',
  goal: null,
  startDate: '2026-11-09',
  endDate: '2026-12-27',
  patient: { id: 'u1', fullName: 'Anna Puig' },
  physio: { id: 'f1', fullName: 'Marta Riera' },
  phases: [],
  currentPhase: {
    id: 'ph1',
    order: 0,
    treatment: {
      id: 't1',
      name: 'Pròtesi de genoll (Fase 1)',
      pathology: 'Pròtesi de genoll',
      phase: 1,
    },
    startDate: '2026-11-09',
    durationDays: 21,
    weekdays: [1, 3, 5],
    suggestedTime: '18:00',
    maxSessions: null,
    advanceAfterSessions: null,
    completedAt: null,
    current: true,
  },
  progress: { done: 8, missed: 2, scheduledToDate: 10, total: 33, adherence: 0.8, streak: 3 },
  finalQuestionnaire: { requested: false, answered: false },
  decision: null,
};
PLAN.phases = [PLAN.currentPhase!, { ...PLAN.currentPhase!, id: 'ph2', order: 1, current: false }];

describe('HomePage', () => {
  it('shows the brand, the tagline and the profile button', async () => {
    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(HomePage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toBe(APP_NAME);
    expect(element.querySelector('.brand p')?.textContent).toBe('FISIOTERÀPIA ONLINE');
    // La navegació real al perfil es comprova amb Playwright (a jsdom el web component no es renderitza).
    // Ionic trasllada aria-label al botó intern del shadow DOM.
    expect(element.querySelector('ion-button.profile')).not.toBeNull();
  });

  it('shows today, the progress of the plan and the final questionnaire to a patient', async () => {
    await TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        {
          provide: AuthStore,
          useValue: { user: signal({ id: 'u1', fullName: 'Anna Puig', role: 'PATIENT' }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    TestBed.tick();
    const summary: MeSummary = {
      today: [
        {
          id: 's1',
          planId: 'p1',
          scheduledAt: '2026-11-19T17:00:00.000Z',
          localDate: '2026-11-19',
          localTime: '18:00',
          status: 'PENDING',
          treatment: { id: 't1', name: 'Pròtesi de genoll (Fase 1)', phase: 1 },
          phaseOrder: 0,
          feedback: null,
        },
      ],
      next: null,
      plans: [PLAN],
      pendingQuestionnaires: [
        {
          planId: 'p2',
          treatmentName: 'Lumbàlgia',
          questionnaire: { id: 'q', kind: 'FINAL', version: '1', title: 'Final', questions: [] },
        },
      ],
    };
    TestBed.inject(HttpTestingController).expectOne('/api/me/summary').flush(summary);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const today = element.querySelector('[data-testid="today"]')!;
    expect(today.textContent).toContain('18:00');
    expect(today.textContent).toContain('Pendent');
    expect(today.querySelector('ion-button')?.textContent).toContain('Començar sessió');
    expect(element.textContent).toContain('Fase 1 de 2 · Pròtesi de genoll (Fase 1)');
    expect(element.textContent).toContain('8 de 33');
    expect(element.textContent).toContain('3 dies');
    expect(element.textContent).toContain('80 %');
    expect(element.textContent).toContain('Respondre el qüestionari');
  });

  it('formats the phase and the adherence', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    const i18n = TestBed.inject(I18n);
    expect(phaseSummary(PLAN)).toBe('Fase 1 de 2 · Pròtesi de genoll (Fase 1)');
    expect(adherenceLabel(PLAN)).toBe('80 %');
    expect(adherenceLabel({ ...PLAN, progress: { ...PLAN.progress, adherence: null } })).toBe('–');

    i18n.use('en', false);
    expect(phaseSummary(PLAN)).toBe('Phase 1 of 2 · Pròtesi de genoll (Fase 1)');
    expect(adherenceLabel(PLAN)).toBe('80%');
    i18n.use('ca', false);
  });
});
