import { Component, computed, inject, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CONSENT_DOCUMENT,
  type ConsentType,
  isRequiredConsent,
  type LegalDocumentType,
} from '@e-rehab/shared';
import { IonCheckbox, IonItem, IonNote } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n } from '../i18n/i18n.service';
import { LEGAL_SLUG } from './legal.service';

/** Clau del text de cada casella (`legal.consents.…`). */
const LABELS: Record<ConsentType, string> = {
  INFORMED: 'legal.consents.informed',
  TERMS: 'legal.consents.terms',
  PRIVACY: 'legal.consents.privacy',
  HEALTH_DATA: 'legal.consents.healthData',
  ANALYTICS: 'legal.consents.analytics',
  MARKETING: 'legal.consents.marketing',
};

/** Clau del nom de cada text legal a «Llegir: …» (`legal.docs.…`). */
const DOC_TITLES: Record<LegalDocumentType, string> = {
  INFORMED_CONSENT: 'legal.docs.informedConsent',
  TERMS: 'legal.docs.terms',
  PRIVACY: 'legal.docs.privacy',
  HEALTH_DATA: 'legal.docs.healthData',
};

/**
 * Llista de consentiments (RF-02): una casella per a cadascun, sense marcar per defecte, i un enllaç al
 * text corresponent. Els obligatoris i els opcionals es distingeixen clarament.
 */
@Component({
  selector: 'er-consent-checklist',
  imports: [IonItem, IonCheckbox, IonNote, RouterLink, TranslatePipe],
  template: `
    <!-- Una llista normal: cada element té la casella i l'enllaç al text (dins d'un ion-list, l'enllaç
         quedaria fora de cap element de la llista). -->
    <ul class="consents">
      @for (item of items(); track item.type) {
        <li>
          <ion-item lines="none">
            <ion-checkbox
              labelPlacement="end"
              justify="start"
              [checked]="value()[item.type] === true"
              (ionChange)="toggle(item.type, $event.detail.checked)"
              [attr.data-consent]="item.type"
            >
              <span class="label">
                {{ item.label }}
                @if (!item.required) {
                  <ion-note>{{ 'legal.consents.optional' | translate }}</ion-note>
                }
              </span>
            </ion-checkbox>
          </ion-item>
          <a class="read" [routerLink]="['/legal', item.slug]">{{
            'legal.consents.read' | translate: { title: item.docTitle }
          }}</a>
        </li>
      }
    </ul>
  `,
  styles: `
    .consents {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    ion-item {
      --padding-start: 0;
      --min-height: 44px;
    }
    .label {
      white-space: normal;
      line-height: 1.4;
    }
    .read {
      display: inline-block;
      min-height: 44px;
      padding: 0 0 0.5rem 2.25rem;
      font-size: 0.875rem;
    }
  `,
})
export class ConsentChecklistComponent {
  readonly types = input.required<readonly ConsentType[]>();
  /** Nom del menor quan qui accepta és el tutor. */
  readonly onBehalfOf = input<string | null>(null);
  readonly value = model.required<Partial<Record<ConsentType, boolean>>>();

  private readonly i18n = inject(I18n);

  protected readonly items = computed(() => {
    const who = this.onBehalfOf();
    return this.types().map((type) => ({
      type,
      required: isRequiredConsent(type),
      label:
        type === 'HEALTH_DATA' && who
          ? this.i18n.t('legal.consents.healthDataFor', { name: who })
          : this.i18n.t(LABELS[type]),
      slug: LEGAL_SLUG[CONSENT_DOCUMENT[type]],
      docTitle: this.i18n.t(DOC_TITLES[CONSENT_DOCUMENT[type]]),
    }));
  });

  protected toggle(type: ConsentType, checked: boolean): void {
    this.value.update((current) => ({ ...current, [type]: checked }));
  }
}

/** Cert si tots els consentiments obligatoris de la llista estan acceptats. */
export function requiredAccepted(
  types: readonly ConsentType[],
  value: Partial<Record<ConsentType, boolean>>,
): boolean {
  return types.filter(isRequiredConsent).every((type) => value[type] === true);
}
