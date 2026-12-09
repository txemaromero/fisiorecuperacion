import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { longDate, type TeleconsultationView } from '@e-rehab/shared';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { patientTeleOrder } from './patient-tele.component';
import { outcomeOpen, TeleItemComponent } from './tele-item.component';
import { scheduleDefaults, TeleScheduleFormComponent } from './tele-schedule-form.component';
import { teleView } from './tele.page';

const MEET = 'https://meet.google.com/abc-defg-hij';
/** Els formularis parteixen d'avui (hora real): les franges dels tests han de ser futures. */
const FUTURE = '2099-11-27';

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

const requested = (overrides: Partial<TeleconsultationView> = {}) =>
  tele({
    status: 'REQUESTED',
    scheduledAt: null,
    localDate: null,
    localTime: null,
    provider: null,
    meetingUrl: null,
    ...overrides,
  });

describe('teleconsultation helpers (backoffice)', () => {
  it('proposes the first preferred slot, or keeps the current date when rescheduling', () => {
    expect(scheduleDefaults(requested(), '2026-11-25')).toEqual({
      date: '2026-11-27',
      time: '17:00',
      durationMinutes: 30,
      provider: 'MEET',
      meetingUrl: '',
    });
    const old = requested({ preferredSlots: [{ date: '2026-11-20', period: 'MORNING' }] });
    expect(scheduleDefaults(old, '2026-11-25')).toMatchObject({
      date: '2026-11-25',
      time: '09:00',
    });
    expect(scheduleDefaults(tele({ durationMinutes: 45 }), '2026-11-25')).toEqual({
      date: '2026-11-27',
      time: '17:00',
      durationMinutes: 45,
      provider: 'MEET',
      meetingUrl: MEET,
    });
    expect(scheduleDefaults(null, '2026-11-25')).toMatchObject({ date: '2026-11-25' });
  });

  it('groups the agenda and orders the patient list', () => {
    const list = [
      tele({ id: 'late', scheduledAt: '2026-11-30T16:00:00.000Z' }),
      requested({ id: 'ask' }),
      tele({ id: 'soon' }),
      tele({ id: 'done', status: 'COMPLETED', scheduledAt: '2026-11-10T16:00:00.000Z' }),
      tele({ id: 'off', status: 'CANCELLED', scheduledAt: '2026-11-20T16:00:00.000Z' }),
    ];
    expect(teleView(list, 'REQUESTED').map((c) => c.id)).toEqual(['ask']);
    expect(teleView(list, 'SCHEDULED').map((c) => c.id)).toEqual(['soon', 'late']);
    expect(teleView(list, 'HISTORY').map((c) => c.id)).toEqual(['off', 'done']);
    expect(patientTeleOrder(list).map((c) => c.id)).toEqual(['ask', 'soon', 'late', 'off', 'done']);
  });

  it('opens the outcome 10 minutes before the start', () => {
    expect(outcomeOpen(tele(), new Date('2026-11-27T15:49:00.000Z'))).toBe(false);
    expect(outcomeOpen(tele(), new Date('2026-11-27T15:50:00.000Z'))).toBe(true);
    expect(outcomeOpen(requested(), new Date('2026-11-28T00:00:00.000Z'))).toBe(false);
  });
});

describe('TeleScheduleFormComponent', () => {
  it('checks that the link belongs to the chosen platform', async () => {
    await TestBed.configureTestingModule({
      imports: [TeleScheduleFormComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeleScheduleFormComponent);
    fixture.componentRef.setInput(
      'consultation',
      requested({ preferredSlots: [{ date: FUTURE, period: 'AFTERNOON' }] }),
    );
    await fixture.whenStable();
    const component = fixture.componentInstance;
    const submitted: unknown[] = [];
    component.submitted.subscribe((value) => submitted.push(value));
    const url = component.form.controls.meetingUrl;

    component.submit();
    expect(url.hasError('required')).toBe(true);
    expect(submitted).toEqual([]);

    url.setValue('https://us02web.zoom.us/j/123456789');
    expect(url.hasError('provider')).toBe(true);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Cal un enllaç de Google Meet',
    );
    component.form.controls.provider.setValue('ZOOM');
    expect(url.valid).toBe(true);

    url.setValue(`  ${MEET} `);
    component.form.controls.provider.setValue('MEET');
    component.submit();
    expect(submitted).toEqual([
      { date: FUTURE, time: '17:00', durationMinutes: 30, provider: 'MEET', meetingUrl: MEET },
    ]);
  });

  it('shows the date and the time in the backoffice format and sends them as text (ADR-092)', async () => {
    await TestBed.configureTestingModule({
      imports: [TeleScheduleFormComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeleScheduleFormComponent);
    fixture.componentRef.setInput(
      'consultation',
      requested({ preferredSlots: [{ date: FUTURE, period: 'AFTERNOON' }] }),
    );
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = (name: string) =>
      element.querySelector<HTMLInputElement>(`input[formControlName="${name}"]`)!;
    // dd/mm/aaaa i 24 h, sigui quin sigui l'idioma del navegador.
    expect(input('date').value).toBe(FUTURE.split('-').reverse().join('/'));
    expect(input('time').value).toBe('17:00');
    // El botó del calendari, en l'idioma del backoffice (el MatDatepickerIntl de l'arrel).
    const toggle = () => element.querySelector('mat-datepicker-toggle button')!;
    expect(toggle().getAttribute('aria-label')).toBe('Obrir el calendari');
    TestBed.inject(I18n).use('es', false);
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-label')).toBe('Abrir el calendario');
    TestBed.inject(I18n).use('ca', false);

    const component = fixture.componentInstance;
    const submitted: unknown[] = [];
    component.submitted.subscribe((value) => submitted.push(value));
    component.form.controls.date.setValue(new Date(2027, 0, 5));
    component.form.controls.time.setValue(new Date(2027, 0, 5, 9, 30));
    component.form.controls.meetingUrl.setValue(MEET);
    component.submit();
    expect(submitted).toEqual([
      {
        date: '2027-01-05',
        time: '09:30',
        durationMinutes: 30,
        provider: 'MEET',
        meetingUrl: MEET,
      },
    ]);
  });
});

describe('TeleItemComponent', () => {
  async function render(consultation: TeleconsultationView, now: string) {
    await TestBed.configureTestingModule({
      imports: [TeleItemComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TeleItemComponent);
    fixture.componentRef.setInput('consultation', consultation);
    fixture.componentRef.setInput('now', new Date(now));
    await fixture.whenStable();
    const changed: TeleconsultationView[] = [];
    fixture.componentInstance.changed.subscribe((c) => changed.push(c));
    const element = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
    return { fixture, element, changed, button };
  }

  it('confirms a request with the schedule form', async () => {
    const { fixture, element, changed, button } = await render(
      requested({ preferredSlots: [{ date: FUTURE, period: 'AFTERNOON' }] }),
      '2026-11-25T10:00:00.000Z',
    );
    expect(element.textContent).toContain('Joan Mas');
    expect(element.textContent).toContain('Pendent de confirmar');
    expect(element.textContent).toContain(`${longDate(FUTURE, 'ca')} · Tarda (16–20 h)`);
    expect(button('Registrar el resultat')).toBeUndefined();

    button('Confirmar')!.click();
    await fixture.whenStable();
    const form = fixture.debugElement.query(By.directive(TeleScheduleFormComponent))
      .componentInstance as TeleScheduleFormComponent;
    form.form.controls.meetingUrl.setValue(MEET);
    form.submit();
    TestBed.tick();

    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne('/api/bo/teleconsultations/t1/schedule');
    expect(request.request.body).toEqual({
      date: FUTURE,
      time: '17:00',
      durationMinutes: 30,
      provider: 'MEET',
      meetingUrl: MEET,
    });
    request.flush(tele());
    await fixture.whenStable();
    expect(changed.map((c) => c.status)).toEqual(['SCHEDULED']);
    // El panell es tanca: la detecció de canvis va després de l'emissió.
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.directive(TeleScheduleFormComponent))).toBeNull();
  });

  it('records the outcome only once the call can start', async () => {
    const before = await render(tele(), '2026-11-27T15:00:00.000Z');
    expect(before.button('Registrar el resultat')!.disabled).toBe(true);
    expect(before.element.textContent).toContain('a partir de les 16:50');
    expect(before.element.querySelector<HTMLAnchorElement>('a[target="_blank"]')?.href).toBe(MEET);

    TestBed.resetTestingModule();
    const during = await render(tele(), '2026-11-27T16:05:00.000Z');
    during.button('Registrar el resultat')!.click();
    await during.fixture.whenStable();
    const item = during.fixture.componentInstance;
    item.outcomeForm.setValue({ status: 'COMPLETED', notes: ' Bona evolució ' });
    void item.outcome();
    TestBed.tick();
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne('/api/bo/teleconsultations/t1/outcome');
    expect(request.request.body).toEqual({ status: 'COMPLETED', notes: 'Bona evolució' });
    request.flush(tele({ status: 'COMPLETED', outcomeNotes: 'Bona evolució' }));
    await during.fixture.whenStable();
    expect(during.changed.map((c) => c.status)).toEqual(['COMPLETED']);
  });
});
