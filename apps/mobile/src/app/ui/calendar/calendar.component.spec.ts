import { TestBed } from '@angular/core/testing';
import { provideIonicAngular } from '@ionic/angular';
import { provideI18nTesting } from '../../i18n/testing';
import {
  addMonths,
  isoWeekday,
  longDate,
  monthGrid,
  monthRange,
  monthTitle,
  sessionStatusLabelFor,
  todayLocal,
} from './calendar-dates';
import { I18n } from '../../i18n/i18n.service';
import { CalendarComponent, type DayMarkers } from './calendar.component';

describe('calendar dates', () => {
  it('builds weeks starting on Monday', () => {
    // L'1 de novembre de 2026 és diumenge.
    const weeks = monthGrid('2026-11');
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(weeks[1]![0]).toBe('2026-11-02');
    expect(weeks.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
  });

  it('formats months and dates in Catalan', () => {
    expect(monthTitle('2026-11')).toBe('novembre de 2026');
    expect(longDate('2026-11-16')).toBe('dilluns, 16 de novembre');
    expect(longDate('2026-10-04')).toBe('diumenge, 4 d’octubre');
    expect(isoWeekday('2026-11-22')).toBe(7);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('formats months, dates and statuses in Spanish and English', () => {
    expect(monthTitle('2026-11', 'es')).toBe('noviembre de 2026');
    expect(monthTitle('2026-11', 'en')).toBe('November 2026');
    expect(longDate('2026-11-16', 'es')).toBe('lunes, 16 de noviembre');
    expect(longDate('2026-11-16', 'en')).toBe('Monday, 16 November');
    expect(sessionStatusLabelFor('DONE', 'ca')).toBe('Feta');
    expect(sessionStatusLabelFor('MISSED', 'es')).toBe('Perdida');
    expect(sessionStatusLabelFor('PENDING', 'en')).toBe('Pending');
  });

  it('uses the Madrid date for today', () => {
    // 23:30 UTC del 31 de març = 1:30 de l'1 d'abril a Madrid (horari d'estiu).
    expect(todayLocal(new Date('2026-03-31T23:30:00Z'))).toBe('2026-04-01');
  });
});

describe('CalendarComponent', () => {
  async function render(markers: DayMarkers = {}, selected: string | null = null) {
    await TestBed.configureTestingModule({
      imports: [CalendarComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(CalendarComponent);
    fixture.componentRef.setInput('month', '2026-11');
    fixture.componentRef.setInput('today', '2026-11-16');
    fixture.componentRef.setInput('markers', markers);
    fixture.componentRef.setInput('selected', selected);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const day = (date: string) =>
      element.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)!;
    return { fixture, element, day, calendar: fixture.componentInstance };
  }

  it('shows the Catalan weekday header, the month and today', async () => {
    const { element, day } = await render();
    expect(Array.from(element.querySelectorAll('th')).map((th) => th.textContent?.trim())).toEqual([
      'DL',
      'DT',
      'DC',
      'DJ',
      'DV',
      'DS',
      'DG',
    ]);
    expect(element.querySelector('h2')?.textContent).toBe('Novembre de 2026');
    expect(element.querySelectorAll('button.day')).toHaveLength(30);
    expect(day('2026-11-16').getAttribute('aria-current')).toBe('date');
    expect(day('2026-11-16').classList).toContain('today');
    // Només un dia és tabulable: avui, si no n'hi ha cap de triat.
    expect(element.querySelectorAll('button.day[tabindex="0"]')).toHaveLength(1);
    expect(day('2026-11-16').tabIndex).toBe(0);
  });

  it('describes the sessions of each day with words, not only colours', async () => {
    const { day } = await render({
      '2026-11-13': ['DONE'],
      '2026-11-16': ['DONE', 'PENDING'],
      '2026-11-11': ['MISSED', 'SKIPPED'],
    });
    expect(day('2026-11-13').getAttribute('aria-label')).toBe(
      'divendres, 13 de novembre, 1 sessió: 1 feta',
    );
    expect(day('2026-11-16').getAttribute('aria-label')).toBe(
      'dilluns, 16 de novembre, avui, 2 sessions: 1 feta, 1 pendent',
    );
    expect(day('2026-11-11').getAttribute('aria-label')).toContain('1 sessió: 1 perduda');
    expect(day('2026-11-11').querySelectorAll('.marker')).toHaveLength(1);
    expect(day('2026-11-12').getAttribute('aria-label')).toContain('sense sessions');
  });

  it('follows the language of the app', async () => {
    const { fixture, element, day } = await render({ '2026-11-16': ['DONE', 'DONE'] });
    TestBed.inject(I18n).use('en', false);
    await fixture.whenStable();
    expect(Array.from(element.querySelectorAll('th')).map((th) => th.textContent?.trim())).toEqual([
      'Mo',
      'Tu',
      'We',
      'Th',
      'Fr',
      'Sa',
      'Su',
    ]);
    expect(element.querySelector('h2')?.textContent).toBe('November 2026');
    expect(day('2026-11-16').getAttribute('aria-label')).toBe(
      'Monday, 16 November, today, 2 sessions: 2 done',
    );
    // Només la primera lletra en majúscula, no la de «de».
    TestBed.inject(I18n).use('es', false);
    await fixture.whenStable();
    expect(element.querySelector('h2')?.textContent).toBe('Noviembre de 2026');
    TestBed.inject(I18n).use('ca', false);
  });

  it('selects a day and changes month with the arrows', async () => {
    const { fixture, element, day, calendar } = await render();
    day('2026-11-20').click();
    await fixture.whenStable();
    expect(calendar.selected()).toBe('2026-11-20');
    expect(day('2026-11-20').getAttribute('aria-pressed')).toBe('true');

    element.querySelector<HTMLButtonElement>('[aria-label="Mes següent"]')!.click();
    await fixture.whenStable();
    expect(calendar.month()).toBe('2026-12');
    expect(element.querySelector('h2')?.textContent).toBe('Desembre de 2026');
  });

  it('moves the focus with the keyboard, also across months', async () => {
    const { fixture, element, day, calendar } = await render(undefined, '2026-11-30');
    const press = async (target: HTMLElement, key: string) => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      await fixture.whenStable();
    };
    await press(day('2026-11-30'), 'ArrowLeft');
    expect(document.activeElement).toBe(day('2026-11-29'));
    await press(day('2026-11-29'), 'Home');
    expect(document.activeElement).toBe(day('2026-11-23'));
    await press(day('2026-11-23'), 'ArrowUp');
    expect(document.activeElement).toBe(day('2026-11-16'));

    await press(day('2026-11-16'), 'PageDown');
    expect(calendar.month()).toBe('2026-12');
    expect(document.activeElement?.getAttribute('data-date')).toBe('2026-12-16');
    await press(element.querySelector('[data-date="2026-12-16"]')!, 'ArrowDown');
    await press(element.querySelector('[data-date="2026-12-23"]')!, 'ArrowDown');
    await press(element.querySelector('[data-date="2026-12-30"]')!, 'ArrowDown');
    expect(calendar.month()).toBe('2027-01');
    expect(document.activeElement?.getAttribute('data-date')).toBe('2027-01-06');
  });
});
