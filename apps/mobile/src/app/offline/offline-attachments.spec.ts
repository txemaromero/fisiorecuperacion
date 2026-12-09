import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FEEDBACK_UPLOAD_DEFAULTS, type OfflineBundle } from '@e-rehab/shared';
import { UploadError } from '../core/upload';
import { provideI18nTesting } from '../i18n/testing';
import { LocalDb } from './local-db';
import {
  DiscardedUpload,
  isPermanentUploadError,
  OfflineAttachments,
  type PendingUpload,
} from './offline-attachments';
import { OfflineStore } from './offline-store';

const BASE = '/api/sessions/s1/feedback/attachments';
const target = (id: string) => ({
  asset: { id, kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 3, status: 'PENDING' },
  upload: {
    method: 'PUT',
    url: `/media/uploads/${id}`,
    headers: { 'Content-Type': 'image/png' },
    maxBytes: 10_000,
    expiresAt: '2026-12-07T12:00:00.000Z',
  },
});
const ready = (id: string) => ({
  id,
  kind: 'IMAGE',
  mimeType: 'image/png',
  sizeBytes: 3,
  status: 'READY',
});

describe('OfflineAttachments (ADR-087)', () => {
  let http: HttpTestingController;
  let files: OfflineAttachments;
  const bundle = signal<OfflineBundle | null>(null);
  const photo = () => new File(['png'], 'genoll.png', { type: 'image/png' });

  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 100; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  beforeEach(async () => {
    await new LocalDb().clearAll();
    bundle.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: OfflineStore, useValue: { bundle } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    files = TestBed.inject(OfflineAttachments);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
    delete (navigator as { storage?: unknown }).storage;
  });

  it('saves photos and videos on the device within the limits and with room', async () => {
    const saved = await files.save(photo());
    expect(saved).toMatchObject({
      ok: true,
      upload: { kind: 'IMAGE', mimeType: 'image/png', name: 'genoll.png', sizeBytes: 3 },
    });
    const { localId } = (saved as { upload: PendingUpload }).upload;
    expect(await (await TestBed.inject(LocalDb).getFile(localId))?.text()).toBe('png');
    await files.remove(localId);
    expect(await TestBed.inject(LocalDb).getFile(localId)).toBeUndefined();

    expect(await files.save(new File(['x'], 'notes.txt', { type: 'text/plain' }))).toEqual({
      ok: false,
      reason: 'type',
    });
    // Els límits són els del paquet; sense paquet, els per defecte de l'API.
    expect(files.limits()).toEqual(FEEDBACK_UPLOAD_DEFAULTS);
    bundle.set({ uploadLimits: { imageBytes: 2, videoBytes: 10 } } as OfflineBundle);
    expect(await files.save(photo())).toEqual({ ok: false, reason: 'size', maxBytes: 2 });

    bundle.set(null);
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { estimate: async () => ({ quota: 100, usage: 99 }) },
    });
    expect(await files.save(photo())).toEqual({ ok: false, reason: 'space' });
  });

  it('uploads in three steps and, when resuming, confirms first', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const { upload } = (await files.save(photo())) as { upload: PendingUpload };
    const requested = vi.fn(async () => undefined);

    const done = files.upload('s1', upload, requested);
    const request = await next(BASE);
    expect(request.request.body).toEqual({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 3 });
    request.flush(target('a1'));
    (await next(`${BASE}/a1/complete`)).flush(ready('a1'));
    expect(await done).toBe('a1');
    // L'id es desa abans de pujar: si es talla, en reprendre ja se sap quin era.
    expect(requested).toHaveBeenCalledWith('a1');
    expect(fetchMock).toHaveBeenCalledWith(
      '/media/uploads/a1',
      expect.objectContaining({ method: 'PUT' }),
    );

    // Ja s'havia pujat i es va perdre la resposta: només cal confirmar.
    const confirmed = files.upload('s1', { ...upload, assetId: 'a1' }, requested);
    (await next(`${BASE}/a1/complete`)).flush(ready('a1'));
    expect(await confirmed).toBe('a1');

    // L'objecte no hi és (no es va arribar a pujar): se'n demana un altre.
    const again = files.upload('s1', { ...upload, assetId: 'a1' }, requested);
    (await next(`${BASE}/a1/complete`)).flush(
      { statusCode: 409, code: 'CONFLICT', message: 'Encara no hi ha cap fitxer pujat' },
      { status: 409, statusText: 'Conflict' },
    );
    (await next(BASE)).flush(target('a2'));
    (await next(`${BASE}/a2/complete`)).flush(ready('a2'));
    expect(await again).toBe('a2');

    // El servidor ja l'havia rebutjat, o el fitxer ja no és al dispositiu: no es pot fer res.
    const rejected = files.upload('s1', { ...upload, assetId: 'a3' }, requested);
    (await next(`${BASE}/a3/complete`)).flush({ ...ready('a3'), status: 'REJECTED' });
    await expect(rejected).rejects.toBeInstanceOf(DiscardedUpload);
    await files.remove(upload.localId);
    await expect(files.upload('s1', upload, requested)).rejects.toBeInstanceOf(DiscardedUpload);
  });

  it('tells the errors worth retrying from the ones that will not change', () => {
    expect(isPermanentUploadError(new DiscardedUpload('x'))).toBe(true);
    expect(isPermanentUploadError(new UploadError(403))).toBe(true);
    for (const status of [400, 409, 413, 422]) {
      expect(isPermanentUploadError(new HttpErrorResponse({ status }))).toBe(true);
    }
    for (const status of [0, 401, 408, 429, 500, 503]) {
      expect(isPermanentUploadError(new HttpErrorResponse({ status }))).toBe(false);
    }
    expect(isPermanentUploadError(new UploadError(503))).toBe(false);
    // `fetch` sense xarxa.
    expect(isPermanentUploadError(new TypeError('Failed to fetch'))).toBe(false);
  });
});
