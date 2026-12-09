import {
  afterRenderEffect,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type CatalogMedia,
  type CatalogSubtitle,
  type Locale,
  LOCALE_NAMES,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { NetworkStatus } from '../offline/network-status';
import { OfflineMedia } from '../offline/offline-media';

/** Pista de subtítols ja a punt: URL `blob:` (ADR-083). */
interface ReadyTrack {
  locale: Locale;
  label: string;
  src: string;
}

/** Codi de `MediaError` quan el format no es pot reproduir (o el recurs no és adequat). */
const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

/**
 * Subtítols visibles per defecte en l'idioma de la app (ADR-083): la pista d'aquest idioma, «showing», i
 * les altres, desactivades (el control natiu del reproductor les ofereix).
 */
export function showTrackFor(tracks: ArrayLike<TextTrack> | undefined, locale: Locale): void {
  for (const track of Array.from(tracks ?? [])) {
    if (track.kind !== 'subtitles') continue;
    track.mode = track.language === locale ? 'showing' : 'disabled';
  }
}

/**
 * Reproductor de l'exercici (RF-07, ADR-028): vídeo natiu amb controls (accessibles amb el teclat),
 * `playsinline` per al mòbil i càrrega progressiva (la URL signada admet Range). Si l'exercici no té
 * vídeo, un marcador accessible: la descripció escrita de sota és l'alternativa textual (WCAG).
 * Si el vídeo s'ha descarregat (ADR-047), es fa servir la còpia del dispositiu, amb connexió o sense.
 * Subtítols WebVTT de cada idioma, visibles en el de la app (ADR-083). Si el dispositiu no pot
 * reproduir el vídeo (p. ex., WebM en iOS anterior al 17.4), un avís en lloc d'un reproductor trencat.
 */
@Component({
  selector: 'er-video-player',
  imports: [TranslatePipe],
  template: `
    @if (failure(); as reason) {
      <div
        class="placeholder"
        role="img"
        data-testid="video-failure"
        [attr.data-reason]="reason"
        [attr.aria-label]="
          (reason === 'unsupported' ? 'ui.video.cannotPlayLabel' : 'ui.video.failedLabel')
            | translate: { title: title() }
        "
      >
        <span aria-hidden="true">▶</span>
        <p>
          {{ (reason === 'unsupported' ? 'ui.video.cannotPlay' : 'ui.video.failed') | translate }}
        </p>
      </div>
    } @else if (src(); as url) {
      <video
        #player
        controls
        playsinline
        preload="metadata"
        [src]="url"
        [attr.poster]="posterSrc()"
        [attr.data-source]="local() ? 'device' : 'network'"
        [attr.aria-label]="'ui.video.label' | translate: { title: title() }"
        (error)="onError($event)"
      >
        @for (track of tracks(); track track.locale) {
          <track
            kind="subtitles"
            [attr.srclang]="track.locale"
            [attr.label]="track.label"
            [src]="track.src"
            [attr.default]="track.locale === i18n.lang() ? '' : null"
          />
        }
        <p>{{ 'ui.video.unsupported' | translate }}</p>
      </video>
    } @else if (offlineMissing()) {
      <div
        class="placeholder"
        role="img"
        [attr.aria-label]="'ui.video.notDownloadedLabel' | translate: { title: title() }"
      >
        <span aria-hidden="true">▶</span>
        <p>{{ 'ui.video.notDownloaded' | translate }}</p>
      </div>
    } @else {
      <div
        class="placeholder"
        role="img"
        [attr.aria-label]="'ui.video.unavailableLabel' | translate: { title: title() }"
      >
        <span aria-hidden="true">▶</span>
        <p>{{ 'ui.video.unavailable' | translate }}</p>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      aspect-ratio: 16 / 9;
      border-radius: 16px;
      overflow: hidden;
      background: var(--er-near-black);
    }
    video {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: var(--er-near-black);
    }
    .placeholder {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100%;
      color: #ffffff;
      text-align: center;
      padding: 1rem;
    }
    .placeholder span {
      font-size: 2.5rem;
    }
  `,
})
export class VideoPlayerComponent {
  readonly video = input<CatalogMedia | null>(null);
  readonly poster = input<string | null>(null);
  /** La miniatura com a fitxer (per fer servir la còpia descarregada). */
  readonly posterMedia = input<CatalogMedia | null | undefined>(null);
  readonly title = input.required<string>();
  /** Subtítols de tots els idiomes que en tenen (ADR-083). */
  readonly subtitles = input<readonly CatalogSubtitle[]>([]);

  private readonly media = inject(OfflineMedia);
  private readonly network = inject(NetworkStatus);
  protected readonly i18n = inject(I18n);
  private readonly player = viewChild<ElementRef<HTMLVideoElement>>('player');
  private readonly localVideo = signal<string | null>(null);
  private readonly localPoster = signal<string | null>(null);
  protected readonly tracks = signal<ReadyTrack[]>([]);
  /** El vídeo no s'ha pogut reproduir: format no admès al dispositiu o error de càrrega. */
  protected readonly failure = signal<'unsupported' | 'failed' | null>(null);

  protected readonly local = computed(() => this.localVideo() !== null);
  protected readonly src = computed(
    () => this.localVideo() ?? (this.network.online() ? (this.video()?.url ?? null) : null),
  );
  protected readonly posterSrc = computed(
    () => this.localPoster() ?? (this.network.online() ? this.poster() : null),
  );
  /** Hi ha vídeo, però sense connexió i sense còpia al dispositiu. */
  protected readonly offlineMissing = computed(() => !!this.video() && !this.network.online());

  constructor() {
    effect(() => {
      const video = this.video();
      const poster = this.posterMedia();
      this.media.downloaded();
      untracked(() => void this.resolve(video, poster));
    });
    // Un altre vídeo (o tornar a tenir connexió): es torna a provar.
    effect(() => {
      this.video();
      this.network.online();
      untracked(() => this.failure.set(null));
    });
    effect(() => {
      const subtitles = this.subtitles();
      this.media.downloaded();
      this.network.online();
      untracked(() => void this.resolveTracks(subtitles));
    });
    // Després de pintar les pistes, o si canvia l'idioma, es mostra la de l'idioma de la app.
    afterRenderEffect(() => {
      const locale = this.i18n.lang();
      this.tracks();
      showTrackFor(this.player()?.nativeElement.textTracks, locale);
    });
    // Chromium fa la seva selecció automàtica de pistes en una tasca posterior a la inserció i, si ja
    // n'hi ha una de visible, n'encén una altra. Quan arriba cada pista (`addtrack`, després d'aquesta
    // selecció), es torna a deixar visible només la de l'idioma. L'usuari tria després amb el control.
    afterRenderEffect((onCleanup) => {
      const textTracks = this.player()?.nativeElement.textTracks;
      // jsdom (tests) en fa un array sense esdeveniments; als navegadors sempre és un EventTarget.
      if (typeof textTracks?.addEventListener !== 'function') return;
      const reapply = (): void => showTrackFor(textTracks, this.i18n.lang());
      textTracks.addEventListener('addtrack', reapply);
      onCleanup(() => textTracks.removeEventListener('addtrack', reapply));
    });
  }

  protected onError(event: Event): void {
    const element = event.target as HTMLVideoElement;
    const mimeType = this.video()?.mimeType;
    // Només és «no es pot reproduir» si el navegador diu que aquest format no el sap reproduir.
    const unsupported =
      element.error?.code === MEDIA_ERR_SRC_NOT_SUPPORTED &&
      !!mimeType &&
      element.canPlayType(mimeType) === '';
    this.failure.set(unsupported ? 'unsupported' : 'failed');
  }

  private async resolveTracks(subtitles: readonly CatalogSubtitle[]): Promise<void> {
    const resolved = await Promise.all(
      subtitles.map(async (subtitle) => {
        const src = await this.media.textTrackUrl(subtitle);
        return src ? { locale: subtitle.locale, label: LOCALE_NAMES[subtitle.locale], src } : null;
      }),
    );
    // Si mentrestant han canviat els subtítols, aquest resultat ja no val.
    if (subtitles !== this.subtitles()) return;
    this.tracks.set(resolved.filter((track): track is ReadyTrack => track !== null));
  }

  private async resolve(
    video: CatalogMedia | null,
    poster: CatalogMedia | null | undefined,
  ): Promise<void> {
    const [videoUrl, posterUrl] = await Promise.all([
      this.media.localUrl(video),
      this.media.localUrl(poster),
    ]);
    // Si mentrestant ha canviat l'exercici, aquest resultat ja no val.
    if (video !== this.video()) return;
    this.localVideo.set(videoUrl);
    this.localPoster.set(posterUrl);
  }
}
