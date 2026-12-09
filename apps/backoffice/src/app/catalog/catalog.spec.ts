import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { BoCatalogExercise, ContentStatus, Role } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { isHttpsUrl, moveItem, sameOrder, tagsError } from './catalog-form';
import { contentStatusLabel, localized, matchesSearch, parseList } from './catalog-labels';
import {
  canEditCatalog,
  editorialActions,
  editorialHint,
  type EditorialSubject,
  isEditable,
} from './editorial-actions';
import { zoneInput } from './catalog.page';
import { ExerciseEditPage, isVttFile } from './exercise-edit.page';
import { treatmentInput } from './treatment-edit.page';
import { i18nValue } from './i18n-fields.component';

const AUTHOR = 'author-1';
const OTHER = 'other-1';
const subject = (status: ContentStatus, validatedById: string | null = null): EditorialSubject => ({
  status,
  authorId: AUTHOR,
  validatedById,
});
const kinds = (s: EditorialSubject, id: string, role: Role) =>
  editorialActions(s, { id, role }).map((a) => `${a.kind}>${a.to}`);

describe('editorialActions', () => {
  it('lets the editorial team send a draft for review, but not physios', () => {
    expect(kinds(subject('DRAFT'), AUTHOR, 'CONTENT_EDITOR')).toEqual(['submit>IN_REVIEW']);
    expect(kinds(subject('DRAFT'), OTHER, 'ADMIN')).toEqual(['submit>IN_REVIEW']);
    expect(kinds(subject('DRAFT'), OTHER, 'PHYSIO')).toEqual([]);
  });

  it('lets any reviewer except the author validate or request changes', () => {
    for (const role of ['PHYSIO', 'CONTENT_EDITOR', 'ADMIN'] as const) {
      expect(kinds(subject('IN_REVIEW'), OTHER, role)).toEqual([
        'validate>VALIDATED',
        'requestChanges>DRAFT',
      ]);
    }
    // L'autor no valida el seu contingut (SELF_VALIDATION), però el pot retirar de la revisió.
    expect(kinds(subject('IN_REVIEW'), AUTHOR, 'CONTENT_EDITOR')).toEqual(['withdrawReview>DRAFT']);
    expect(kinds(subject('IN_REVIEW'), OTHER, 'PATIENT')).toEqual([]);
  });

  it('publishes only what someone other than the author validated', () => {
    expect(kinds(subject('VALIDATED', OTHER), AUTHOR, 'CONTENT_EDITOR')).toEqual([
      'publish>PUBLISHED',
      'backToDraft>DRAFT',
    ]);
    expect(kinds(subject('VALIDATED', AUTHOR), AUTHOR, 'CONTENT_EDITOR')).toEqual([
      'backToDraft>DRAFT',
    ]);
    expect(kinds(subject('VALIDATED', null), OTHER, 'ADMIN')).toEqual(['backToDraft>DRAFT']);
    expect(kinds(subject('VALIDATED', OTHER), OTHER, 'PHYSIO')).toEqual([]);
  });

  it('archives, unpublishes and restores for the editorial team only', () => {
    expect(kinds(subject('PUBLISHED', OTHER), AUTHOR, 'CONTENT_EDITOR')).toEqual([
      'archive>ARCHIVED',
      'unpublish>DRAFT',
    ]);
    expect(kinds(subject('ARCHIVED', OTHER), OTHER, 'ADMIN')).toEqual(['restore>DRAFT']);
    expect(kinds(subject('PUBLISHED', OTHER), OTHER, 'PHYSIO')).toEqual([]);
    expect(kinds(subject('ARCHIVED'), OTHER, 'PHYSIO')).toEqual([]);
  });

  it('marks the main action of each status', () => {
    const primary = (s: EditorialSubject) =>
      editorialActions(s, { id: OTHER, role: 'ADMIN' })
        .filter((a) => a.primary)
        .map((a) => a.kind);
    expect(primary(subject('DRAFT'))).toEqual(['submit']);
    expect(primary(subject('IN_REVIEW'))).toEqual(['validate']);
    expect(primary(subject('VALIDATED', OTHER))).toEqual(['publish']);
    expect(primary(subject('PUBLISHED', OTHER))).toEqual([]);
  });

  it('shows nothing without a session', () => {
    expect(editorialActions(subject('DRAFT'), null)).toEqual([]);
  });

  it('explains why someone has to wait', () => {
    expect(editorialHint(subject('IN_REVIEW'), { id: AUTHOR, role: 'CONTENT_EDITOR' })).toBe(
      'awaitingReviewer',
    );
    expect(editorialHint(subject('IN_REVIEW'), { id: OTHER, role: 'PHYSIO' })).toBeNull();
    expect(editorialHint(subject('VALIDATED', OTHER), { id: OTHER, role: 'PHYSIO' })).toBe(
      'awaitingPublication',
    );
    expect(editorialHint(subject('DRAFT'), { id: OTHER, role: 'PHYSIO' })).toBe('editorsOnly');
    expect(editorialHint(subject('DRAFT'), { id: OTHER, role: 'ADMIN' })).toBeNull();
  });

  it('edits only drafts, and only the editorial team', () => {
    expect(canEditCatalog('CONTENT_EDITOR')).toBe(true);
    expect(canEditCatalog('PHYSIO')).toBe(false);
    expect(canEditCatalog(undefined)).toBe(false);
    expect(isEditable('DRAFT', { id: OTHER, role: 'ADMIN' })).toBe(true);
    expect(isEditable('IN_REVIEW', { id: OTHER, role: 'ADMIN' })).toBe(false);
    expect(isEditable('DRAFT', { id: OTHER, role: 'PHYSIO' })).toBe(false);
  });
});

describe('catalog helpers', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('parses tags and checks their limits', () => {
    expect(parseList(' quàdriceps, genoll ,, genoll,')).toEqual(['quàdriceps', 'genoll']);
    expect(tagsError('a, b')).toBeNull();
    expect(tagsError(Array.from({ length: 21 }, (_, i) => `t${i}`).join(','))).toBe('tooMany');
    expect(tagsError('x'.repeat(41))).toBe('tooLong');
  });

  it('accepts only https links with a domain for external videos', () => {
    expect(isHttpsUrl('https://videos.example.org/x.mp4')).toBe(true);
    expect(isHttpsUrl('http://videos.example.org/x.mp4')).toBe(false);
    expect(isHttpsUrl('https://localhost/x.mp4')).toBe(false);
    expect(isHttpsUrl('no és un enllaç')).toBe(false);
  });

  it('moves list items one position at a time', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
  });

  it('keeps Catalan and only the translations that were written', () => {
    const value = {
      ca: { title: '  Esquat  ' },
      es: { title: 'Sentadilla' },
      en: { title: '   ' },
    };
    expect(i18nValue(value, 'title')).toEqual({ ca: 'Esquat', es: 'Sentadilla' });
    expect(localized({ ca: 'Genoll', es: 'Rodilla' }, 'es')).toBe('Rodilla');
    expect(localized({ ca: 'Genoll', en: ' ' }, 'en')).toBe('Genoll');
  });

  it('searches ignoring accents and the punt volat', () => {
    expect(matchesSearch('protesi', ['Pròtesi de genoll'])).toBe(true);
    expect(matchesSearch('collateral', ['Lligament col·lateral'])).toBe(true);
    expect(matchesSearch('maluc', ['Genoll', null])).toBe(false);
    expect(matchesSearch('  ', ['Qualsevol'])).toBe(true);
  });

  it('builds the treatment and zone requests', () => {
    const texts = {
      ca: { name: ' Pròtesi de genoll (Fase 1) ', pathology: 'Pròtesi de genoll', description: '' },
      es: { name: 'Prótesis de rodilla (Fase 1)', pathology: '', description: '' },
      en: { name: '', pathology: '', description: '' },
    };
    expect(
      treatmentInput({
        zoneId: 'z1',
        phase: 1,
        order: null,
        texts,
        sources: '  ',
        tags: 'protesi, genoll',
      }),
    ).toEqual({
      zoneId: 'z1',
      pathology: { ca: 'Pròtesi de genoll' },
      name: { ca: 'Pròtesi de genoll (Fase 1)', es: 'Prótesis de rodilla (Fase 1)' },
      description: { ca: '' },
      phase: 1,
      order: 0,
      sources: null,
      tags: ['protesi', 'genoll'],
    });
    expect(
      zoneInput({
        nameCa: 'Genoll',
        nameEs: 'Rodilla',
        nameEn: ' ',
        slug: 'genoll',
        view: 'FRONT',
        cocreationGroup: 'EEII',
        regions: 'knee-l, knee-r',
        order: 7,
      }),
    ).toEqual({
      slug: 'genoll',
      name: { ca: 'Genoll', es: 'Rodilla' },
      svgRegionIds: ['knee-l', 'knee-r'],
      view: 'FRONT',
      cocreationGroup: 'EEII',
      order: 7,
    });
  });

  it('labels the editorial statuses', () => {
    expect(contentStatusLabel('IN_REVIEW')).toBe('En revisió');
    TestBed.inject(I18n).use('es', false);
    expect(contentStatusLabel('VALIDATED')).toBe('Validado');
    TestBed.inject(I18n).use('ca', false);
  });
});

/** Espera la petició (els recursos la fan en el cicle següent) i la retorna. */
async function nextRequest(http: HttpTestingController, url: string): Promise<TestRequest> {
  for (let attempt = 0; attempt < 50; attempt++) {
    TestBed.tick();
    const [request] = http.match(url);
    if (request) return request;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`No s'ha fet la petició ${url}`);
}

function exercise(overrides: Partial<BoCatalogExercise> = {}): BoCatalogExercise {
  return {
    id: 'ex-1',
    title: { ca: 'Esquat a la paret' },
    description: { ca: 'Baixa a poc a poc.' },
    precautions: { ca: '' },
    defaultLoad: { sets: 3, reps: 12 },
    videoAssetId: null,
    videoUrl: null,
    videoLicense: null,
    thumbnailAssetId: null,
    subtitles: [],
    tags: ['quàdriceps'],
    status: 'DRAFT',
    author: { id: AUTHOR, fullName: 'Edna Editora' },
    validatedBy: null,
    validatedAt: null,
    publishedAt: null,
    updatedAt: '2026-11-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('ExerciseEditPage', () => {
  async function render(id: string, user: { id: string; role: Role }) {
    await TestBed.configureTestingModule({
      imports: [ExerciseEditPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: AuthStore, useValue: { user: signal({ ...user, fullName: 'Persona' }) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ExerciseEditPage);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
    TestBed.tick();
    // Amb una petició pendent, `whenStable` no acaba: només s'espera per a un exercici nou.
    if (id === 'nou') await fixture.whenStable();
    return {
      fixture,
      element: fixture.nativeElement as HTMLElement,
      http: TestBed.inject(HttpTestingController),
    };
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = element.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-testid="${testId}"]`,
    );
    expect(field, testId).not.toBeNull();
    field!.value = value;
    field!.dispatchEvent(new Event('input'));
  }

  it('creates an exercise with the Catalan texts, the load, the tags and an external video', async () => {
    const { fixture, element, http } = await render('nou', {
      id: AUTHOR,
      role: 'CONTENT_EDITOR',
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(element.querySelector('h1')?.textContent).toContain('Nou exercici');

    // Sense títol en català no s'envia res.
    element.querySelector<HTMLButtonElement>('[data-testid="exercise-save"]')!.click();
    await fixture.whenStable();
    http.expectNone('/api/bo/catalog/exercises');
    expect(element.textContent).toContain('Revisa els camps marcats');

    type(element, 'exercise-title-ca', '  Esquat a la paret ');
    type(element, 'exercise-description-ca', 'Recolza l’esquena a la paret i baixa a poc a poc.');
    type(element, 'exercise-load-sets', '3');
    type(element, 'exercise-load-reps', '12');
    type(element, 'exercise-tags', 'quàdriceps, genoll');
    const page = fixture.componentInstance;
    page.form.controls.videoMode.setValue('external');
    page.form.controls.videoUrl.setValue('https://videos.example.org/esquat.mp4');
    await fixture.whenStable();
    expect(page.form.controls.videoLicense.hasError('required')).toBe(true);
    type(element, 'exercise-video-license', 'CC BY 4.0');

    element.querySelector<HTMLButtonElement>('[data-testid="exercise-save"]')!.click();
    const request = http.expectOne({ method: 'POST', url: '/api/bo/catalog/exercises' });
    expect(request.request.body).toEqual({
      title: { ca: 'Esquat a la paret' },
      description: { ca: 'Recolza l’esquena a la paret i baixa a poc a poc.' },
      precautions: { ca: '' },
      defaultLoad: { sets: 3, reps: 12 },
      videoAssetId: null,
      videoUrl: 'https://videos.example.org/esquat.mp4',
      videoLicense: 'CC BY 4.0',
      thumbnailAssetId: null,
      subtitles: [],
      tags: ['quàdriceps', 'genoll'],
    });
    request.flush(exercise({ id: 'ex-9' }));
    await fixture.whenStable();
    expect(navigate).toHaveBeenCalledWith(['/cataleg/exercicis', 'ex-9'], { replaceUrl: true });
    http.verify();
  });

  it('is read-only for a physio, who can validate it from the editorial panel', async () => {
    const { fixture, element, http } = await render('ex-1', { id: OTHER, role: 'PHYSIO' });
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1')).flush(
      exercise({ status: 'IN_REVIEW' }),
    );
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1/history')).flush([]);
    await fixture.whenStable();

    expect(element.querySelector('h1')?.textContent).toContain('Esquat a la paret');
    expect(element.querySelector('[data-testid="editorial-status"]')?.textContent).toBe(
      'En revisió',
    );
    expect(element.textContent).toContain('Només l’equip editorial pot crear i editar');
    expect(element.querySelector('[data-testid="exercise-save"]')).toBeNull();
    expect(fixture.componentInstance.form.disabled).toBe(true);
    const buttons = Array.from(element.querySelectorAll('er-editorial-panel button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(buttons).toEqual(['Validar', 'Demanar canvis']);

    element.querySelector<HTMLButtonElement>('[data-testid="editorial-validate"]')!.click();
    const transition = http.expectOne({
      method: 'POST',
      url: '/api/bo/catalog/exercises/ex-1/transition',
    });
    expect(transition.request.body).toEqual({ to: 'VALIDATED' });
    transition.flush(
      {
        statusCode: 403,
        code: 'SELF_VALIDATION',
        message: "L'autor no pot validar el seu propi contingut",
      },
      { status: 403, statusText: 'Forbidden' },
    );
    await fixture.whenStable();
    expect(element.querySelector('er-editorial-panel [role="alert"]')?.textContent).toContain(
      'L’autor no pot validar el seu propi contingut',
    );
  });

  it('previews the saved video and thumbnail until a new file replaces them', async () => {
    const { fixture, element, http } = await render('ex-1', { id: AUTHOR, role: 'CONTENT_EDITOR' });
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1')).flush(
      exercise({
        videoAssetId: 'video-1',
        thumbnailAssetId: 'image-1',
        preview: {
          videoUrl: 'https://storage.example.test/video-1?signature=a',
          videoMimeType: 'video/webm',
          thumbnailUrl: 'https://storage.example.test/image-1?signature=b',
          subtitles: [],
        },
      }),
    );
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1/history')).flush([]);
    await fixture.whenStable();

    const video = () =>
      element.querySelector<HTMLVideoElement>('[data-testid="exercise-video-preview"]');
    const image = () =>
      element.querySelector<HTMLImageElement>('[data-testid="exercise-thumbnail-preview"]');
    expect(video()?.getAttribute('controls')).not.toBeNull();
    expect(video()?.getAttribute('preload')).toBe('metadata');
    expect(video()?.getAttribute('aria-label')).toBe('Vídeo desat de «Esquat a la paret»');
    const source = video()?.querySelector('source');
    expect(source?.getAttribute('src')).toBe('https://storage.example.test/video-1?signature=a');
    expect(source?.getAttribute('type')).toBe('video/webm');
    expect(image()?.getAttribute('src')).toBe('https://storage.example.test/image-1?signature=b');
    expect(image()?.getAttribute('alt')).toBe('Miniatura desada de «Esquat a la paret»');
    expect(image()?.dataset['saved']).toBe('true');

    // Una miniatura nova substitueix la desada a la previsualització.
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:miniatura-nova');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const file = new File(['png'], 'miniatura.png', { type: 'image/png' });
      const picking = fixture.componentInstance.pick(
        { target: { files: [file], value: '' } } as unknown as Event,
        'IMAGE',
      );
      const asset = {
        id: 'image-2',
        kind: 'IMAGE',
        mimeType: 'image/png',
        sizeBytes: 3,
        status: 'PENDING',
      };
      (await nextRequest(http, '/api/bo/media/uploads')).flush({
        asset,
        upload: {
          method: 'PUT',
          url: 'https://storage.example.test/upload/image-2',
          headers: { 'content-type': 'image/png' },
          maxBytes: 1_000_000,
          expiresAt: '2026-11-29T12:00:00.000Z',
        },
      });
      (await nextRequest(http, '/api/bo/media/image-2/complete')).flush({
        ...asset,
        status: 'READY',
      });
      await picking;
      await fixture.whenStable();
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(image()?.getAttribute('src')).toBe('blob:miniatura-nova');
      expect(image()?.getAttribute('alt')).toBe('Vista prèvia de la miniatura');
      expect(image()?.dataset['saved']).toBe('false');
      expect(fixture.componentInstance.input().thumbnailAssetId).toBe('image-2');

      // Si es treu el vídeo, deixa de veure's el desat.
      fixture.componentInstance.removeMedia('VIDEO');
      await fixture.whenStable();
      expect(video()).toBeNull();
      expect(element.textContent).toContain('Encara no s’ha pujat cap vídeo');

      // En descartar els canvis es torna a veure el que hi ha desat.
      fixture.componentInstance.discard();
      await fixture.whenStable();
      expect(revoke).toHaveBeenCalledWith('blob:miniatura-nova');
      expect(video()?.querySelector('source')?.getAttribute('src')).toBe(
        'https://storage.example.test/video-1?signature=a',
      );
      expect(image()?.dataset['saved']).toBe('true');
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('uploads the subtitles of each language and warns about WebM videos', async () => {
    let urls = 0;
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:vtt-${++urls}`);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const fetchMock = vi.fn(
      async (url: string | URL | Request) =>
        new Response(String(url).includes('sub-es') ? 'WEBVTT\n\n' : null, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { fixture, element, http } = await render('ex-1', {
        id: AUTHOR,
        role: 'CONTENT_EDITOR',
      });
      (await nextRequest(http, '/api/bo/catalog/exercises/ex-1')).flush(
        exercise({
          videoAssetId: 'video-1',
          subtitles: [{ locale: 'es', assetId: 'sub-es' }],
          preview: {
            videoUrl: 'https://storage.example.test/video-1?signature=a',
            videoMimeType: 'video/webm',
            thumbnailUrl: null,
            subtitles: [{ locale: 'es', url: 'https://storage.example.test/sub-es?signature=c' }],
          },
        }),
      );
      (await nextRequest(http, '/api/bo/catalog/exercises/ex-1/history')).flush([]);
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();

      // El WebM no es veu als iPhone antics: avís, no error.
      const notice = element.querySelector('[data-testid="exercise-webm-notice"]');
      expect(notice?.getAttribute('role')).toBe('note');
      expect(notice?.textContent).toContain('iOS anterior al 17.4');
      const row = (locale: string) =>
        element.querySelector(`[data-testid="exercise-subtitle-${locale}"]`)!.textContent;
      expect(row('es')).toContain('Pujats');
      expect(row('ca')).toContain('Sense subtítols');
      expect(row('ca')).toContain('Pujar els subtítols en català');
      // Els desats es baixen com a blob per a la vista prèvia del vídeo.
      const tracks = () =>
        [...element.querySelectorAll('[data-testid="exercise-video-preview"] track')].map((t) => [
          t.getAttribute('srclang'),
          t.getAttribute('label'),
          (t as HTMLTrackElement).src,
        ]);
      expect(tracks()).toEqual([['es', 'Castellà', 'blob:vtt-1']]);

      // Un fitxer que no és .vtt no es puja.
      const page = fixture.componentInstance;
      const pick = (file: File) =>
        page.pickSubtitle({ target: { files: [file], value: '' } } as unknown as Event, 'ca');
      await pick(new File(['hola'], 'notes.txt', { type: 'text/plain' }));
      await fixture.whenStable();
      expect(element.textContent).toContain('Els subtítols han de ser un fitxer WebVTT (.vtt).');
      http.expectNone('/api/bo/media/uploads');

      // Windows dona un tipus buit als .vtt: es puja igualment com a text/vtt.
      const picking = pick(new File(['WEBVTT'], 'ca.vtt', { type: '' }));
      const requested = await nextRequest(http, '/api/bo/media/uploads');
      expect(requested.request.body).toEqual({
        kind: 'SUBTITLE',
        mimeType: 'text/vtt',
        sizeBytes: 6,
      });
      const asset = { id: 'sub-ca', kind: 'SUBTITLE', mimeType: 'text/vtt', sizeBytes: 6 };
      requested.flush({
        asset: { ...asset, status: 'PENDING' },
        upload: {
          method: 'PUT',
          url: 'https://storage.example.test/upload/sub-ca',
          headers: { 'Content-Type': 'text/vtt' },
          maxBytes: 524_288,
          expiresAt: '2026-11-29T12:00:00.000Z',
        },
      });
      (await nextRequest(http, '/api/bo/media/sub-ca/complete')).flush({
        ...asset,
        status: 'READY',
      });
      await picking;
      await fixture.whenStable();
      expect(page.input().subtitles).toEqual([
        { locale: 'ca', assetId: 'sub-ca' },
        { locale: 'es', assetId: 'sub-es' },
      ]);
      expect(tracks().map(([locale]) => locale)).toEqual(['ca', 'es']);
      expect(row('ca')).toContain('Treure els subtítols en català');

      page.removeSubtitle('es');
      await fixture.whenStable();
      expect(page.input().subtitles).toEqual([{ locale: 'ca', assetId: 'sub-ca' }]);

      // Sense vídeo pujat no hi ha subtítols ni avís.
      page.form.controls.videoMode.setValue('external');
      await fixture.whenStable();
      expect(page.input().subtitles).toEqual([]);
      expect(element.querySelector('[data-testid="exercise-subtitle-ca"]')).toBeNull();
      expect(element.querySelector('[data-testid="exercise-webm-notice"]')).toBeNull();
    } finally {
      create.mockRestore();
      revoke.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('recognises WebVTT files by type or by extension', () => {
    expect(isVttFile({ name: 'a.vtt', type: 'text/vtt' })).toBe(true);
    expect(isVttFile({ name: 'A.VTT', type: '' })).toBe(true);
    expect(isVttFile({ name: 'a.vtt', type: 'text/plain' })).toBe(true);
    expect(isVttFile({ name: 'a.srt', type: '' })).toBe(false);
    expect(isVttFile({ name: 'a.vtt', type: 'image/png' })).toBe(false);
  });

  it('sends a draft for review and shows the new status', async () => {
    const { fixture, element, http } = await render('ex-1', { id: AUTHOR, role: 'CONTENT_EDITOR' });
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1')).flush(exercise());
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1/history')).flush([]);
    await fixture.whenStable();
    expect(element.querySelector('[data-testid="editorial-status"]')?.textContent).toBe(
      'Esborrany',
    );

    element.querySelector<HTMLButtonElement>('[data-testid="editorial-submit"]')!.click();
    const transition = http.expectOne('/api/bo/catalog/exercises/ex-1/transition');
    expect(transition.request.body).toEqual({ to: 'IN_REVIEW' });
    transition.flush(exercise({ status: 'IN_REVIEW' }));
    (await nextRequest(http, '/api/bo/catalog/exercises/ex-1/history')).flush([
      {
        id: 'ev-1',
        from: 'DRAFT',
        to: 'IN_REVIEW',
        actor: { id: AUTHOR, fullName: 'Edna Editora' },
        comment: null,
        at: '2026-11-20T10:05:00.000Z',
      },
    ]);
    await fixture.whenStable();

    expect(element.querySelector('[data-testid="editorial-status"]')?.textContent).toBe(
      'En revisió',
    );
    expect(element.querySelector('.history')?.textContent).toContain('Edna Editora');
    // Ja no és editable: el formulari queda desactivat amb l'avís.
    expect(fixture.componentInstance.form.disabled).toBe(true);
    expect(element.textContent).toContain('només es pot editar en esborrany');
    expect(element.textContent).toContain('l’ha de validar un professional diferent de l’autor');
  });
});
