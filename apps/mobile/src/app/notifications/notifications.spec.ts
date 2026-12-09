import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_USER_PREFERENCES,
  type OfflineBundle,
  type PlanSessionView,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { LocalDb } from '../offline/local-db';
import { offlineInterceptor } from '../offline/offline.interceptor';
import { OfflineStore } from '../offline/offline-store';
import { LocalNotifier, type NotificationPermission, type ReminderSound } from './local-notifier';
import { enableMessage } from './notification-settings.component';
import { ReminderScheduler } from './reminder-scheduler';
import { MAX_REMINDERS, type PlannedReminder, plannedReminders, reminderId } from './reminders';

const NOW = new Date('2026-11-28T10:00:00.000Z');

const session = (
  id: string,
  scheduledAt: string,
  status: PlanSessionView['status'] = 'PENDING',
): PlanSessionView => ({
  id,
  planId: 'p1',
  scheduledAt,
  localDate: scheduledAt.slice(0, 10),
  localTime: '18:00',
  status,
  treatment: { id: 't1', name: 'Pròtesi de genoll (Fase 1)', phase: 1 },
  phaseOrder: 0,
  feedback: null,
});

const tele = (status: TeleconsultationView['status'], scheduledAt: string | null) =>
  ({
    id: `tc-${status}`,
    status,
    scheduledAt,
    localDate: scheduledAt?.slice(0, 10) ?? null,
    localTime: scheduledAt ? '17:00' : null,
  }) as TeleconsultationView;

describe('plannedReminders', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
  });

  it('reminds of pending sessions with the chosen advance and without health data', () => {
    const reminders = plannedReminders({
      sessions: [
        session('today', '2026-11-28T17:00:00.000Z'),
        session('done', '2026-11-28T18:00:00.000Z', 'DONE'),
        session('past', '2026-11-28T09:00:00.000Z'),
        session('far', '2026-12-20T17:00:00.000Z'),
      ],
      teleconsultations: [],
      advanceMinutes: 15,
      now: NOW,
    });
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({
      at: new Date('2026-11-28T16:45:00.000Z'),
      title: "Sessió d'exercicis a les 18:00",
      body: "Comença d'aquí a 15 minuts. Toca per obrir-la.",
      route: '/sessio/today',
    });
    expect(JSON.stringify(reminders)).not.toContain('genoll');
  });

  it('announces the day before and includes the scheduled teleconsultations', () => {
    const reminders = plannedReminders({
      sessions: [session('tomorrow', '2026-11-29T17:00:00.000Z')],
      teleconsultations: [
        tele('SCHEDULED', '2026-11-30T16:00:00.000Z'),
        tele('REQUESTED', null),
        tele('CANCELLED', '2026-11-30T16:00:00.000Z'),
      ],
      advanceMinutes: 1440,
      now: NOW,
    });
    expect(reminders.map((r) => r.title)).toEqual([
      "Demà tens una sessió d'exercicis",
      'Demà tens una tele-consulta',
    ]);
    expect(reminders[1]).toMatchObject({
      at: new Date('2026-11-29T16:00:00.000Z'),
      route: '/tabs/tele-fisio',
    });
  });

  it('never schedules more than the device allows', () => {
    const sessions = Array.from({ length: 80 }, (_, i) =>
      session(`s${i}`, new Date(NOW.getTime() + (i + 1) * 3_600_000).toISOString()),
    );
    const reminders = plannedReminders({
      sessions,
      teleconsultations: [],
      advanceMinutes: 5,
      now: NOW,
    });
    expect(reminders).toHaveLength(MAX_REMINDERS);
    expect(reminders[0]!.route).toBe('/sessio/s0');
  });

  it('gives each reminder a stable positive id', () => {
    expect(reminderId('session:a')).toBe(reminderId('session:a'));
    expect(reminderId('session:a')).not.toBe(reminderId('session:b'));
    for (const key of ['a', 'session:x', 'tele:y:2026']) {
      const id = reminderId(key);
      expect(id).toBeGreaterThan(0);
      expect(id).toBeLessThan(2 ** 31);
    }
  });

  it('writes the reminders in the app language', () => {
    TestBed.inject(I18n).use('es', false);
    const [reminder] = plannedReminders({
      sessions: [session('today', '2026-11-28T17:00:00.000Z')],
      teleconsultations: [],
      advanceMinutes: 60,
      now: NOW,
    });
    expect(reminder).toMatchObject({
      title: 'Sesión de ejercicios a las 18:00',
      body: 'Empieza dentro de 1 hora. Toca para abrirla.',
    });
    expect(enableMessage('enabled', 60)).toBe(
      'Notificaciones activadas: te avisaremos 1 hora antes de cada sesión.',
    );
  });

  it('explains the result of turning notifications on', () => {
    expect(enableMessage('enabled', 30)).toBe(
      "Notificacions activades: t'avisarem 30 minuts abans de cada sessió.",
    );
    expect(enableMessage('denied', 15)).toContain('blocades');
    expect(enableMessage('unsupported', 15)).toContain('no permet');
  });
});

class FakeNotifier extends LocalNotifier {
  state: NotificationPermission = 'prompt';
  scheduled: { reminders: readonly PlannedReminder[]; sound: ReminderSound }[] = [];
  cancelled = 0;
  async permission() {
    return this.state;
  }
  async requestPermission() {
    this.state = 'granted';
    return this.state;
  }
  async replace(reminders: readonly PlannedReminder[], sound: ReminderSound) {
    this.scheduled.push({ reminders, sound });
  }
  async cancelAll() {
    this.cancelled++;
  }
  onOpen() {
    // Res a fer als tests.
  }
}

describe('ReminderScheduler', () => {
  let http: HttpTestingController;
  let notifier: FakeNotifier;

  async function next(url: string): Promise<TestRequest> {
    for (let i = 0; i < 200; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  beforeEach(async () => {
    await new LocalDb().clearAll();
    notifier = new FakeNotifier();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([offlineInterceptor])),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: LocalNotifier, useValue: notifier },
        {
          provide: AuthStore,
          useValue: {
            user: signal({ id: 'u1', role: 'PATIENT' }),
            accessToken: () => 'token',
            refresh: async () => true,
            onLogout: () => undefined,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  it('asks for permission, saves the preference and schedules from the saved data', async () => {
    const scheduler = TestBed.inject(ReminderScheduler);
    TestBed.tick();
    (await next('/api/me/preferences')).flush(DEFAULT_USER_PREFERENCES);
    const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const bundle = {
      generatedAt: new Date().toISOString(),
      sessions: [session('s1', soon)],
      phases: [],
      plans: [],
      pendingQuestionnaires: [],
    } as unknown as OfflineBundle;
    await TestBed.inject(OfflineStore).save({ kind: 'bundle' }, '/me/offline', bundle);
    expect(scheduler.active()).toBe(false);

    const enabled = scheduler.enable();
    const put = await next('/api/me/preferences');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ notificationsEnabled: true });
    put.flush({ ...DEFAULT_USER_PREFERENCES, notificationsEnabled: true, soundName: 'campana' });
    expect(await enabled).toBe('enabled');
    expect(scheduler.active()).toBe(true);

    TestBed.tick();
    (await next('/api/teleconsultations')).flush([]);
    for (let i = 0; i < 100 && notifier.scheduled.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const last = notifier.scheduled.at(-1)!;
    expect(last.reminders.map((r) => r.route)).toEqual(['/sessio/s1']);
    expect(last.sound).toEqual({ enabled: true, name: 'campana' });
    expect(scheduler.scheduled()).toBe(1);
  });
});
