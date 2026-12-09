import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type {
  BoCatalogExercise,
  BoCatalogTreatment,
  BoCatalogZone,
  ContentStatus,
  Role,
} from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { provideI18nTesting } from '../i18n/testing';
import { CatalogPage } from './catalog.page';
import { TreatmentEditPage } from './treatment-edit.page';

const editorial = (status: ContentStatus) => ({
  status,
  author: { id: 'author-1', fullName: 'Edna Editora' },
  validatedBy: null,
  validatedAt: null,
  publishedAt: null,
  updatedAt: '2026-11-20T10:00:00.000Z',
});

const exercise = (id: string, title: string, status: ContentStatus): BoCatalogExercise => ({
  id,
  title: { ca: title },
  description: { ca: '' },
  precautions: { ca: '' },
  defaultLoad: {},
  videoAssetId: null,
  videoUrl: null,
  videoLicense: null,
  thumbnailAssetId: null,
  subtitles: [],
  tags: [],
  ...editorial(status),
});

const zone: BoCatalogZone = {
  id: 'z1',
  slug: 'genoll',
  name: { ca: 'Genoll' },
  svgRegionIds: ['knee-l', 'knee-r'],
  view: 'FRONT',
  cocreationGroup: 'EEII',
  order: 1,
};

const treatment: BoCatalogTreatment = {
  id: 't1',
  zoneId: 'z1',
  pathology: { ca: 'Pròtesi de genoll' },
  name: { ca: 'Pròtesi de genoll (Fase 1)' },
  description: { ca: '' },
  phase: 1,
  order: 0,
  sources: null,
  tags: [],
  exerciseIds: ['e1'],
  ...editorial('PUBLISHED'),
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

async function render<T>(component: Type<T>, inputs: Record<string, unknown>, role: Role) {
  await TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideI18nTesting(),
      {
        provide: AuthStore,
        useValue: { user: signal({ id: 'author-1', role, fullName: 'Edna Editora' }) },
      },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  return {
    fixture,
    element: fixture.nativeElement as HTMLElement,
    http: TestBed.inject(HttpTestingController),
  };
}

const click = (element: HTMLElement, selector: string) => {
  const target = element.querySelector<HTMLElement>(selector);
  expect(target, selector).not.toBeNull();
  target!.click();
};

describe('CatalogPage', () => {
  it('lists the exercises with their status and filters them', async () => {
    const { fixture, element, http } = await render(CatalogPage, {}, 'CONTENT_EDITOR');
    (await nextRequest(http, '/api/bo/catalog/exercises')).flush([
      exercise('e1', 'Esquat a la paret', 'PUBLISHED'),
      exercise('e2', 'Elevació de cama', 'DRAFT'),
    ]);
    (await nextRequest(http, '/api/bo/catalog/treatments')).flush([treatment]);
    (await nextRequest(http, '/api/bo/catalog/zones')).flush([zone]);
    await fixture.whenStable();

    const rows = () =>
      Array.from(element.querySelectorAll('tr.mat-mdc-row')).map((row) =>
        Array.from(row.querySelectorAll('td'))
          .map((cell) => cell.textContent?.trim())
          .join(' | '),
      );
    expect(rows()).toEqual([
      'Elevació de cama | Esborrany | — | Edna Editora | 20/11/2026',
      'Esquat a la paret | Publicat | — | Edna Editora | 20/11/2026',
    ]);
    expect(element.querySelector('[data-testid="catalog-new-exercise"]')?.textContent).toContain(
      'Nou exercici',
    );

    const search = element.querySelector<HTMLInputElement>(
      '[data-testid="catalog-exercise-search"]',
    )!;
    search.value = 'ESQUAT';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(rows()).toEqual([expect.stringContaining('Esquat a la paret')]);
    expect(element.textContent).toContain('1 element');
  });

  it('creates a zone (editors only)', async () => {
    const { fixture, element, http } = await render(
      CatalogPage,
      { seccio: 'zones' },
      'CONTENT_EDITOR',
    );
    (await nextRequest(http, '/api/bo/catalog/exercises')).flush([]);
    (await nextRequest(http, '/api/bo/catalog/treatments')).flush([treatment]);
    (await nextRequest(http, '/api/bo/catalog/zones')).flush([zone]);
    await fixture.whenStable();
    expect(element.querySelector('tr.mat-mdc-row')?.textContent).toContain('Extremitats inferiors');

    click(element, '[data-testid="catalog-new-zone"]');
    await fixture.whenStable();
    const type = (testId: string, value: string) => {
      const input = element.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('zone-name-ca', 'Turmell');
    type('zone-slug', 'turmell');
    // Només les regions que dibuixa l'app (BODY_REGION_IDS), com a l'API.
    type('zone-regions', 'turmell-l');
    click(element, '[data-testid="zone-save"]');
    http.expectNone({ method: 'POST', url: '/api/bo/catalog/zones' });
    type('zone-regions', 'ankle-l, ankle-r');
    click(element, '[data-testid="zone-save"]');
    const request = http.expectOne({ method: 'POST', url: '/api/bo/catalog/zones' });
    expect(request.request.body).toEqual({
      slug: 'turmell',
      name: { ca: 'Turmell' },
      svgRegionIds: ['ankle-l', 'ankle-r'],
      view: 'FRONT',
      cocreationGroup: 'EEII',
      order: 2,
    });
    request.flush({ ...zone, id: 'z2', slug: 'turmell', name: { ca: 'Turmell' }, order: 2 });
    (await nextRequest(http, '/api/bo/catalog/zones')).flush([zone]);
  });

  it('hides the creation buttons from physios', async () => {
    const { fixture, element, http } = await render(CatalogPage, {}, 'PHYSIO');
    (await nextRequest(http, '/api/bo/catalog/exercises')).flush([]);
    (await nextRequest(http, '/api/bo/catalog/treatments')).flush([]);
    (await nextRequest(http, '/api/bo/catalog/zones')).flush([]);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="catalog-new-exercise"]')).toBeNull();
    expect(element.textContent).toContain('0 elements');
  });
});

describe('TreatmentEditPage', () => {
  it('creates a treatment and then saves its exercises in order', async () => {
    const { fixture, element, http } = await render(
      TreatmentEditPage,
      { id: 'nou' },
      'CONTENT_EDITOR',
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    (await nextRequest(http, '/api/bo/catalog/zones')).flush([zone]);
    (await nextRequest(http, '/api/bo/catalog/exercises')).flush([
      exercise('e1', 'Esquat a la paret', 'PUBLISHED'),
      exercise('e2', 'Elevació de cama', 'DRAFT'),
      exercise('e3', 'Antic', 'ARCHIVED'),
    ]);
    await fixture.whenStable();
    expect(element.querySelector('h1')?.textContent).toContain('Nou tractament');

    const page = fixture.componentInstance;
    page.form.patchValue({ zoneId: 'z1', phase: 2 });
    page.form.controls.texts.controls.ca.patchValue({
      name: 'Pròtesi de genoll (Fase 2)',
      pathology: 'Pròtesi de genoll',
    });
    // Els arxivats no es poden afegir.
    const picker = (page as unknown as { picker: { setValue(v: string): void } }).picker;
    expect(
      (page as unknown as { pickerOptions(): { id: string }[] }).pickerOptions().map((o) => o.id),
    ).toEqual(['e2', 'e1']);
    picker.setValue('e1');
    page.addExercise();
    picker.setValue('e2');
    page.addExercise();
    page.move(1, -1);
    expect(page.exerciseIds()).toEqual(['e2', 'e1']);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="treatment-exercises"]')?.textContent).toContain(
      'Elevació de cama',
    );

    click(element, '[data-testid="treatment-save"]');
    const create = http.expectOne({ method: 'POST', url: '/api/bo/catalog/treatments' });
    expect(create.request.body).toEqual({
      zoneId: 'z1',
      pathology: { ca: 'Pròtesi de genoll' },
      name: { ca: 'Pròtesi de genoll (Fase 2)' },
      description: { ca: '' },
      phase: 2,
      order: 0,
      sources: null,
      tags: [],
    });
    create.flush({ ...treatment, id: 't9', status: 'DRAFT', exerciseIds: [] });
    const exercises = await nextRequest(http, '/api/bo/catalog/treatments/t9/exercises');
    expect(exercises.request.method).toBe('PUT');
    expect(exercises.request.body).toEqual({ exerciseIds: ['e2', 'e1'] });
    exercises.flush({ ...treatment, id: 't9', status: 'DRAFT', exerciseIds: ['e2', 'e1'] });
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/cataleg/tractaments', 't9'], { replaceUrl: true });
  });
});
