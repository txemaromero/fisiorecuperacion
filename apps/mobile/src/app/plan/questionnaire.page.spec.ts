import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PendingQuestionnaire } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { provideI18nTesting } from '../i18n/testing';
import type { SubmitOutcome } from '../offline/sync-queue';
import { PlanApi } from './plan.api';
import { QuestionnairePage } from './questionnaire.page';

const PENDING: PendingQuestionnaire = {
  planId: 'p1',
  treatmentName: 'Pròtesi de genoll',
  questionnaire: {
    id: 'q1',
    kind: 'FINAL',
    version: '1.0',
    title: 'Com ha anat el tractament?',
    questions: [{ id: 'visits', type: 'YES_NO', label: 'Has anat a visites?', required: true }],
  },
};

describe('QuestionnairePage (ADR-086)', () => {
  async function render(outcome: SubmitOutcome<{ id: string }> = { status: 'queued' }) {
    const pending = {
      value: signal<PendingQuestionnaire[] | undefined>([PENDING]),
      isLoading: signal(false),
      error: signal<unknown>(undefined),
    };
    const respond = vi.fn().mockResolvedValue(outcome);
    await TestBed.configureTestingModule({
      imports: [QuestionnairePage],
      providers: [
        provideRouter([]),
        provideIonicAngular(),
        provideI18nTesting(),
        { provide: PlanApi, useValue: { pendingQuestionnaires: () => pending, respond } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(QuestionnairePage);
    fixture.componentRef.setInput('planId', 'p1');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, pending, respond, page: fixture.componentInstance };
  }

  it('saves the answers offline and says they will be sent with the network back', async () => {
    const { fixture, element, respond, page } = await render({ status: 'queued' });
    expect(element.querySelector('h1')?.textContent).toContain('Com ha anat el tractament?');
    await page.send('q1', { visits: false });
    await fixture.whenStable();
    expect(respond).toHaveBeenCalledWith('q1', 'p1', { visits: false });
    expect(element.querySelector('ion-content p[role="status"]')?.textContent).toContain(
      'Respostes desades sense connexió',
    );
  });

  it('thanks right away when the answers reach the server', async () => {
    const { fixture, element, page } = await render({ status: 'applied', result: { id: 'r1' } });
    await page.send('q1', { visits: true });
    await fixture.whenStable();
    expect(element.querySelector('ion-content p[role="status"]')?.textContent).toContain(
      'El teu fisioterapeuta revisarà les respostes',
    );
  });

  it('says why the questionnaire cannot be shown', async () => {
    const { fixture, element, pending } = await render();
    pending.value.set(undefined);
    pending.error.set(new HttpErrorResponse({ status: 0 }));
    await fixture.whenStable();
    expect(element.querySelector('ion-content p[role="alert"]')?.textContent).toContain(
      "No s'ha pogut connectar amb el servidor",
    );
  });
});
