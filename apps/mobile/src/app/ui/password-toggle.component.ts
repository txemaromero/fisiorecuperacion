import { Component, ElementRef, inject, signal } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { eyeOffOutline, eyeOutline } from 'ionicons/icons';

/**
 * Botó per veure o amagar la contrasenya d'un `ion-input` (`slot="end"`). Substitueix
 * `ion-input-password-toggle`, que té el nom accessible escrit en anglès («Show password») i no es pot
 * traduir: aquí surt de l'i18n de la app. És un botó de commutació (`aria-pressed`).
 */
@Component({
  selector: 'er-password-toggle',
  imports: [IonButton, IonIcon, TranslatePipe],
  template: `
    <ion-button
      fill="clear"
      shape="round"
      type="button"
      [attr.aria-label]="(visible() ? 'ui.password.hide' : 'ui.password.show') | translate"
      [attr.aria-pressed]="visible()"
      (pointerdown)="$event.preventDefault()"
      (click)="toggle()"
    >
      <ion-icon
        slot="icon-only"
        aria-hidden="true"
        [name]="visible() ? 'eye-off-outline' : 'eye-outline'"
      />
    </ion-button>
  `,
})
export class PasswordToggleComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** La contrasenya es veu (l'`ion-input` és de tipus `text`). */
  protected readonly visible = signal(false);

  constructor() {
    addIcons({ eyeOutline, eyeOffOutline });
  }

  protected toggle(): void {
    const input = this.host.nativeElement.closest('ion-input');
    if (!input) return;
    this.visible.update((visible) => !visible);
    input.type = this.visible() ? 'text' : 'password';
  }
}
