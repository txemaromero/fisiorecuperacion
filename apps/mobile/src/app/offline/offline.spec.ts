import {
  HttpClient,
  HttpErrorResponse,
  type HttpResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  MeSummary,
  OfflineBundle,
  PendingQuestionnaire,
  PlanSessionDetail,
  PlanSessionView,
  SyncOperationInput,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '../core/auth/auth.store';
import { PlanApi } from '../plan/plan.api';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { LocalDb } from './local-db';
import { pendingText } from './network-banner.component';
import { NetworkStatus } from './network-status';
import { OfflineAttachments, type PendingUpload } from './offline-attachments';
import { mediaSizeText } from './offline-download.component';
import { bundleMedia, formatBytes } from './offline-media';
import {
  offlineResponse,
  offlineRoute,
  overlayPending,
  sessionFromBundle,
  sessionStatusLabel,
  summaryFromBundle,
  withoutAnswered,
  withPending,
} from './offline-resolvers';
import { OFFLINE_RESPONSE_HEADER, offlineInterceptor } from './offline.interceptor';
import { rejectionReason, SyncQueue } from './sync-queue';

const session = (
  id: string,
  localDate: string,
  status: PlanSessionView['status'] = 'PENDING',
): PlanSessionView => ({
  id,
  planId: 'p1',
  scheduledAt: `${localDate}T17:00:00.000Z`,
  localDate,
  localTime: '18:00',
  status,
  treatment: { id: 't1', name: 'Pròtesi de genoll (Fase 1)', phase: 1 },
  phaseOrder: 0,
  feedback: null,
});

const ID = {
  yesterday: '00000000-0000-7000-8000-000000000001',
  today: '00000000-0000-7000-8000-000000000002',
  skipped: '00000000-0000-7000-8000-000000000003',
  later: '00000000-0000-7000-8000-000000000004',
  tomorrow: '00000000-0000-7000-8000-000000000005',
} as const;

const exercise = {
  id: 'e1',
  title: 'Flexió',
  description: 'Descripció',
  precautions: 'Atura’t si fa mal.',
  load: { sets: 2, reps: 15 },
  video: {
    url: '/api/media/abc?sig=1',
    mimeType: 'video/webm',
    assetId: 'a1',
    sizeBytes: 54_000,
  },
  videoLicense: null,
  thumbnailUrl: null,
  thumbnail: null,
  subtitles: [],
  tags: [],
};

const bundle = (generatedAt = '2026-11-28T08:00:00.000Z'): OfflineBundle => ({
  generatedAt,
  from: '2026-10-28',
  to: '2027-01-29',
  plans: [],
  sessions: [
    session(ID.yesterday, '2026-11-27', 'DONE'),
    session(ID.today, '2026-11-28'),
    session(ID.skipped, '2026-11-28', 'SKIPPED'),
    session(ID.later, '2026-11-30'),
    session(ID.tomorrow, '2026-11-29'),
  ],
  phases: [{ planId: 'p1', phaseOrder: 0, pathology: 'Pròtesi de genoll', exercises: [exercise] }],
  pendingQuestionnaires: [],
  uploadLimits: { imageBytes: 1_000, videoBytes: 5_000 },
});

/** Qüestionari final pendent d'un pla (ADR-086). */
const pendingQuestionnaire = (planId: string): PendingQuestionnaire => ({
  planId,
  treatmentName: 'Pròtesi de genoll',
  questionnaire: {
    id: 'q1',
    kind: 'FINAL',
    version: '1.0',
    title: 'Com ha anat el tractament?',
    questions: [{ id: 'pain', type: 'YES_NO', label: 'Et fa mal?', required: true }],
  },
});

const answer = (planId: string): SyncOperationInput => ({
  id: `q-op-${planId}`,
  type: 'QUESTIONNAIRE_RESPONSE',
  occurredAt: '2026-11-28T17:40:00.000Z',
  response: { questionnaireId: 'q1', planId, answers: { pain: false } },
});

const complete = (sessionId: string): SyncOperationInput => ({
  id: `op-${sessionId}`,
  type: 'SESSION_COMPLETE',
  sessionId,
  occurredAt: '2026-11-28T17:30:00.000Z',
  complete: { exercises: [{ id: 'e1', done: true }] },
});

const feedback = (sessionId: string): SyncOperationInput => ({
  id: `fb-op-${sessionId}`,
  type: 'SESSION_FEEDBACK',
  sessionId,
  occurredAt: '2026-11-28T17:31:00.000Z',
  feedback: { id: 'fb-1', rating: 3, hasDoubt: false },
});

describe('offline resolvers', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('knows which API routes can be answered offline', () => {
    expect(offlineRoute('/me/offline')).toEqual({ kind: 'bundle' });
    expect(offlineRoute('/me/summary')).toEqual({ kind: 'summary' });
    expect(offlineRoute('/sessions?from=2026-11-01&to=2026-11-30')).toEqual({
      kind: 'sessions',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(offlineRoute('/sessions/0196b5a2-0000-7000-8000-000000000001')).toEqual({
      kind: 'session',
      id: '0196b5a2-0000-7000-8000-000000000001',
    });
    expect(offlineRoute('/questionnaires/pending')).toEqual({ kind: 'pendingQuestionnaires' });
    expect(offlineRoute('/teleconsultations')).toEqual({ kind: 'cached' });
    expect(offlineRoute('/me/preferences')).toEqual({ kind: 'cached' });
    expect(offlineRoute('/catalog/zones')).toBeNull();
    expect(offlineRoute('/auth/refresh')).toBeNull();
  });

  it('builds the home screen and a session from the bundle', () => {
    const summary = summaryFromBundle(bundle(), '2026-11-28');
    expect(summary.today.map((s) => s.id)).toEqual([ID.today]);
    expect(summary.next?.id).toBe(ID.tomorrow);

    const detail = sessionFromBundle(bundle(), ID.today);
    expect(detail).toMatchObject({
      id: ID.today,
      treatment: { pathology: 'Pròtesi de genoll' },
      exercises: [{ id: 'e1', load: { sets: 2, reps: 15 }, done: false }],
    });
    expect(sessionFromBundle(bundle(), 'unknown')).toBeUndefined();
  });

  it('answers with whichever copy is newer, and always rebuilds the home screen for today', () => {
    const route = { kind: 'session', id: ID.today } as const;
    const older = { body: { id: ID.today, old: true }, storedAt: '2026-11-27T10:00:00.000Z' };
    const newer = { body: { id: ID.today, fresh: true }, storedAt: '2026-11-28T09:00:00.000Z' };
    expect(offlineResponse(route, older, bundle(), '2026-11-28')).toMatchObject({
      exercises: [{}],
    });
    expect(offlineResponse(route, newer, bundle(), '2026-11-28')).toEqual(newer.body);
    expect(offlineResponse(route, older, undefined, '2026-11-28')).toEqual(older.body);

    // Un inici desat ahir no val per avui.
    const summary = { body: { today: [] }, storedAt: '2026-11-27T21:00:00.000Z' };
    const today = offlineResponse(
      { kind: 'summary' },
      summary,
      bundle(),
      '2026-11-28',
    ) as MeSummary;
    expect(today.today.map((s) => s.id)).toEqual([ID.today]);
    expect(offlineResponse({ kind: 'bundle' }, undefined, bundle(), '2026-11-28')).toBeUndefined();
  });

  it('shows what is waiting in the queue on top of the server data', () => {
    const pending = [complete(ID.today), feedback(ID.today)];
    const view = withPending(session(ID.today, '2026-11-28'), pending);
    expect(view).toMatchObject({
      status: 'DONE',
      feedback: { rating: 3, hasDoubt: false },
      pendingSync: true,
    });
    expect(sessionStatusLabel(view)).toBe("Feta · pendent d'enviar");
    expect(sessionStatusLabel(session('x', '2026-11-28', 'MISSED'))).toBe('Perduda');

    const detail = withPending(sessionFromBundle(bundle(), ID.today) as PlanSessionDetail, pending);
    expect(detail.exercises[0]!.done).toBe(true);

    const summary = overlayPending(
      { kind: 'summary' },
      summaryFromBundle(bundle(), '2026-11-28'),
      pending,
    ) as MeSummary;
    expect(summary.today[0]!.status).toBe('DONE');
    // Sense res pendent, la resposta no es toca.
    const body = { today: [] };
    expect(overlayPending({ kind: 'summary' }, body, [])).toBe(body);
  });

  it('builds the pending questionnaires from the bundle and hides the answered ones (ADR-086)', () => {
    const withQuestionnaires = bundle();
    withQuestionnaires.pendingQuestionnaires = [
      pendingQuestionnaire('p1'),
      pendingQuestionnaire('p2'),
    ];
    const route = { kind: 'pendingQuestionnaires' } as const;
    // Sense haver obert mai la pantalla: surt del paquet, amb les preguntes.
    expect(offlineResponse(route, undefined, withQuestionnaires, '2026-11-28')).toEqual(
      withQuestionnaires.pendingQuestionnaires,
    );
    expect(offlineResponse(route, undefined, undefined, '2026-11-28')).toBeUndefined();

    // Una resposta a la cua treu el seu pla de la llista i de l'inici, i no toca les sessions.
    const pending = [answer('p1'), complete(ID.today)];
    expect(
      (
        overlayPending(
          route,
          withQuestionnaires.pendingQuestionnaires,
          pending,
        ) as PendingQuestionnaire[]
      ).map((q) => q.planId),
    ).toEqual(['p2']);
    const summary = overlayPending(
      { kind: 'summary' },
      summaryFromBundle(withQuestionnaires, '2026-11-28'),
      pending,
    ) as MeSummary;
    expect(summary.pendingQuestionnaires.map((q) => q.planId)).toEqual(['p2']);
    expect(summary.today[0]!.status).toBe('DONE');
    expect(withPending(session(ID.today, '2026-11-28'), [answer('p1')])).toEqual(
      session(ID.today, '2026-11-28'),
    );
    expect(withoutAnswered(withQuestionnaires.pendingQuestionnaires, [])).toHaveLength(2);
  });

  it('lists the downloadable media once and formats sizes', () => {
    const twice = bundle();
    twice.phases.push({ ...twice.phases[0]!, phaseOrder: 1 });
    expect(bundleMedia(twice).map((m) => m.assetId)).toEqual(['a1']);
    expect(bundleMedia(null)).toEqual([]);
    // Els subtítols de tots els idiomes també es desen (ADR-083); un paquet antic no en porta.
    const subtitle = (locale: 'ca' | 'es', assetId: string) => ({
      locale,
      url: `/api/media/${assetId}?sig=1`,
      mimeType: 'text/vtt',
      assetId,
      sizeBytes: 120,
    });
    const withSubtitles = bundle();
    withSubtitles.phases[0]!.exercises = [
      { ...exercise, subtitles: [subtitle('ca', 's-ca'), subtitle('es', 's-es')] },
    ];
    expect(bundleMedia(withSubtitles).map((m) => m.assetId)).toEqual(['a1', 's-ca', 's-es']);
    const old = bundle();
    old.phases[0]!.exercises = [{ ...exercise, subtitles: undefined as never }];
    expect(bundleMedia(old).map((m) => m.assetId)).toEqual(['a1']);
    expect(formatBytes(54_000)).toBe('54 kB');
    expect(formatBytes(1_250_000)).toBe('1,3 MB');
    expect(pendingText(1)).toBe("1 canvi pendent d'enviar");
    expect(pendingText(2)).toBe("2 canvis pendents d'enviar");
    expect(mediaSizeText(1, 0)).toBe('1 vídeo');
    expect(mediaSizeText(2, 1_250_000)).toBe('2 vídeos (1,3 MB)');
  });

  it('formats the offline texts in the app language', () => {
    TestBed.inject(I18n).use('en', false);
    expect(formatBytes(1_250_000)).toBe('1.3 MB');
    expect(pendingText(2)).toBe('2 changes waiting to be sent');
    expect(mediaSizeText(2, 54_000)).toBe('2 videos (54 kB)');
  });
});

describe('offline interceptor and sync queue', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  const user = signal<{ id: string; role: string } | null>({ id: 'u1', role: 'PATIENT' });

  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 100; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  const setDeviceOnline = (online: boolean) => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  };

  function setup(): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([offlineInterceptor])),
        provideHttpClientTesting(),
        provideI18nTesting(),
        {
          provide: AuthStore,
          useValue: { user, accessToken: () => 'token', refresh: async () => true },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
  }

  beforeEach(async () => {
    setDeviceOnline(true);
    await new LocalDb().clearAll();
    setup();
  });

  afterEach(() => {
    http.verify();
    setDeviceOnline(true);
  });

  it('saves each response and answers from the device without network', async () => {
    const online = firstValueFrom(client.get('/api/teleconsultations', { observe: 'response' }));
    (await next('/api/teleconsultations')).flush([{ id: 'tc1' }]);
    expect((await online).body).toEqual([{ id: 'tc1' }]);
    await new Promise((resolve) => setTimeout(resolve, 20));

    // Error de xarxa amb el dispositiu «en línia»: també respon el dispositiu.
    const failed = firstValueFrom(client.get('/api/teleconsultations', { observe: 'response' }));
    (await next('/api/teleconsultations')).error(new ProgressEvent('error'), { status: 0 });
    const response = (await failed) as HttpResponse<unknown>;
    expect(response.body).toEqual([{ id: 'tc1' }]);
    expect(response.headers.get(OFFLINE_RESPONSE_HEADER)).toBe('1');
    expect(TestBed.inject(NetworkStatus).online()).toBe(false);

    // Sense xarxa al dispositiu, ni s'intenta.
    setDeviceOnline(false);
    expect(await firstValueFrom(client.get('/api/teleconsultations'))).toEqual([{ id: 'tc1' }]);
    http.expectNone('/api/teleconsultations');

    // El que no s'ha desat mai continua sent un error de xarxa.
    const missing = firstValueFrom(client.get('/api/chat/info'));
    await expect(missing).rejects.toBeInstanceOf(HttpErrorResponse);
  });

  it('answers the plan routes from the bundle with the queued changes on top', async () => {
    const loaded = firstValueFrom(client.get('/api/me/offline'));
    (await next('/api/me/offline')).flush(bundle(new Date().toISOString()));
    await loaded;
    await new Promise((resolve) => setTimeout(resolve, 20));

    setDeviceOnline(false);
    const queue = TestBed.inject(SyncQueue);
    expect(await queue.submit(complete(ID.today))).toEqual({ status: 'queued' });
    const detail = await firstValueFrom(client.get<PlanSessionDetail>(`/api/sessions/${ID.today}`));
    expect(detail).toMatchObject({
      id: ID.today,
      status: 'DONE',
      pendingSync: true,
      exercises: [{ id: 'e1', done: true }],
    });
  });

  it('answers the final questionnaire offline and sends it when the network is back (ADR-086)', async () => {
    const withQuestionnaire = bundle(new Date().toISOString());
    withQuestionnaire.pendingQuestionnaires = [pendingQuestionnaire('p1')];
    const loaded = firstValueFrom(client.get('/api/me/offline'));
    (await next('/api/me/offline')).flush(withQuestionnaire);
    await loaded;
    await new Promise((resolve) => setTimeout(resolve, 20));

    setDeviceOnline(false);
    const pending = () =>
      firstValueFrom(client.get<PendingQuestionnaire[]>('/api/questionnaires/pending'));
    expect((await pending()).map((q) => q.planId)).toEqual(['p1']);
    const api = TestBed.inject(PlanApi);
    expect(await api.respond('q1', 'p1', { pain: false })).toEqual({ status: 'queued' });
    expect(await pending()).toEqual([]);
    const summary = await firstValueFrom(client.get<MeSummary>('/api/me/summary'));
    expect(summary.pendingQuestionnaires).toEqual([]);

    setDeviceOnline(true);
    TestBed.tick();
    const req = await next('/api/sync');
    const [op] = req.request.body.operations as SyncOperationInput[];
    expect(op).toMatchObject({
      type: 'QUESTIONNAIRE_RESPONSE',
      response: { questionnaireId: 'q1', planId: 'p1', answers: { pain: false } },
    });
    expect(op).not.toHaveProperty('sessionId');
    req.flush({ results: [{ id: op!.id, status: 'APPLIED', result: { id: 'r1' } }] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(TestBed.inject(SyncQueue).count()).toBe(0);
  });

  describe('feedback attachments (ADR-087)', () => {
    const BASE = '/api/sessions/s1/feedback/attachments';
    const target = (id: string) => ({
      asset: { id, kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 3, status: 'PENDING' },
      upload: { method: 'PUT', url: `/media/uploads/${id}`, maxBytes: 10_000, expiresAt: 'x' },
    });
    const ready = (id: string) => ({ ...target(id).asset, status: 'READY' });

    /** Una valoració amb una foto, feta sense connexió. */
    async function ratedWithPhoto(): Promise<PendingUpload> {
      setDeviceOnline(false);
      const saved = await TestBed.inject(OfflineAttachments).save(
        new File(['png'], 'genoll.png', { type: 'image/png' }),
      );
      const { upload } = saved as { upload: PendingUpload };
      const outcome = await TestBed.inject(PlanApi).feedback(
        's1',
        { id: 'fb-1', rating: 3, hasDoubt: false },
        [upload],
      );
      expect(outcome).toEqual({ status: 'queued' });
      return upload;
    }

    /** Torna la xarxa: la valoració s'envia sola, abans que els fitxers. */
    async function backOnlineWithRating(): Promise<void> {
      setDeviceOnline(true);
      TestBed.tick();
      const rating = await next('/api/sync');
      const ops = rating.request.body.operations as SyncOperationInput[];
      expect(ops.map((op) => op.type)).toEqual(['SESSION_FEEDBACK']);
      rating.flush({ results: [{ id: ops[0]!.id, status: 'APPLIED' }] });
    }

    it('sends the rating first, then uploads the photo and adds it to the rating', async () => {
      const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetchMock);
      const upload = await ratedWithPhoto();
      const queue = TestBed.inject(SyncQueue);
      expect(queue.pending().map((op) => op.type)).toEqual([
        'SESSION_FEEDBACK',
        'FEEDBACK_ATTACHMENTS',
      ]);

      await backOnlineWithRating();
      (await next(BASE)).flush(target('a1'));
      (await next(`${BASE}/a1/complete`)).flush(ready('a1'));
      // L'enllaç porta l'id confirmat, i no les dades del fitxer del dispositiu.
      const link = await next('/api/sync');
      const [op] = link.request.body.operations as SyncOperationInput[];
      expect(op).toEqual({
        id: expect.any(String),
        type: 'FEEDBACK_ATTACHMENTS',
        sessionId: 's1',
        occurredAt: expect.any(String),
        attach: { feedbackId: 'fb-1', attachmentIds: ['a1'] },
      });
      link.flush({
        results: [
          { id: op!.id, status: 'APPLIED', result: { feedbackId: 'fb-1', attachments: 1 } },
        ],
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(queue.count()).toBe(0);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(await TestBed.inject(LocalDb).getFile(upload.localId)).toBeUndefined();
      vi.unstubAllGlobals();
    });

    it('keeps the photo after a network error and resumes the upload later', async () => {
      const fetchMock = vi
        .fn<() => Promise<Response>>()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue(new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetchMock);
      const upload = await ratedWithPhoto();
      await backOnlineWithRating();
      (await next(BASE)).flush(target('a1'));
      await new Promise((resolve) => setTimeout(resolve, 30));
      // Sense xarxa a mig pujar: ni enllaç ni fitxer esborrat; es recorda l'id demanat.
      http.expectNone('/api/sync');
      const queue = TestBed.inject(SyncQueue);
      const [pending] = queue.pending() as (SyncOperationInput & { uploads?: PendingUpload[] })[];
      expect(pending!.uploads).toEqual([{ ...upload, assetId: 'a1' }]);
      expect(await TestBed.inject(LocalDb).getFile(upload.localId)).toBeDefined();

      // Torna la connexió: primer es confirma (no hi és), se'n demana un altre i es puja.
      TestBed.inject(NetworkStatus).reportSuccess();
      void queue.flush(true);
      (await next(`${BASE}/a1/complete`)).flush(
        { statusCode: 409, code: 'CONFLICT', message: 'Encara no hi ha cap fitxer pujat' },
        { status: 409, statusText: 'Conflict' },
      );
      (await next(BASE)).flush(target('a2'));
      (await next(`${BASE}/a2/complete`)).flush(ready('a2'));
      const link = await next('/api/sync');
      const [op] = link.request.body.operations as SyncOperationInput[];
      expect(op).toMatchObject({ attach: { attachmentIds: ['a2'] } });
      link.flush({ results: [{ id: op!.id, status: 'APPLIED' }] });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(queue.count()).toBe(0);
      vi.unstubAllGlobals();
    });

    it('discards a photo the server refuses and tells the patient', async () => {
      const upload = await ratedWithPhoto();
      await backOnlineWithRating();
      (await next(BASE)).flush(
        { statusCode: 400, code: 'MEDIA_REJECTED', message: 'El fitxer supera la mida màxima' },
        { status: 400, statusText: 'Bad Request' },
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
      const queue = TestBed.inject(SyncQueue);
      // No en queda cap: no hi ha res per afegir a la valoració.
      expect(queue.count()).toBe(0);
      http.expectNone('/api/sync');
      expect(queue.rejected()).toEqual([
        expect.objectContaining({
          operation: expect.objectContaining({ type: 'FEEDBACK_ATTACHMENTS' }),
          message: 'El fitxer supera la mida màxima',
          code: 'MEDIA_REJECTED',
        }),
      ]);
      expect(await TestBed.inject(LocalDb).getFile(upload.localId)).toBeUndefined();
    });
  });

  it('applies operations right away when online and reports rejections as errors', async () => {
    const queue = TestBed.inject(SyncQueue);
    const applied = queue.submit(complete('s1'));
    const req = await next('/api/sync');
    expect(req.request.body).toEqual({ operations: [complete('s1')] });
    req.flush({
      results: [{ id: 'op-s1', status: 'APPLIED', result: session('s1', '2026-11-28', 'DONE') }],
    });
    expect(await applied).toMatchObject({ status: 'applied', result: { status: 'DONE' } });
    expect(queue.count()).toBe(0);
    expect(queue.applied()).toBe(1);

    const rejected = queue.submit(feedback('s1'));
    (await next('/api/sync')).flush({
      results: [
        {
          id: 'fb-op-s1',
          status: 'REJECTED',
          error: { statusCode: 409, code: 'SESSION_NOT_AVAILABLE', message: 'Ja té valoració' },
        },
      ],
    });
    await expect(rejected).rejects.toMatchObject({
      status: 409,
      error: { code: 'SESSION_NOT_AVAILABLE' },
    });
    expect(queue.count()).toBe(0);
    // Qui l'esperava ja ha rebut l'error: no cal cap avís a part.
    expect(queue.rejected()).toEqual([]);
  });

  it('keeps the queue on the device and sends it once, in order, when the network is back', async () => {
    setDeviceOnline(false);
    const queue = TestBed.inject(SyncQueue);
    expect(await queue.submit(complete('s1'))).toEqual({ status: 'queued' });
    expect(await queue.submit(feedback('s1'))).toEqual({ status: 'queued' });
    expect(queue.count()).toBe(2);
    http.expectNone('/api/sync');

    // La app es torna a obrir: la cua continua al dispositiu.
    TestBed.resetTestingModule();
    setup();
    const reopened = TestBed.inject(SyncQueue);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reopened.pending().map((op) => op.id)).toEqual(['op-s1', 'fb-op-s1']);

    // Torna la xarxa: un sol lot amb les dues operacions, en ordre.
    setDeviceOnline(true);
    TestBed.tick();
    const req = await next('/api/sync');
    expect(req.request.body.operations.map((op: SyncOperationInput) => op.id)).toEqual([
      'op-s1',
      'fb-op-s1',
    ]);
    req.flush({
      results: [
        { id: 'op-s1', status: 'APPLIED' },
        { id: 'fb-op-s1', status: 'DUPLICATE' },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reopened.count()).toBe(0);
    http.expectNone('/api/sync');
  });

  it('sends one batch at a time and retries after a lost response', async () => {
    const queue = TestBed.inject(SyncQueue);
    const first = queue.submit(complete('s1'));
    const req1 = await next('/api/sync');
    const second = queue.submit(complete('s2'));
    // Mentre el primer lot no respon, no se n'envia cap altre.
    http.expectNone('/api/sync');
    // La resposta es perd: l'operació queda a la cua.
    req1.error(new ProgressEvent('error'), { status: 0 });
    expect(await first).toEqual({ status: 'queued' });
    expect(await second).toEqual({ status: 'queued' });
    expect(queue.pending().map((op) => op.id)).toEqual(['op-s1', 'op-s2']);

    TestBed.inject(NetworkStatus).reportSuccess();
    const retry = queue.flush();
    const req2 = await next('/api/sync');
    expect(req2.request.body.operations).toHaveLength(2);
    req2.flush({
      results: [
        { id: 'op-s1', status: 'DUPLICATE' },
        { id: 'op-s2', status: 'APPLIED' },
      ],
    });
    await retry;
    expect(queue.count()).toBe(0);
  });
});

describe('rejection reason (ADR-089)', () => {
  it('shows the server message, which already comes in the app language', () => {
    const message = 'Esta sesión ya tiene una valoración';
    expect(rejectionReason({ message, code: 'SESSION_NOT_AVAILABLE' }, 'es')).toBe(message);
  });

  it('falls back to the code text, or the unexpected one', () => {
    expect(rejectionReason({ message: ' ', code: 'SESSION_NOT_AVAILABLE' }, 'en')).toBe(
      'This session is not available right now.',
    );
    expect(rejectionReason({ message: '' }, 'es')).toBe(
      'Ha habido un error inesperado. Vuelve a intentarlo.',
    );
  });
});
