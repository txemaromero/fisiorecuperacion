import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { CatalogMedia, CatalogSubtitle } from '@e-rehab/shared';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { NetworkStatus } from '../offline/network-status';
import { OfflineMedia } from '../offline/offline-media';
import { showTrackFor, VideoPlayerComponent } from './video-player.component';

const VIDEO: CatalogMedia = {
  url: '/api/media/v.webm?sig=1',
  mimeType: 'video/webm',
  assetId: 'v',
};
const subtitle = (locale: CatalogSubtitle['locale']): CatalogSubtitle => ({
  locale,
  url: `/api/media/${locale}.vtt?sig=1`,
  mimeType: 'text/vtt',
  assetId: `s-${locale}`,
  sizeBytes: 120,
});

/** Deixa acabar les promeses dels efectes (pistes, còpia local) i torna a pintar. */
async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }
}

describe('VideoPlayerComponent', () => {
  const online = signal(true);
  const textTrackUrl = vi.fn(
    async (media: CatalogMedia): Promise<string | null> => `blob:track-${media.assetId}`,
  );
  const localUrl = vi.fn(
    async (_media: CatalogMedia | null | undefined): Promise<string | null> => null,
  );

  beforeEach(() => {
    online.set(true);
    textTrackUrl.mockClear();
    localUrl.mockReset().mockResolvedValue(null);
    TestBed.configureTestingModule({
      providers: [
        provideI18nTesting(),
        { provide: NetworkStatus, useValue: { online } },
        {
          provide: OfflineMedia,
          useValue: { downloaded: signal(new Set<string>()), localUrl, textTrackUrl },
        },
      ],
    });
  });

  afterEach(() => localStorage.removeItem('er.locale'));

  async function render(subtitles: CatalogSubtitle[] = []) {
    const fixture = TestBed.createComponent(VideoPlayerComponent);
    fixture.componentRef.setInput('video', VIDEO);
    fixture.componentRef.setInput('title', 'Flexió de genoll');
    fixture.componentRef.setInput('subtitles', subtitles);
    fixture.detectChanges();
    await settle(fixture);
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element, video: () => element.querySelector('video') };
  }

  it('adds a subtitle track per language and shows the one in the app language', async () => {
    const { fixture, element } = await render([subtitle('ca'), subtitle('es')]);
    const tracks = [...element.querySelectorAll('track')];
    expect(tracks.map((t) => [t.getAttribute('srclang'), t.getAttribute('label')])).toEqual([
      ['ca', 'Català'],
      ['es', 'Castellano'],
    ]);
    // Sempre una URL blob: (del mateix origen), mai la URL signada.
    expect(tracks.map((t) => (t as HTMLTrackElement).src)).toEqual([
      'blob:track-s-ca',
      'blob:track-s-es',
    ]);
    expect(tracks.map((t) => t.getAttribute('kind'))).toEqual(['subtitles', 'subtitles']);
    expect(tracks.map((t) => t.hasAttribute('default'))).toEqual([true, false]);

    TestBed.inject(I18n).use('es', false);
    await settle(fixture);
    expect([...element.querySelectorAll('track')].map((t) => t.hasAttribute('default'))).toEqual([
      false,
      true,
    ]);
  });

  it('leaves out the subtitles it cannot get', async () => {
    textTrackUrl.mockImplementationOnce(async () => null);
    const { element } = await render([subtitle('ca'), subtitle('en')]);
    expect([...element.querySelectorAll('track')].map((t) => t.getAttribute('srclang'))).toEqual([
      'en',
    ]);
  });

  it('shows only the app language track again when the browser adds its tracks', async () => {
    // Una llista de pistes amb esdeveniments, com la dels navegadors (la de jsdom és un array).
    const ca = { kind: 'subtitles', language: 'ca', mode: 'disabled' } as TextTrack;
    const es = { kind: 'subtitles', language: 'es', mode: 'disabled' } as TextTrack;
    const list = Object.assign(new EventTarget(), { length: 2, 0: ca, 1: es });
    const getter = vi
      .spyOn(HTMLMediaElement.prototype, 'textTracks', 'get')
      .mockReturnValue(list as unknown as TextTrackList);
    try {
      const { fixture } = await render([subtitle('ca'), subtitle('es')]);
      expect([ca.mode, es.mode]).toEqual(['showing', 'disabled']);

      // La selecció automàtica de Chromium n'encén una altra després d'inserir-les.
      es.mode = 'showing';
      list.dispatchEvent(new Event('addtrack'));
      expect([ca.mode, es.mode]).toEqual(['showing', 'disabled']);

      // Sense el reproductor, ja no s'escolta la llista.
      fixture.destroy();
      es.mode = 'showing';
      list.dispatchEvent(new Event('addtrack'));
      expect(es.mode).toBe('showing');
    } finally {
      getter.mockRestore();
    }
  });

  it('turns on only the track in the app language', () => {
    const tracks = [
      { kind: 'subtitles', language: 'ca', mode: 'disabled' },
      { kind: 'subtitles', language: 'es', mode: 'showing' },
      { kind: 'metadata', language: 'ca', mode: 'hidden' },
    ] as unknown as TextTrack[];
    showTrackFor(tracks, 'ca');
    expect(tracks.map((t) => t.mode)).toEqual(['showing', 'disabled', 'hidden']);
    expect(() => showTrackFor(undefined, 'ca')).not.toThrow();
  });

  it('says so when the device cannot play the video format, instead of a broken player', async () => {
    const { fixture, element, video } = await render();
    const player = video()!;
    Object.defineProperty(player, 'error', { value: { code: 4 } });
    player.canPlayType = () => '';
    player.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    const failure = element.querySelector('[data-testid="video-failure"]')!;
    expect(failure.getAttribute('data-reason')).toBe('unsupported');
    expect(failure.getAttribute('role')).toBe('img');
    expect(failure.getAttribute('aria-label')).toBe(
      'Vídeo que no es pot reproduir: Flexió de genoll',
    );
    expect(failure.textContent).toContain('Aquest dispositiu no pot reproduir aquest vídeo');
    expect(video()).toBeNull();

    // Un altre vídeo: es torna a provar.
    fixture.componentRef.setInput('video', { ...VIDEO, url: '/api/media/w.mp4?sig=1' });
    await settle(fixture);
    expect(element.querySelector('[data-testid="video-failure"]')).toBeNull();
    expect(video()?.getAttribute('src')).toBe('/api/media/w.mp4?sig=1');
  });

  it('tells a loading error apart from an unsupported format', async () => {
    const { fixture, element, video } = await render();
    const player = video()!;
    Object.defineProperty(player, 'error', { value: { code: 2 } });
    player.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    const failure = element.querySelector('[data-testid="video-failure"]')!;
    expect(failure.getAttribute('data-reason')).toBe('failed');
    expect(failure.textContent).toContain('No s’ha pogut carregar el vídeo');
  });

  it('plays the copy on the device when it has been downloaded', async () => {
    localUrl.mockImplementation(async (media) => (media === VIDEO ? 'blob:video' : null));
    const { video } = await render();
    expect(video()?.getAttribute('src')).toBe('blob:video');
    expect(video()?.getAttribute('data-source')).toBe('device');
  });
});
