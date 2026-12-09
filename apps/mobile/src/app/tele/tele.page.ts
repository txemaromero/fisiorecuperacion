import { Component, computed, inject, type OnDestroy, signal } from '@angular/core';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  joinWindow,
  MAX_PREFERRED_SLOTS,
  PREFERRED_SLOT_DAYS,
  SLOT_PERIOD_LABELS,
  type SlotPeriod,
  TELECONSULTATION_REASON_MAX,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { IonButton, IonContent, IonRouterLink, IonSpinner, ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { I18n } from '../i18n/i18n.service';
import { addDays, todayLocal } from '../ui/calendar/calendar-dates';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { TeleCardComponent } from './tele-card.component';
import { TeleApi } from './tele.api';

type SlotForm = FormGroup<{ date: FormControl<string>; period: FormControl<SlotPeriod> }>;

/** Tele-consultes en curs (programades que no han acabat i peticions) i historial. */
export function splitTeleconsultations(
  all: readonly TeleconsultationView[],
  now: Date,
): {
  upcoming: TeleconsultationView[];
  requested: TeleconsultationView[];
  past: TeleconsultationView[];
} {
  const upcoming = all
    .filter(
      (c) =>
        c.status === 'SCHEDULED' &&
        !!c.scheduledAt &&
        joinWindow(c.scheduledAt, c.durationMinutes).closesAt >= now,
    )
    .sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
  const requested = all.filter((c) => c.status === 'REQUESTED');
  const open = new Set([...upcoming, ...requested].map((c) => c.id));
  const past = all.filter((c) => !open.has(c.id));
  return { upcoming, requested, past };
}

/**
 * Pestanya Tele Fisio (RF-11): la tele-consulta programada amb «Unir-se», les peticions pendents, el
 * formulari per demanar-ne una (motiu i fins a 3 franges) i l'historial. La consulta asíncrona (fotos i
 * vídeos) va pel xat i per la valoració de les sessions.
 */
@Component({
  selector: 'er-tele',
  imports: [
    IonContent,
    IonButton,
    IonSpinner,
    RouterLink,
    IonRouterLink,
    ReactiveFormsModule,
    ScreenHeaderComponent,
    TeleCardComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'tele.page.title' | translate" backHref="" />
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @if (loading()) {
          <ion-spinner name="crescent" [attr.aria-label]="'tele.page.loading' | translate" />
        }

        <section aria-labelledby="tele-next">
          <h2 class="er-section-title" id="tele-next">{{ 'tele.page.mine' | translate }}</h2>
          @for (c of groups().upcoming; track c.id) {
            <er-tele-card [consultation]="c" [now]="now()" (cancelled)="cancel($event)" />
          }
          @for (c of groups().requested; track c.id) {
            <er-tele-card [consultation]="c" [now]="now()" (cancelled)="cancel($event)" />
          }
          @if (!loading() && !groups().upcoming.length && !groups().requested.length) {
            <p>{{ 'tele.page.none' | translate }}</p>
          }
        </section>

        <section aria-labelledby="tele-ask">
          <h2 class="er-section-title" id="tele-ask">{{ 'tele.request.title' | translate }}</h2>
          <p>{{ 'tele.request.intro' | translate }}</p>
          <form class="er-stack" [formGroup]="form" (ngSubmit)="request()" novalidate>
            <label class="field">
              <span>{{ 'tele.request.reason' | translate }}</span>
              <textarea
                formControlName="reason"
                rows="3"
                [attr.maxlength]="reasonMax"
                [attr.aria-invalid]="form.controls.reason.invalid && form.controls.reason.touched"
              ></textarea>
            </label>
            @if (form.controls.reason.invalid && form.controls.reason.touched) {
              <p class="error" role="alert">{{ 'tele.request.reasonRequired' | translate }}</p>
            }

            <fieldset formArrayName="slots">
              <legend>{{ 'tele.request.slots' | translate: { max: maxSlots } }}</legend>
              @for (slot of form.controls.slots.controls; track slot; let i = $index) {
                <div class="slot" [formGroupName]="i">
                  <label class="field">
                    <span>{{ 'tele.request.day' | translate: { n: i + 1 } }}</span>
                    <select formControlName="date">
                      @for (day of days(); track day.value) {
                        <option [value]="day.value">{{ day.label }}</option>
                      }
                    </select>
                  </label>
                  <label class="field">
                    <span>{{ 'tele.request.period' | translate: { n: i + 1 } }}</span>
                    <select formControlName="period">
                      @for (period of periods(); track period.value) {
                        <option [value]="period.value">{{ period.label }}</option>
                      }
                    </select>
                  </label>
                  @if (form.controls.slots.length > 1) {
                    <button type="button" class="link" (click)="removeSlot(i)">
                      {{ 'tele.request.removeSlot' | translate: { n: i + 1 } }}
                    </button>
                  }
                </div>
              }
            </fieldset>
            @if (form.controls.slots.length < maxSlots) {
              <button type="button" class="link" (click)="addSlot()">
                {{ 'tele.request.addSlot' | translate }}
              </button>
            }
            <ion-button erButton expand="block" type="submit" [disabled]="busy()">{{
              'tele.request.submit' | translate
            }}</ion-button>
          </form>
        </section>

        <section aria-labelledby="tele-async">
          <h2 class="er-section-title" id="tele-async">{{ 'tele.async.title' | translate }}</h2>
          <p>{{ 'tele.async.text' | translate }}</p>
          <ion-button erButton expand="block" routerLink="/tabs/xat">{{
            'tele.async.openChat' | translate
          }}</ion-button>
        </section>

        @if (groups().past.length) {
          <section aria-labelledby="tele-history">
            <h2 class="er-section-title" id="tele-history">{{ 'tele.history' | translate }}</h2>
            @for (c of groups().past; track c.id) {
              <er-tele-card [consultation]="c" [now]="now()" />
            }
          </section>
        }
      </div>
    </ion-content>
  `,
  styles: `
    section {
      display: grid;
      gap: 0.75rem;
    }
    p {
      margin: 0;
    }
    fieldset {
      display: grid;
      gap: 0.75rem;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 0.5rem;
      font-weight: 700;
    }
    .slot {
      display: grid;
      /* Dia i franja de costat només si hi cap la data sencera («dimecres, 9 de desembre»); si no, a sota. */
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
      gap: 0.5rem;
      padding: 0.75rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 25%);
    }
    .slot .link {
      grid-column: 1 / -1;
    }
    .field {
      display: grid;
      gap: 0.35rem;
      font-weight: 700;
    }
    textarea,
    select {
      width: 100%;
      min-height: 44px;
      box-sizing: border-box;
      padding: 0.6rem;
      border: 0;
      border-radius: 12px;
      background: rgb(255 255 255 / 94%);
      color: var(--er-near-black);
      font: inherit;
      font-weight: 400;
    }
    textarea:focus-visible,
    select:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    .error {
      font-weight: 700;
      color: #ffd54f;
    }
    .link {
      justify-self: start;
      min-height: 44px;
      border: 0;
      background: none;
      color: #ffffff;
      font: inherit;
      font-weight: 700;
      text-decoration: underline;
      cursor: pointer;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class TelePage implements OnDestroy {
  private readonly api = inject(TeleApi);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);

  protected readonly reasonMax = TELECONSULTATION_REASON_MAX;
  protected readonly maxSlots = MAX_PREFERRED_SLOTS;
  protected readonly periods = computed(() => {
    const labels = SLOT_PERIOD_LABELS[this.i18n.lang()];
    return (Object.keys(labels) as SlotPeriod[]).map((value) => ({ value, label: labels[value] }));
  });
  /** Dies que es poden proposar (els valors no canvien; les etiquetes segueixen l'idioma). */
  private readonly dayValues = Array.from({ length: PREFERRED_SLOT_DAYS + 1 }, (_, i) =>
    addDays(todayLocal(), i),
  );
  protected readonly days = computed(() =>
    this.dayValues.map((value, i) => {
      const date = this.i18n.longDate(value);
      return { value, label: i === 0 ? this.i18n.t('tele.request.today', { date }) : date };
    }),
  );

  readonly consultations = signal<TeleconsultationView[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  /** Hora actual (cada 30 s): activa «Unir-se» sense recarregar. */
  readonly now = signal(new Date());
  protected readonly groups = computed(() =>
    splitTeleconsultations(this.consultations(), this.now()),
  );
  private readonly timer = setInterval(() => this.now.set(new Date()), 30_000);

  readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(TELECONSULTATION_REASON_MAX)],
    }),
    slots: new FormArray<SlotForm>([this.slotForm(1)]),
  });

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  async ionViewWillEnter(): Promise<void> {
    this.now.set(new Date());
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.consultations.set(await this.api.list());
    } catch (error) {
      await this.notify(errorMessage(error), 'danger');
    } finally {
      this.loading.set(false);
    }
  }

  private slotForm(dayOffset: number): SlotForm {
    return new FormGroup({
      date: new FormControl(this.dayValues[Math.min(dayOffset, this.dayValues.length - 1)]!, {
        nonNullable: true,
      }),
      period: new FormControl<SlotPeriod>('AFTERNOON', { nonNullable: true }),
    });
  }

  addSlot(): void {
    this.form.controls.slots.push(this.slotForm(this.form.controls.slots.length + 1));
  }

  removeSlot(index: number): void {
    this.form.controls.slots.removeAt(index);
  }

  async request(): Promise<void> {
    if (this.form.invalid || !this.form.controls.reason.value.trim()) {
      this.form.markAllAsTouched();
      this.form.controls.reason.setErrors({ required: true });
      return;
    }
    this.busy.set(true);
    try {
      const value = this.form.getRawValue();
      const created = await this.api.request({
        reason: value.reason.trim(),
        preferredSlots: value.slots,
      });
      this.consultations.update((list) => [created, ...list]);
      this.form.reset();
      this.form.controls.slots.clear();
      this.form.controls.slots.push(this.slotForm(1));
      await this.notify(this.i18n.t('tele.page.requested'), 'dark');
    } catch (error) {
      await this.notify(errorMessage(error), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  async cancel(id: string): Promise<void> {
    try {
      const updated = await this.api.cancel(id);
      this.consultations.update((list) => list.map((c) => (c.id === id ? updated : c)));
      await this.notify(this.i18n.t('tele.page.cancelled'), 'dark');
    } catch (error) {
      await this.notify(errorMessage(error), 'danger');
    }
  }

  private async notify(message: string, color: 'dark' | 'danger'): Promise<void> {
    const toast = await this.toasts.create({ message, duration: 3000, position: 'top', color });
    await toast.present();
  }
}
