import { Component, computed, inject, input, resource } from '@angular/core';
import { IonContent, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { marked } from 'marked';
import { isExternalUrl, isNative, openExternal } from '../core/native';
import { I18n } from '../i18n/i18n.service';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { LegalService } from './legal.service';

/**
 * Text legal vigent (RF-14), servit per l'API en Markdown en l'idioma de la app (capçalera
 * `Accept-Language`); si no hi és, l'API el dona en català i s'avisa. Angular saneja l'HTML resultant.
 * Els enllaços externs del text s'obren fora de l'app (ADR-070).
 */
@Component({
  selector: 'er-legal',
  imports: [IonContent, IonSpinner, ScreenHeaderComponent, TranslatePipe],
  host: { '(click)': 'onClick($event)' },
  template: `
    <er-screen-header
      [title]="doc.value()?.title ?? ('legal.page.fallbackTitle' | translate)"
      backHref="/tabs/inici"
    />
    <ion-content class="ion-padding">
      <article class="er-legal">
        @if (doc.isLoading()) {
          <ion-spinner [attr.aria-label]="'legal.page.loading' | translate" />
        } @else if (doc.error()) {
          <p role="alert">{{ 'legal.page.error' | translate }}</p>
        } @else if (doc.value(); as value) {
          @if (value.locale !== i18n.lang()) {
            <div class="er-callout" role="note">
              <p>{{ 'legal.onlyCatalan' | translate }}</p>
            </div>
          }
          <p class="meta">
            {{ 'legal.page.meta' | translate: { version: value.version, date: published() } }}
          </p>
          <div class="legal-body" [attr.lang]="value.locale" [innerHTML]="html()"></div>
        }
      </article>
    </ion-content>
  `,
  styles: `
    .er-legal {
      max-width: 42rem;
      margin: 0 auto;
      line-height: 1.6;
    }
    .meta {
      font-size: 0.875rem;
      opacity: 0.8;
    }
  `,
})
export class LegalPage {
  /** Paràmetre de la ruta: `terms`, `privacy`, `informed-consent` o `health-data`. */
  readonly type = input.required<string>();

  private readonly legal = inject(LegalService);
  protected readonly i18n = inject(I18n);
  // L'idioma forma part dels paràmetres: en canviar-lo es torna a demanar el text.
  protected readonly doc = resource({
    params: () => ({ type: this.type(), locale: this.i18n.lang() }),
    loader: ({ params }) => this.legal.document(params.type),
  });
  protected readonly html = computed(() => {
    const body = this.doc.value()?.body;
    return body ? (marked.parse(body, { async: false }) as string) : '';
  });
  protected readonly published = computed(() => {
    const at = this.doc.value()?.publishedAt;
    return at ? new Date(at).toLocaleDateString(this.i18n.intl(), { dateStyle: 'long' }) : '';
  });

  /**
   * Enllaços del Markdown (no són de la plantilla, no hi pot anar `erExternalLink`): els absoluts
   * s'obren al navegador del sistema a l'app nativa, i en una pestanya nova a la web.
   */
  onClick(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest<HTMLAnchorElement>('.legal-body a[href]');
    const href = link?.getAttribute('href');
    if (!link || !isExternalUrl(href)) return;
    if (isNative()) {
      event.preventDefault();
      void openExternal(href);
      return;
    }
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
}
