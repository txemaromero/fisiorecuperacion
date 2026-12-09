import { TestBed } from '@angular/core/testing';
import type { TeleconsultationView } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { calendarTeleconsultations, markersOf } from '../plan/calendar.page';
import { CalendarComponent } from '../ui/calendar/calendar.component';
import { joinHint, TeleCardComponent } from './tele-card.component';
import { splitTeleconsultations } from './tele.page';

const MEET = 'https://meet.google.com/abc-defg-hij';

const tele = (overrides: Partial<TeleconsultationView> = {}): TeleconsultationView => ({
  id: 't1',
  status: 'SCHEDULED',
  origin: 'PATIENT',
  reason: 'Em fa mal l’espatlla',
  preferredSlots: [{ date: '2026-11-27', period: 'AFTERNOON' }],
  scheduledAt: '2026-11-27T16:00:00.000Z',
  localDate: '2026-11-27',
  localTime: '17:00',
  durationMinutes: 30,
  provider: 'MEET',
  meetingUrl: MEET,
  patient: { id: 'p1', fullName: 'Joan Mas' },
  physio: { id: 'f3', fullName: 'Laia Ferrer' },
  cancelledBy: null,
  cancelReason: null,
  outcomeNotes: null,
  createdAt: '2026-11-25T10:00:00.000Z',
  completedAt: null,
  ...overrides,
});

describe('teleconsultation helpers', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('splits upcoming, requested and past teleconsultations', () => {
    const now = new Date('2026-11-27T16:20:00.000Z');
    const { upcoming, requested, past } = splitTeleconsultations(
      [
        tele({ id: 'now' }),
        tele({ id: 'ask', status: 'REQUESTED', scheduledAt: null, localDate: null }),
        tele({ id: 'old', scheduledAt: '2026-11-20T16:00:00.000Z', localDate: '2026-11-20' }),
        tele({ id: 'done', status: 'COMPLETED' }),
      ],
      now,
    );
    expect(upcoming.map((c) => c.id)).toEqual(['now']);
    expect(requested.map((c) => c.id)).toEqual(['ask']);
    expect(past.map((c) => c.id).sort()).toEqual(['done', 'old']);
  });

  it('explains when the join button will be available', () => {
    expect(joinHint(tele(), new Date('2026-11-27T15:00:00.000Z'))).toBe(
      'Podràs unir-te a partir de les 16:50.',
    );
    expect(joinHint(tele(), new Date('2026-11-27T15:55:00.000Z'))).toBeNull();
    expect(joinHint(tele(), new Date('2026-11-27T17:00:00.000Z'))).toContain('Ja ha passat');
    expect(joinHint(tele({ status: 'REQUESTED' }), new Date())).toBeNull();
  });

  it('explains it in the app language', () => {
    TestBed.inject(I18n).use('en', false);
    expect(joinHint(tele(), new Date('2026-11-27T15:00:00.000Z'))).toBe('You can join from 16:50.');
    expect(joinHint(tele({ meetingUrl: null }), new Date('2026-11-27T15:55:00.000Z'))).toBe(
      'There’s no link yet.',
    );
  });

  it('puts scheduled and completed teleconsultations on the calendar', () => {
    const list = [
      tele(),
      tele({ id: 'c', status: 'CANCELLED' }),
      tele({ id: 'r', status: 'REQUESTED', localDate: null }),
    ];
    expect(calendarTeleconsultations(list).map((c) => c.id)).toEqual(['t1']);
    expect(markersOf([], list)).toEqual({ '2026-11-27': ['TELE'] });
  });
});

describe('TeleCardComponent', () => {
  async function render(consultation: TeleconsultationView, now: string) {
    await TestBed.configureTestingModule({
      imports: [TeleCardComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeleCardComponent);
    fixture.componentRef.setInput('consultation', consultation);
    fixture.componentRef.setInput('now', new Date(now));
    await fixture.whenStable();
    const cancelled: string[] = [];
    fixture.componentInstance.cancelled.subscribe((id) => cancelled.push(id));
    return { fixture, element: fixture.nativeElement as HTMLElement, cancelled };
  }

  it('shows the join link only inside the window, opening outside the app', async () => {
    const before = await render(tele(), '2026-11-27T15:00:00.000Z');
    expect(before.element.textContent).toContain('divendres, 27 de novembre, 17:00');
    expect(before.element.textContent).toContain('Amb Laia Ferrer');
    expect(before.element.textContent).toContain('Google Meet');
    // Ionic rep href, target i rel com a propietats (a jsdom el component web no s'actualitza).
    const joinButton = (root: HTMLElement) =>
      Array.from(root.querySelectorAll('ion-button')).find(
        (b) => b.textContent?.trim() === 'Unir-se',
      ) as (HTMLElement & { href?: string; target?: string; rel?: string }) | undefined;
    expect(joinButton(before.element)).toBeUndefined();
    expect(before.element.textContent).toContain('a partir de les 16:50');

    TestBed.resetTestingModule();
    const during = await render(tele(), '2026-11-27T15:55:00.000Z');
    const join = joinButton(during.element)!;
    expect(join.href).toBe(MEET);
    expect(join.target).toBe('_blank');
    expect(join.rel).toBe('noopener noreferrer');
  });

  it('asks for confirmation before cancelling', async () => {
    const { fixture, element, cancelled } = await render(
      tele({ status: 'REQUESTED', scheduledAt: null, localDate: null, localTime: null }),
      '2026-11-25T10:00:00.000Z',
    );
    expect(element.textContent).toContain('Tele-consulta demanada');
    expect(element.textContent).toContain('divendres, 27 de novembre · Tarda (16–20 h)');
    element.querySelector<HTMLButtonElement>('button.link')!.click();
    await fixture.whenStable();
    expect(element.querySelector('[role="group"]')?.textContent).toContain('Segur');
    element.querySelector<HTMLElement>('.confirm ion-button')!.click();
    expect(cancelled).toEqual(['t1']);
  });
});

describe('CalendarComponent with teleconsultations', () => {
  it('describes the teleconsultation in the day label', async () => {
    await TestBed.configureTestingModule({
      imports: [CalendarComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(CalendarComponent);
    fixture.componentRef.setInput('month', '2026-11');
    fixture.componentRef.setInput('today', '2026-11-25');
    fixture.componentRef.setInput('markers', {
      '2026-11-27': ['PENDING', 'TELE'],
      '2026-11-28': ['TELE'],
    });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[data-date="2026-11-27"]')?.getAttribute('aria-label')).toBe(
      'divendres, 27 de novembre, 1 sessió: 1 pendent, 1 tele-consulta',
    );
    expect(element.querySelector('[data-date="2026-11-28"]')?.getAttribute('aria-label')).toBe(
      'dissabte, 28 de novembre, 1 tele-consulta',
    );
    expect(element.querySelectorAll('[data-date="2026-11-27"] .marker')).toHaveLength(2);
  });
});
