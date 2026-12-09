import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ApiErrorCode,
  FEEDBACK_MAX_ATTACHMENTS,
  type FeedbackResult,
  type Locale,
  type PlanSessionDetail,
} from '@e-rehab/shared';
import { IonButton, IonContent, ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { ChatStore } from '../chat/chat.store';
import { apiErrorCode, errorMessage } from '../core/api-error';
import { activeLocale, I18n, tr } from '../i18n/i18n.service';
import {
  OfflineAttachments,
  type PendingUpload,
  type SaveOutcome,
} from '../offline/offline-attachments';
import { formatBytes } from '../offline/offline-media';
import { longDate } from '../ui/calendar/calendar-dates';
import { ErButtonDirective } from '../ui/er-button.directive';
import { RatingSliderComponent } from '../ui/rating-slider.component';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PlanApi } from './plan.api';

/** Missatge breu de reforç positiu després de valorar (RF-03), en l'idioma de la app. */
export function encouragement(result: FeedbackResult): string {
  if (result.alerted) return tr('plan.feedback.encouragement.alerted');
  return tr(
    result.rating >= 8 ? 'plan.feedback.encouragement.great' : 'plan.feedback.encouragement.thanks',
  );
}

/** Inici del missatge d'«Observacions» en cada idioma (el pacient l'envia al fisioterapeuta). */
const DRAFT: Record<
  Locale,
  { rated: (rating: number) => string; text: (date: string, name: string, phase: number) => string }
> = {
  ca: {
    rated: (rating) => `, que he valorat amb un ${rating}/10`,
    text: (date, name, phase) => `Sobre la sessió del ${date} (${name}, fase ${phase} del pla)`,
  },
  es: {
    rated: (rating) => `, que he valorado con un ${rating}/10`,
    text: (date, name, phase) => `Sobre la sesión del ${date} (${name}, fase ${phase} del plan)`,
  },
  en: {
    rated: (rating) => `, which I rated ${rating}/10`,
    text: (date, name, phase) =>
      `About the session on ${date} (${name}, phase ${phase} of the plan)`,
  },
};

/** Text amb el context de la sessió per al xat («Observacions», RF-08), en l'idioma de la app. */
export function observationsDraft(
  session: Pick<PlanSessionDetail, 'localDate' | 'treatment' | 'phaseOrder'> | undefined,
  rating: number | null,
  locale: Locale = activeLocale(),
): string {
  if (!session) return '';
  const words = DRAFT[locale];
  const rated = rating === null ? '' : words.rated(rating);
  const date = longDate(session.localDate, locale);
  return `${words.text(date, session.treatment.name, session.phaseOrder + 1)}${rated}: `;
}

/**
 * Valoració de la sessió (RF-08): "EXPLICA'NS COM HA ANAT", valoració d'1 a 10, dubte o problema (sí/no)
 * i un comentari opcional. L'id del feedback es genera aquí perquè reenviar-lo no el dupliqui (ADR-032).
 * "Observacions" desa la valoració (si n'hi ha) i obre el xat amb el context de la sessió. Sense
 * connexió, la valoració queda a la cua i s'envia sola en tornar-la a tenir (ADR-046). Les fotos i els
 * vídeos (ADR-044) es desen al dispositiu i s'envien després de la valoració, també sense connexió
 * (ADR-087).
 */
@Component({
  selector: 'er-feedback',
  imports: [
    IonContent,
    IonButton,
    ScreenHeaderComponent,
    RatingSliderComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'plan.feedback.title' | translate" backHref="/tabs/inici" />
    <ion-content class="er-brand-bg ion-padding">
      <form class="er-stack" (submit)="$event.preventDefault(); send()">
        <h1 class="heading">{{ 'plan.feedback.heading' | translate }}</h1>
        @if (session.value(); as s) {
          <p class="context">{{ s.treatment.name }} · {{ date(s.localDate) }}</p>
        }

        <er-rating-slider
          [label]="'plan.feedback.rating' | translate"
          [minLabel]="'plan.feedback.ratingMin' | translate"
          [maxLabel]="'plan.feedback.ratingMax' | translate"
          [(value)]="rating"
        />

        <fieldset class="question">
          <legend>{{ 'plan.feedback.doubt' | translate }}</legend>
          <div class="choices">
            <ion-button
              erButton
              [pressed]="true"
              [selected]="hasDoubt() === true"
              (click)="hasDoubt.set(true)"
              >{{ 'common.yes' | translate }}</ion-button
            >
            <ion-button
              erButton
              [pressed]="true"
              [selected]="hasDoubt() === false"
              (click)="hasDoubt.set(false)"
              >{{ 'common.no' | translate }}</ion-button
            >
          </div>
        </fieldset>

        <label class="comment">
          <span>{{
            (hasDoubt() ? 'plan.feedback.commentDoubt' : 'plan.feedback.commentOptional')
              | translate
          }}</span>
          <textarea
            name="comment"
            rows="4"
            maxlength="2000"
            [value]="comment()"
            (input)="comment.set(textOf($event))"
          ></textarea>
        </label>

        <section class="attachments" aria-labelledby="attach-title">
          <p class="label" id="attach-title">
            {{ 'plan.feedback.attach.label' | translate: { max: maxAttachments } }}
          </p>
          @if (attachments().length) {
            <ul class="files">
              @for (file of attachments(); track file.upload.localId) {
                <li>
                  @if (file.preview) {
                    <img
                      [src]="file.preview"
                      [alt]="
                        'plan.feedback.attach.photoAlt' | translate: { name: file.upload.name }
                      "
                    />
                  } @else {
                    <span class="video" aria-hidden="true">🎬</span>
                  }
                  <span class="name">{{ file.upload.name }}</span>
                  <button
                    type="button"
                    class="link"
                    (click)="removeAttachment(file.upload.localId)"
                  >
                    {{ 'plan.feedback.attach.remove' | translate: { name: file.upload.name } }}
                  </button>
                </li>
              }
            </ul>
            <p class="hint" role="note">{{ 'plan.feedback.attach.background' | translate }}</p>
          }
          @if (attachments().length < maxAttachments) {
            <input
              #picker
              type="file"
              class="er-visually-hidden"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              tabindex="-1"
              aria-hidden="true"
              (change)="attach($event)"
            />
            <ion-button erButton expand="block" [disabled]="saving()" (click)="picker.click()">
              {{
                (saving() ? 'plan.feedback.attach.saving' : 'plan.feedback.attach.add') | translate
              }}
            </ion-button>
          }
        </section>

        @if (rating() === null) {
          <p class="hint">{{ 'plan.feedback.ratingHint' | translate }}</p>
        }
        <ion-button erButton expand="block" type="submit" [disabled]="!ready() || busy()">{{
          'plan.feedback.submit' | translate
        }}</ion-button>
        <ion-button erButton expand="block" [disabled]="busy()" (click)="observations()">{{
          'plan.feedback.observations' | translate
        }}</ion-button>
        <p class="hint">{{ 'plan.feedback.observationsHint' | translate }}</p>
      </form>
    </ion-content>
  `,
  styles: `
    .heading {
      margin: 0;
      text-align: center;
      font-size: 1.5rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .context {
      margin: 0;
      text-align: center;
    }
    .question {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 0.5rem;
      font-weight: 700;
      font-size: 1.1rem;
    }
    .choices {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }
    .comment {
      display: grid;
      gap: 0.5rem;
      font-weight: 700;
    }
    textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 0.75rem;
      border: 0;
      border-radius: 12px;
      background: rgb(255 255 255 / 94%);
      color: var(--er-near-black);
      font: inherit;
      font-weight: 400;
    }
    textarea:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    .hint {
      margin: 0;
      text-align: center;
    }
    .attachments {
      display: grid;
      gap: 0.5rem;
    }
    .label {
      margin: 0;
      font-weight: 700;
    }
    .files {
      display: grid;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .files li {
      display: grid;
      grid-template-columns: 3rem 1fr auto;
      align-items: center;
      gap: 0.5rem;
    }
    .files img {
      width: 3rem;
      height: 3rem;
      object-fit: cover;
      border-radius: 8px;
    }
    .video {
      font-size: 1.75rem;
      text-align: center;
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .link {
      min-height: 44px;
      border: 0;
      background: none;
      color: #ffffff;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
  `,
})
export class FeedbackPage {
  /** Id de la sessió (paràmetre de la ruta). */
  readonly id = input.required<string>();

  private readonly api = inject(PlanApi);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastController);
  private readonly chat = inject(ChatStore);
  private readonly i18n = inject(I18n);
  private readonly files = inject(OfflineAttachments);
  protected readonly session = this.api.session(this.id);

  /** Un sol id per a tots els reintents d'aquest formulari. */
  private readonly feedbackId = crypto.randomUUID();
  readonly rating = signal<number | null>(null);
  readonly hasDoubt = signal(false);
  readonly comment = signal('');
  protected readonly maxAttachments = FEEDBACK_MAX_ATTACHMENTS;
  /**
   * Fitxers desats al dispositiu (ADR-087): amb la valoració passen a la cua, que els puja quan hi ha
   * connexió. Si no s'envia la valoració, s'esborren en sortir.
   */
  readonly attachments = signal<{ upload: PendingUpload; preview: string | null }[]>([]);
  protected readonly saving = signal(false);
  protected readonly busy = signal(false);
  protected readonly ready = computed(() => this.rating() !== null);

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      for (const file of this.attachments()) {
        if (file.preview) URL.revokeObjectURL(file.preview);
        void this.files.remove(file.upload.localId);
      }
    });
  }

  protected async attach(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.saving.set(true);
    try {
      const saved = await this.files.save(file);
      if (!saved.ok) {
        await this.notify(this.saveError(saved), 'danger');
        return;
      }
      const preview = saved.upload.kind === 'IMAGE' ? URL.createObjectURL(file) : null;
      this.attachments.update((list) => [...list, { upload: saved.upload, preview }]);
    } finally {
      this.saving.set(false);
    }
  }

  private saveError(saved: Extract<SaveOutcome, { ok: false }>): string {
    switch (saved.reason) {
      case 'type':
        return this.i18n.t('plan.feedback.attach.invalidType');
      case 'size':
        return this.i18n.t('plan.feedback.attach.tooBig', {
          max: formatBytes(saved.maxBytes ?? 0),
        });
      case 'space':
        return this.i18n.t('plan.feedback.attach.noRoom');
      case 'storage':
        return this.i18n.t('plan.feedback.attach.notSaved');
    }
  }

  /** Es treu de la valoració i del dispositiu. */
  protected removeAttachment(localId: string): void {
    const file = this.attachments().find((a) => a.upload.localId === localId);
    if (file?.preview) URL.revokeObjectURL(file.preview);
    this.attachments.update((list) => list.filter((a) => a.upload.localId !== localId));
    void this.files.remove(localId);
  }

  /** Els fitxers ja són de la cua: la pàgina no els esborra en sortir. */
  private handOver(): void {
    for (const file of this.attachments()) if (file.preview) URL.revokeObjectURL(file.preview);
    this.attachments.set([]);
  }

  protected textOf(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  protected date(localDate: string): string {
    return this.i18n.longDate(localDate);
  }

  async send(): Promise<void> {
    if (this.rating() === null || this.busy()) return;
    if (await this.submit()) await this.router.navigateByUrl('/tabs/inici', { replaceUrl: true });
  }

  /** «Observacions»: es desa la valoració, si n'hi ha, i s'obre el xat amb el context. */
  async observations(): Promise<void> {
    if (this.busy()) return;
    const draft = observationsDraft(this.session.value(), this.rating(), this.i18n.lang());
    if (this.rating() !== null && !(await this.submit())) return;
    this.chat.draft.set({ text: draft, sessionId: this.id() });
    await this.router.navigateByUrl('/tabs/xat', { replaceUrl: true });
  }

  /** Envia la valoració. Cert si ja és desada (també si ja s'havia valorat abans). */
  private async submit(): Promise<boolean> {
    const rating = this.rating();
    if (rating === null) return false;
    this.busy.set(true);
    try {
      const outcome = await this.api.feedback(
        this.id(),
        {
          id: this.feedbackId,
          rating,
          hasDoubt: this.hasDoubt(),
          comment: this.comment().trim() || undefined,
        },
        this.attachments().map((a) => a.upload),
      );
      this.handOver();
      await this.notify(
        // Sense connexió, la valoració queda a la cua (ADR-046).
        outcome.status === 'queued'
          ? this.i18n.t('plan.feedback.queued')
          : encouragement(outcome.result),
        'dark',
      );
      return true;
    } catch (error) {
      // Ja s'havia valorat (p. ex., des d'un altre dispositiu): no hi ha res més a fer.
      if (apiErrorCode(error) === ApiErrorCode.SESSION_NOT_AVAILABLE) {
        await this.notify(errorMessage(error), 'dark');
        return true;
      }
      await this.notify(errorMessage(error), 'danger');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private async notify(message: string, color: 'dark' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3500, position: 'top', color });
    await toast.present();
  }
}
