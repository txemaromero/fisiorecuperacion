import { Directive, ElementRef, inject } from '@angular/core';
import { isExternalUrl, isNative, openExternal } from '../core/native';

/**
 * Enllaços que surten de l'app (`<a href>` o `ion-button[href]`, ADR-070). A la web no fa res: hi queda
 * el `target="_blank"` de l'element. A l'app nativa, el WebView no ha de navegar fora de l'app: s'atura
 * la navegació i l'adreça s'obre al navegador del sistema (`openExternal`). Només per a `http(s)`: els
 * `mailto:` i les rutes internes no hi passen.
 *
 *   <ion-button erButton erExternalLink [href]="url" target="_blank" rel="noopener noreferrer">
 */
@Directive({
  selector: '[erExternalLink]',
  host: { '(click)': 'onClick($event)' },
})
export class ErExternalLinkDirective {
  private readonly host = inject<ElementRef<HTMLElement & { href?: unknown }>>(ElementRef);

  onClick(event: Event): void {
    if (!isNative()) return;
    const url = linkTarget(this.host.nativeElement);
    if (!url) return;
    event.preventDefault();
    void openExternal(url);
  }
}

/** L'adreça de l'element: la propietat `href` (`<a>`, `ion-button`) o, si no, l'atribut. */
function linkTarget(element: HTMLElement & { href?: unknown }): string | null {
  const href =
    typeof element.href === 'string' && element.href ? element.href : element.getAttribute('href');
  return isExternalUrl(href) ? href : null;
}
