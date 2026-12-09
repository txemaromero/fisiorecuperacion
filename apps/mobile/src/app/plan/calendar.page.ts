import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  CALENDAR_COLORS,
  type CalendarFeedInfo,
  type CalendarSize,
  type PlanSessionView,
  TELECONSULTATION_STATUS_LABELS,
  type TeleconsultationView,
  type UserPreferences,
} from '@e-rehab/shared';
import {
  IonButton,
  IonContent,
  IonIcon,
  IonRouterLink,
  IonSpinner,
  ToastController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { notifications, notificationsOutline } from 'ionicons/icons';
import { errorMessage } from '../core/api-error';
import { saveFile } from '../core/native';
import { PreferencesStore } from '../core/preferences.store';
import { I18n } from '../i18n/i18n.service';
import {
  enableMessage,
  NotificationSettingsComponent,
} from '../notifications/notification-settings.component';
import { ReminderScheduler } from '../notifications/reminder-scheduler';
import { type LocalSession, sessionStatusLabel } from '../offline/offline-resolvers';
import { monthOf, monthRange, todayLocal } from '../ui/calendar/calendar-dates';
import { TeleApi } from '../tele/tele.api';
import {
  CalendarComponent,
  type DayMarker,
  type DayMarkers,
} from '../ui/calendar/calendar.component';
import { ErButtonDirective } from '../ui/er-button.directive';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { PlanApi } from './plan.api';

/** Clau del nom de cada color del calendari. */
const COLOR_NAMES: Record<(typeof CALENDAR_COLORS)[number], string> = {
  '#E5533D': 'plan.calendar.colors.coral',
  '#FFD54F': 'plan.calendar.colors.yellow',
  '#80CBC4': 'plan.calendar.colors.teal',
  '#CE93D8': 'plan.calendar.colors.lilac',
  '#FFFFFF': 'plan.calendar.colors.white',
};

/** Tele-consultes que surten al calendari: programades o fetes. */
export function calendarTeleconsultations(
  all: readonly TeleconsultationView[],
): TeleconsultationView[] {
  return all.filter(
    (c) => (c.status === 'SCHEDULED' || c.status === 'COMPLETED') && c.localDate !== null,
  );
}

/** Marcadors del calendari a partir de les sessions i les tele-consultes. */
export function markersOf(
  sessions: readonly PlanSessionView[],
  teleconsultations: readonly TeleconsultationView[] = [],
): DayMarkers {
  const markers: Record<string, DayMarker[]> = {};
  for (const session of sessions) (markers[session.localDate] ??= []).push(session.status);
  for (const tele of calendarTeleconsultations(teleconsultations)) {
    (markers[tele.localDate!] ??= []).push('TELE');
  }
  return markers;
}

/**
 * Calendari (RF-10): mes amb els estats de les sessions, la llista del dia triat amb "Començar", la
 * fase actual, l'exportació al calendari del mòbil (ICS i subscripció, ADR-033), els recordatoris
 * (campaneta «Activa les notificacions», ADR-048) i la personalització. Sense connexió, amb les dades
 * desades (ADR-045).
 */
@Component({
  selector: 'er-calendar-page',
  imports: [
    IonContent,
    IonButton,
    IonSpinner,
    IonIcon,
    RouterLink,
    IonRouterLink,
    ScreenHeaderComponent,
    CalendarComponent,
    ErButtonDirective,
    NotificationSettingsComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'plan.calendar.title' | translate" backHref="">
      <ion-button erHeaderAction [attr.aria-label]="bellLabel()" (click)="bell()">
        <ion-icon
          slot="icon-only"
          [name]="reminders.active() ? 'notifications' : 'notifications-outline'"
          aria-hidden="true"
        />
      </ion-button>
    </er-screen-header>
    <ion-content class="er-brand-bg ion-padding">
      <div class="er-stack">
        @for (plan of plans.value() ?? []; track plan.id) {
          @if (plan.currentPhase; as phase) {
            <p class="phase">
              {{ 'plan.calendar.currentPhase' | translate }}
              <strong>{{ phase.treatment.name }}</strong>
              {{
                'plan.calendar.phasePosition'
                  | translate: { order: phase.order + 1, total: plan.phases.length }
              }}
            </p>
          }
        }

        <er-calendar
          [(month)]="month"
          [(selected)]="selected"
          [today]="today"
          [markers]="markers()"
          [color]="prefs().calendarColor"
          [size]="prefs().calendarSize"
        />

        <section class="day" aria-labelledby="day-title" aria-live="polite">
          @if (selected(); as day) {
            <h2 class="er-section-title" id="day-title">{{ dayTitle(day) }}</h2>
            @if (sessions.isLoading()) {
              <ion-spinner
                name="crescent"
                [attr.aria-label]="'plan.calendar.loadingSessions' | translate"
              />
            } @else {
              <ul class="list">
                @for (session of daySessions(); track session.id) {
                  <li class="item" [attr.data-status]="session.status">
                    <div class="info">
                      <span class="time">{{ session.localTime }}</span>
                      <span class="name">{{ session.treatment.name }}</span>
                      <span class="meta">{{
                        'plan.calendar.sessionMeta'
                          | translate
                            : { phase: session.phaseOrder + 1, status: statusLabel(session) }
                      }}</span>
                    </div>
                    <ion-button
                      erButton
                      [selected]="startable(session)"
                      [routerLink]="['/sessio', session.id]"
                      >{{
                        (startable(session) ? 'plan.calendar.start' : 'plan.calendar.view')
                          | translate
                      }}</ion-button
                    >
                  </li>
                }
                @for (tele of dayTeleconsultations(); track tele.id) {
                  <li class="item tele" [attr.data-status]="tele.status">
                    <div class="info">
                      <span class="time">{{ tele.localTime }}</span>
                      <span class="name">{{
                        tele.physio
                          ? ('plan.calendar.teleWith' | translate: { name: tele.physio.fullName })
                          : ('plan.calendar.tele' | translate)
                      }}</span>
                      <span class="meta">{{ teleStatus(tele) }}</span>
                    </div>
                    <ion-button erButton routerLink="/tabs/tele-fisio">{{
                      'plan.calendar.view' | translate
                    }}</ion-button>
                  </li>
                }
                @if (!daySessions().length && !dayTeleconsultations().length) {
                  <li>{{ 'plan.calendar.noSessions' | translate }}</li>
                }
              </ul>
            }
          } @else {
            <h2 class="er-section-title" id="day-title">
              {{ 'plan.calendar.pickDay' | translate }}
            </h2>
          }
        </section>

        <section aria-labelledby="sync-title">
          <h2 class="er-section-title" id="sync-title">
            {{ 'plan.calendar.sync.title' | translate }}
          </h2>
          <p>{{ 'plan.calendar.sync.intro' | translate }}</p>
          <div class="er-stack">
            <ion-button erButton expand="block" (click)="downloadIcs()" [disabled]="busy()">{{
              'plan.calendar.sync.download' | translate
            }}</ion-button>
            @if (feedUrl(); as url) {
              <label class="feed">
                <span>{{ 'plan.calendar.sync.feedLabel' | translate }}</span>
                <input type="text" readonly [value]="url" (focus)="selectAll($event)" />
              </label>
              <ion-button erButton expand="block" (click)="copy(url)">{{
                'plan.calendar.sync.copy' | translate
              }}</ion-button>
            } @else if (feed.value()?.active) {
              <p>{{ 'plan.calendar.sync.activeSince' | translate: { date: feedSince() } }}</p>
            }
            <ion-button erButton expand="block" (click)="subscribe()" [disabled]="busy()">{{
              (feed.value()?.active ? 'plan.calendar.sync.renew' : 'plan.calendar.sync.subscribe')
                | translate
            }}</ion-button>
            @if (feed.value()?.active) {
              <ion-button erButton expand="block" (click)="revoke()" [disabled]="busy()">{{
                'plan.calendar.sync.revoke' | translate
              }}</ion-button>
            }
          </div>
        </section>

        <er-notification-settings />

        <section aria-labelledby="custom-title">
          <h2 class="er-section-title" id="custom-title">
            {{ 'plan.calendar.custom.title' | translate }}
          </h2>
          <fieldset>
            <legend>{{ 'plan.calendar.custom.color' | translate }}</legend>
            <div class="swatches">
              @for (color of colors; track color.value) {
                <label class="swatch">
                  <input
                    type="radio"
                    name="calendarColor"
                    [value]="color.value"
                    [checked]="prefs().calendarColor === color.value"
                    (change)="save({ calendarColor: color.value })"
                  />
                  <span class="dot" [style.background]="color.value" aria-hidden="true"></span>
                  {{ color.nameKey | translate }}
                </label>
              }
            </div>
          </fieldset>
          <fieldset>
            <legend>{{ 'plan.calendar.custom.size' | translate }}</legend>
            <div class="sizes">
              @for (size of sizes; track size.value) {
                <ion-button
                  erButton
                  [pressed]="true"
                  [selected]="prefs().calendarSize === size.value"
                  (click)="save({ calendarSize: size.value })"
                  >{{ size.labelKey | translate }}</ion-button
                >
              }
            </div>
          </fieldset>
        </section>
      </div>
    </ion-content>
  `,
  styles: `
    .phase {
      margin: 0;
      text-align: center;
    }
    .list {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem;
      border-radius: 14px;
      background: rgb(11 18 32 / 30%);
    }
    .info {
      display: grid;
    }
    .time {
      font-size: 1.2rem;
      font-weight: 800;
    }
    .name {
      font-weight: 600;
    }
    .meta {
      font-size: 0.9rem;
    }
    .item ion-button {
      flex-shrink: 0;
      font-size: 1rem;
    }
    fieldset {
      margin: 0 0 1rem;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 0.5rem;
      font-weight: 700;
    }
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
    }
    .swatch {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      min-height: 44px;
    }
    .swatch input {
      width: 1.2rem;
      height: 1.2rem;
      accent-color: #ffffff;
    }
    .swatch input:focus-visible,
    .feed input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    .dot {
      width: 1.25rem;
      height: 1.25rem;
      border-radius: 50%;
      border: 2px solid #ffffff;
    }
    /* Dues columnes; amb el text gran (rem), una (WCAG 1.4.10). */
    .sizes {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
      gap: 0.5rem;
    }
    .feed {
      display: grid;
      gap: 0.35rem;
      font-weight: 600;
    }
    .feed input {
      width: 100%;
      box-sizing: border-box;
      padding: 0.6rem;
      border: 0;
      border-radius: 10px;
      background: rgb(255 255 255 / 94%);
      color: var(--er-near-black);
      font: inherit;
      font-size: 0.85rem;
    }
    ion-spinner {
      justify-self: center;
      color: #ffffff;
    }
  `,
})
export class CalendarPage {
  private readonly api = inject(PlanApi);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);

  protected readonly today = todayLocal();
  readonly month = signal(monthOf(this.today));
  readonly selected = signal<string | null>(this.today);

  protected readonly plans = this.api.activePlans();
  protected readonly sessions = this.api.sessions(computed(() => monthRange(this.month())));
  protected readonly feed = this.api.feedInfo();
  private readonly preferences = inject(PreferencesStore);
  protected readonly prefs = this.preferences.prefs;
  protected readonly reminders = inject(ReminderScheduler);
  private readonly notificationSettings = viewChild.required(NotificationSettingsComponent);
  protected readonly bellLabel = computed(() =>
    this.i18n.t(this.reminders.active() ? 'plan.calendar.bell.on' : 'plan.calendar.bell.off'),
  );
  protected readonly feedUrl = signal<string | null>(null);
  protected readonly busy = signal(false);
  private entered = false;

  private readonly tele = inject(TeleApi);
  protected readonly teleconsultations = signal<TeleconsultationView[]>([]);
  protected readonly markers = computed(() =>
    markersOf(this.sessions.value() ?? [], this.teleconsultations()),
  );
  protected readonly dayTeleconsultations = computed(() =>
    calendarTeleconsultations(this.teleconsultations()).filter(
      (c) => c.localDate === this.selected(),
    ),
  );
  protected readonly daySessions = computed(() =>
    (this.sessions.value() ?? []).filter((s) => s.localDate === this.selected()),
  );

  protected readonly colors = CALENDAR_COLORS.map((value) => ({
    value,
    nameKey: COLOR_NAMES[value],
  }));
  protected readonly sizes: { value: CalendarSize; labelKey: string }[] = [
    { value: 'NORMAL', labelKey: 'plan.calendar.custom.normal' },
    { value: 'LARGE', labelKey: 'plan.calendar.custom.large' },
  ];

  constructor() {
    addIcons({ notifications, notificationsOutline });
    void this.loadTeleconsultations();
    let first = true;
    effect(() => {
      this.api.changes();
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        this.sessions.reload();
        this.plans.reload();
      });
    });
    // En canviar de mes, el dia triat passa a ser el primer (o avui, si és el mes actual).
    effect(() => {
      const month = this.month();
      const selected = this.selected();
      if (selected && monthOf(selected) !== month) {
        this.selected.set(monthOf(this.today) === month ? this.today : null);
      }
    });
  }

  /** Ionic conserva la pàgina: en tornar-hi (p. ex., després d'una sessió), es refan les dades. */
  ionViewWillEnter(): void {
    if (this.entered) {
      this.sessions.reload();
      this.plans.reload();
    }
    this.entered = true;
    void this.loadTeleconsultations();
  }

  private async loadTeleconsultations(): Promise<void> {
    try {
      this.teleconsultations.set(await this.tele.list());
    } catch {
      // Sense tele-consultes al calendari si no es poden carregar.
    }
  }

  protected teleStatus(tele: TeleconsultationView): string {
    return TELECONSULTATION_STATUS_LABELS[this.i18n.lang()][tele.status];
  }

  protected dayTitle(day: string): string {
    return this.i18n.longDate(day);
  }

  protected statusLabel(session: LocalSession): string {
    return sessionStatusLabel(session);
  }

  protected startable(session: PlanSessionView): boolean {
    return session.status === 'PENDING' && session.localDate <= this.today;
  }

  protected feedSince(): string {
    const created = this.feed.value()?.createdAt;
    return created ? this.i18n.longDate(todayLocal(new Date(created))) : '';
  }

  protected selectAll(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }

  async downloadIcs(): Promise<void> {
    await this.run(async () => {
      // A la web es descarrega; a l'app nativa s'obre el full de compartir (p. ex., amb el Calendari).
      await saveFile(await this.api.exportIcs(), 'fisiorecuperacion.ics');
    });
  }

  async subscribe(): Promise<void> {
    await this.run(async () => {
      const info = await this.api.createFeed();
      this.applyFeed(info);
      await this.notify(this.i18n.t('plan.calendar.sync.created'));
    });
  }

  async revoke(): Promise<void> {
    await this.run(async () => {
      this.applyFeed(await this.api.revokeFeed());
      await this.notify(this.i18n.t('plan.calendar.sync.revoked'));
    });
  }

  async copy(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      await this.notify(this.i18n.t('plan.calendar.sync.copied'));
    } catch {
      await this.notify(this.i18n.t('plan.calendar.sync.copyFailed'));
    }
  }

  /** Campaneta: activa les notificacions o, si ja ho estan, porta a les seves preferències. */
  protected async bell(): Promise<void> {
    if (this.reminders.active()) {
      this.notificationSettings().focusTitle();
      return;
    }
    const result = await this.reminders.enable().catch(() => 'unsupported' as const);
    await this.notify(enableMessage(result, this.prefs().advanceMinutes));
  }

  async save(change: Partial<UserPreferences>): Promise<void> {
    try {
      await this.preferences.save(change);
    } catch (error) {
      await this.notify(errorMessage(error));
    }
  }

  private applyFeed(info: CalendarFeedInfo): void {
    this.feedUrl.set(info.url ?? null);
    this.feed.set({ active: info.active, createdAt: info.createdAt });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      await this.notify(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: 3000,
      position: 'top',
      color: 'dark',
    });
    await toast.present();
  }
}
