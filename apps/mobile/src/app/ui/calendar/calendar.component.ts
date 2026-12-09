import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
} from '@angular/core';
import { type CalendarSize, type SessionStatus, WEEKDAYS } from '@e-rehab/shared';
import { IonIcon } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { I18n } from '../../i18n/i18n.service';
import {
  addDays,
  addMonths,
  daysInMonth,
  isoWeekday,
  longDate,
  monthGrid,
  monthOf,
  monthTitle,
  sessionStatusLabelFor,
  WEEKDAYS_SHORT,
} from './calendar-dates';

/** Estats de les sessions de cada dia (AAAA-MM-DD). */
/** Estat d'una sessió o una tele-consulta programada (`TELE`). */
export type DayMarker = SessionStatus | 'TELE';
export type DayMarkers = Readonly<Record<string, readonly DayMarker[]>>;

/** Estats que es compten a l'etiqueta del dia, amb la clau del text (`.one` / `.other`). */
const STATUS_KEYS: Partial<Record<SessionStatus, string>> = {
  DONE: 'plan.calendar.grid.done',
  PENDING: 'plan.calendar.grid.pending',
  MISSED: 'plan.calendar.grid.missed',
};

let nextId = 0;

/**
 * Calendari mensual (RF-10, ADR-028): dilluns primer, mes en l'idioma de la app, fletxes de mes, avui
 * ressaltat i marcadors per estat (forma i color, no només color). Es fa servir amb el teclat: fletxes
 * (dia i setmana), Inici/Fi (setmana) i Re Pàg/Av Pàg (mes); només el dia actiu és tabulable.
 */
@Component({
  selector: 'er-calendar',
  imports: [IonIcon, TranslatePipe],
  template: `
    <div class="calendar" [class.large]="size() === 'LARGE'" [style.--er-session-color]="color()">
      <div class="header">
        <button
          type="button"
          class="nav"
          (click)="shift(-1)"
          [attr.aria-label]="'plan.calendar.grid.prevMonth' | translate"
        >
          <ion-icon name="chevron-back-outline" aria-hidden="true" />
        </button>
        <h2 class="month" [id]="titleId" aria-live="polite">{{ title() }}</h2>
        <button
          type="button"
          class="nav"
          (click)="shift(1)"
          [attr.aria-label]="'plan.calendar.grid.nextMonth' | translate"
        >
          <ion-icon name="chevron-forward-outline" aria-hidden="true" />
        </button>
      </div>

      <table [attr.aria-labelledby]="titleId">
        <thead>
          <tr>
            @for (day of weekdays(); track $index) {
              <th scope="col">
                <abbr [title]="day.long">{{ day.short }}</abbr>
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @for (week of weeks(); track $index) {
            <tr>
              @for (day of week; track $index) {
                <td>
                  @if (day) {
                    <button
                      type="button"
                      class="day"
                      [class.today]="day === today()"
                      [class.selected]="day === selected()"
                      [attr.data-date]="day"
                      [attr.tabindex]="day === active() ? 0 : -1"
                      [attr.aria-pressed]="day === selected()"
                      [attr.aria-current]="day === today() ? 'date' : null"
                      [attr.aria-label]="label(day)"
                      (click)="select(day)"
                      (keydown)="onKeydown($event)"
                    >
                      <span class="number">{{ +day.slice(8) }}</span>
                      <span class="markers" aria-hidden="true">
                        @for (status of markers()[day] ?? []; track $index) {
                          @if (status !== 'SKIPPED') {
                            <span class="marker" [class]="'marker ' + status.toLowerCase()"></span>
                          }
                        }
                      </span>
                    </button>
                  }
                </td>
              }
            </tr>
          }
        </tbody>
      </table>

      <ul class="legend" [attr.aria-label]="'plan.calendar.grid.legend' | translate">
        <li><span class="marker done" aria-hidden="true"></span> {{ legend().done }}</li>
        <li><span class="marker pending" aria-hidden="true"></span> {{ legend().pending }}</li>
        <li><span class="marker missed" aria-hidden="true"></span> {{ legend().missed }}</li>
        <li>
          <span class="marker tele" aria-hidden="true"></span>
          {{ 'plan.calendar.grid.legendTele' | translate }}
        </li>
      </ul>
    </div>
  `,
  styles: `
    .calendar {
      --cell: 2.75rem;
      --number: 1.05rem;
      color: #ffffff;
    }
    .calendar.large {
      --cell: 3.5rem;
      --number: 1.4rem;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .month {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 800;
    }
    .nav {
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 50%;
      background: var(--er-surface-translucent);
      color: #ffffff;
      font-size: 1.4rem;
      cursor: pointer;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 0.5rem;
    }
    th {
      padding: 0.25rem 0;
      font-size: 0.85rem;
      font-weight: 700;
    }
    abbr {
      text-decoration: none;
    }
    td {
      padding: 2px;
      text-align: center;
    }
    .day {
      display: grid;
      grid-template-rows: 1fr auto;
      place-items: center;
      width: 100%;
      min-height: var(--cell);
      padding: 0.15rem 0;
      border: 2px solid transparent;
      border-radius: 12px;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .number {
      font-size: var(--number);
      font-weight: 600;
    }
    .day.today {
      background: #ffffff;
      color: var(--er-blue-dark);
    }
    .day.today .number {
      font-weight: 800;
    }
    .day.selected {
      border-color: #ffffff;
      background: var(--er-surface-translucent-selected);
    }
    .day.today.selected {
      background: #ffffff;
      box-shadow: 0 0 0 2px var(--er-blue-dark) inset;
    }
    .day:focus-visible,
    .nav:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 1px;
    }
    .markers {
      display: flex;
      gap: 2px;
      min-height: 0.5rem;
    }
    .marker {
      display: inline-block;
      width: 0.5rem;
      height: 0.5rem;
      border-radius: 50%;
      box-sizing: border-box;
    }
    .marker.done {
      background: var(--er-session-color);
      border: 1px solid #ffffff;
    }
    .marker.pending {
      border: 2px solid var(--er-session-color);
      background: transparent;
    }
    .day.today .marker.pending {
      border-color: var(--er-blue-dark);
    }
    .marker.missed {
      border-radius: 1px;
      background: #0b1220;
      border: 1px solid #ffffff;
      transform: rotate(45deg) scale(0.85);
    }
    /* Tele-consulta: un rectangle (com una pantalla), també sense color. */
    .marker.tele {
      width: 0.7rem;
      height: 0.45rem;
      border-radius: 2px;
      background: #ffffff;
      border: 1px solid var(--er-blue-dark);
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 1rem;
      margin: 0.5rem 0 0;
      padding: 0;
      list-style: none;
      font-size: 0.9rem;
    }
    .legend li {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
  `,
})
export class CalendarComponent {
  /** Mes visible (AAAA-MM). */
  readonly month = model.required<string>();
  /** Dia triat (AAAA-MM-DD). */
  readonly selected = model<string | null>(null);
  readonly today = input.required<string>();
  readonly markers = input<DayMarkers>({});
  /** Color de les sessions (preferència de l'usuari). */
  readonly color = input('#E5533D');
  readonly size = input<CalendarSize>('NORMAL');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly i18n = inject(I18n);
  protected readonly titleId = `er-calendar-${nextId++}`;
  protected readonly weekdays = computed(() => {
    const locale = this.i18n.lang();
    return WEEKDAYS_SHORT[locale].map((short, i) => ({ short, long: WEEKDAYS[locale][i]! }));
  });
  protected readonly legend = computed(() => {
    const locale = this.i18n.lang();
    return {
      done: sessionStatusLabelFor('DONE', locale),
      pending: sessionStatusLabelFor('PENDING', locale),
      missed: sessionStatusLabelFor('MISSED', locale),
    };
  });
  /**
   * «Desembre de 2026»: només la primera lletra en majúscula (`text-transform: capitalize` les posava
   * totes, «Desembre De 2026»).
   */
  protected readonly title = computed(() => {
    const title = monthTitle(this.month(), this.i18n.lang());
    return title.charAt(0).toLocaleUpperCase() + title.slice(1);
  });
  protected readonly weeks = computed(() => monthGrid(this.month()));

  /** Dia que rep el focus amb el tabulador (tabindex itinerant). */
  private readonly focused = signal<string | null>(null);
  private readonly focusRequested = signal(false);
  protected readonly active = computed(() => {
    const month = this.month();
    const candidates = [this.focused(), this.selected(), this.today()];
    return candidates.find((d) => d && monthOf(d) === month) ?? `${month}-01`;
  });

  constructor() {
    addIcons({ chevronBackOutline, chevronForwardOutline });
    afterRenderEffect(() => {
      if (!this.focusRequested()) return;
      const date = this.active();
      this.host.nativeElement.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus();
      this.focusRequested.set(false);
    });
  }

  shift(delta: number): void {
    this.month.set(addMonths(this.month(), delta));
  }

  select(day: string): void {
    this.focused.set(day);
    this.selected.set(day);
  }

  protected label(day: string): string {
    const parts = [longDate(day, this.i18n.lang())];
    if (day === this.today()) parts.push(this.i18n.t('plan.calendar.grid.today'));
    const markers = this.markers()[day] ?? [];
    const statuses = markers.filter((s): s is SessionStatus => s !== 'SKIPPED' && s !== 'TELE');
    const tele = markers.filter((s) => s === 'TELE').length;
    if (statuses.length === 0) {
      if (!tele) parts.push(this.i18n.t('plan.calendar.grid.noSessions'));
    } else {
      const counts = (Object.keys(STATUS_KEYS) as SessionStatus[])
        .map((status) => {
          const n = statuses.filter((s) => s === status).length;
          return n ? this.i18n.plural(STATUS_KEYS[status]!, n) : null;
        })
        .filter(Boolean);
      parts.push(
        this.i18n.plural('plan.calendar.grid.sessions', statuses.length, {
          detail: counts.join(', '),
        }),
      );
    }
    if (tele) parts.push(this.i18n.plural('plan.calendar.grid.tele', tele));
    return parts.join(', ');
  }

  protected onKeydown(event: KeyboardEvent): void {
    const from = (event.target as HTMLElement).dataset['date'];
    if (!from) return;
    const target = this.keyTarget(event.key, from);
    if (!target) return;
    event.preventDefault();
    this.focused.set(target);
    if (monthOf(target) !== this.month()) this.month.set(monthOf(target));
    this.focusRequested.set(true);
  }

  private keyTarget(key: string, from: string): string | null {
    switch (key) {
      case 'ArrowLeft':
        return addDays(from, -1);
      case 'ArrowRight':
        return addDays(from, 1);
      case 'ArrowUp':
        return addDays(from, -7);
      case 'ArrowDown':
        return addDays(from, 7);
      case 'Home':
        return addDays(from, 1 - isoWeekday(from));
      case 'End':
        return addDays(from, 7 - isoWeekday(from));
      case 'PageUp':
      case 'PageDown': {
        const month = addMonths(monthOf(from), key === 'PageUp' ? -1 : 1);
        const day = Math.min(+from.slice(8), daysInMonth(month));
        return `${month}-${String(day).padStart(2, '0')}`;
      }
      default:
        return null;
    }
  }
}
