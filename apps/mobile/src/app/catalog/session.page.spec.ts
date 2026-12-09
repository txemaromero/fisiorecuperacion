import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import type { CatalogExercise, CatalogTreatmentDetail } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { ExercisePlayerComponent } from './exercise-player.component';
import { loadLines, SessionPage } from './session.page';

const exercise = (id: string, title: string): CatalogExercise => ({
  id,
  title,
  description: `Descripció de ${title}`,
  precautions: 'Sense dolor.',
  load: { sets: 3, reps: 10 },
  video: { url: `/api/media/${id}.webm`, mimeType: 'video/webm' },
  videoLicense: null,
  thumbnailUrl: null,
  subtitles: [],
  tags: [],
});

const TREATMENT: CatalogTreatmentDetail = {
  id: 't1',
  name: 'Pròtesi de genoll (Fase 1)',
  pathology: 'Pròtesi de genoll',
  phase: 1,
  description: '',
  sources: null,
  zone: { slug: 'genoll', name: 'Genoll' },
  exercises: [exercise('a', 'Primer'), exercise('b', 'Segon'), exercise('c', 'Tercer')],
};

describe('loadLines', () => {
  it('describes the load in plain language', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
    expect(loadLines({ sets: 3, reps: 10, durationSec: 90, restSec: 30, perWeek: 7 })).toEqual([
      { label: 'Sèries', value: '3' },
      { label: 'Repeticions', value: '10' },
      { label: 'Durada', value: '1 min 30 s' },
      { label: 'Descans', value: '30 s' },
      { label: 'Freqüència', value: 'Cada dia' },
    ]);
    expect(loadLines({ perWeek: 3, durationSec: 120 })).toEqual([
      { label: 'Durada', value: '2 min' },
      { label: 'Freqüència', value: '3 dies per setmana' },
    ]);
    expect(loadLines({ perWeek: 1, restSec: 45 })).toEqual([
      { label: 'Descans', value: '45 s' },
      { label: 'Freqüència', value: '1 dia per setmana' },
    ]);
    expect(loadLines({})).toEqual([]);
  });
});

describe('SessionPage', () => {
  async function render(startAt = '') {
    await TestBed.configureTestingModule({
      imports: [SessionPage],
      providers: [
        provideIonicAngular(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SessionPage);
    fixture.componentRef.setInput('id', 't1');
    fixture.componentRef.setInput('exercici', startAt);
    fixture.detectChanges();
    TestBed.tick();
    TestBed.inject(HttpTestingController).expectOne('/api/catalog/treatments/t1').flush(TREATMENT);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const title = () =>
      element.querySelector('[data-testid="exercise-title"]')?.textContent?.trim();
    const player = fixture.debugElement.query(By.directive(ExercisePlayerComponent))
      .componentInstance as ExercisePlayerComponent;
    return { page: player, session: fixture.componentInstance, fixture, element, title };
  }

  it('moves between exercises without going out of bounds', async () => {
    const { page, fixture, title, element } = await render();
    expect(title()).toBe('Primer');
    expect(element.querySelector('video')?.getAttribute('src')).toBe('/api/media/a.webm');

    page.go(-1);
    page.go(1);
    page.go(1);
    page.go(1);
    await fixture.whenStable();
    expect(page.index()).toBe(2);
    expect(title()).toBe('Tercer');
    expect(element.querySelector('[aria-current="step"] .thumb-title')?.textContent?.trim()).toBe(
      '3. Tercer',
    );
  });

  it('asks for the treatment again in the new language', async () => {
    const { fixture, element } = await render();
    TestBed.inject(I18n).use('es', false);
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/catalog/treatments/t1')
      .flush({ ...TREATMENT, name: 'Prótesis de rodilla (Fase 1)' });
    await fixture.whenStable();
    expect(element.querySelector('.treatment')?.textContent).toBe('Prótesis de rodilla (Fase 1)');
    const buttons = Array.from(element.querySelectorAll('.nav ion-button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Anterior', 'Siguiente']);
  });

  it('starts at the exercise found by the search', async () => {
    const { title } = await render('b');
    expect(title()).toBe('Segon');
  });

  it('marks exercises as done', async () => {
    const { page, session, fixture, element } = await render();
    page.toggleDone('a');
    page.toggleDone('b');
    page.toggleDone('b');
    await fixture.whenStable();
    expect([...page.done()]).toEqual(['a']);
    // El doble enllaç manté la pàgina al dia.
    expect([...session.done()]).toEqual(['a']);
    expect(element.querySelector('.thumb-title')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '1. Primer (fet)',
    );
  });
});
