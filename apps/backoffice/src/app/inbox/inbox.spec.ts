import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { BoInbox, BoMetrics, InboxConversation, Role } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { ageText, oldestFirst, pendingCount, slaLegend, slaText } from './inbox-format';
import { InboxPage } from './inbox.page';

const now = new Date('2026-11-28T12:00:00Z');
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
const plain = (text: string | null | undefined) => text?.replace(/\s+/g, ' ').trim() ?? '';

function conversation(id: string, hours: number, level: InboxConversation['level']) {
  return {
    conversationId: id,
    patient: { id: `p-${id}`, fullName: `Pacient ${id}` },
    waitingSince: ago(hours),
    hoursWaiting: Math.floor(hours),
    level,
  } satisfies InboxConversation;
}

const emptyInbox: BoInbox = {
  conversations: [],
  alerts: [],
  teleconsultations: [],
  decisions: [],
  slaHours: 48,
};

describe('inbox helpers', () => {
  let i18n: I18n;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  it('writes the SLA traffic light as text', () => {
    expect(slaText({ level: 'RED', hoursWaiting: 50 })).toBe('Vermell · 50 h sense resposta');
    expect(slaText({ level: 'AMBER', hoursWaiting: 30 })).toBe('Ambre · 30 h sense resposta');
    expect(slaText({ level: 'GREEN', hoursWaiting: 0 })).toBe('Verd · menys d’1 h sense resposta');
    expect(slaLegend(48)).toBe(
      'Semàfor del SLA: verd, menys de 24 h; ambre, de 24 a 48 h; vermell, 48 h o més.',
    );
    expect(slaLegend(25)).toContain('menys de 12,5 h');
  });

  it('describes the age in hours or days', () => {
    expect(ageText(ago(0.5), now)).toBe('fa menys d’1 h');
    expect(ageText(ago(-1), now)).toBe('fa menys d’1 h');
    expect(ageText(ago(5), now)).toBe('fa 5 h');
    expect(ageText(ago(23.9), now)).toBe('fa 23 h');
    expect(ageText(ago(24), now)).toBe('fa 1 dia');
    expect(ageText(ago(80), now)).toBe('fa 3 dies');
  });

  it('orders the conversations and counts the pending tasks', () => {
    const list = [conversation('b', 3, 'GREEN'), conversation('a', 50, 'RED')];
    expect(oldestFirst(list).map((c) => c.conversationId)).toEqual(['a', 'b']);
    expect(pendingCount({ ...emptyInbox, conversations: list })).toBe(2);
  });

  it('follows the active language', () => {
    i18n.use('es', false);
    expect(slaText({ level: 'RED', hoursWaiting: 50 })).toBe('Rojo · 50 h sin respuesta');
    expect(ageText(ago(80), now)).toBe('hace 3 días');
    i18n.use('en', false);
    expect(slaText({ level: 'AMBER', hoursWaiting: 26 })).toBe('Amber · unanswered for 26 h');
    expect(ageText(ago(24), now)).toBe('1 day ago');
  });
});

describe('InboxPage', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.removeItem('er.bo.locale');
  });

  async function render(role: Role) {
    await TestBed.configureTestingModule({
      imports: [InboxPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        {
          provide: AuthStore,
          useValue: {
            user: signal({ fullName: 'Marta Riera', role }),
            hasRole: (...roles: Role[]) => roles.includes(role),
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(InboxPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    /** Espera que s'acabin les promeses de la pàgina i torna a pintar la vista. */
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, http, settle, element: fixture.nativeElement as HTMLElement };
  }

  it('lists the oldest unanswered conversations first, with the SLA in words', async () => {
    const { http, settle, element } = await render('PHYSIO');
    http.expectNone('/api/bo/metrics');
    http.expectOne('/api/bo/inbox').flush({
      ...emptyInbox,
      // Desordenades a propòsit: la pàgina les ordena igualment.
      conversations: [
        conversation('nova', 3, 'GREEN'),
        conversation('antiga', 50, 'RED'),
        conversation('mitjana', 30, 'AMBER'),
      ],
      alerts: [
        {
          id: 'al1',
          type: 'LOW_RATING',
          createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
          patient: { id: 'p1', fullName: 'Anna Puig' },
        },
      ],
      decisions: [
        {
          planId: 'plan-1',
          patient: { id: 'p1', fullName: 'Anna Puig' },
          treatmentName: 'Lumbàlgia',
          submittedAt: new Date(Date.now() - 5 * 3_600_000).toISOString(),
        },
      ],
    } satisfies BoInbox);
    await settle();

    expect(element.querySelector('h1')!.textContent).toContain('Safata de treball');
    expect(element.textContent).toContain('Hola, Marta Riera.');
    expect(plain(element.querySelector('[data-testid="inbox-pending"]')!.textContent)).toBe(
      'Tens 5 tasques pendents.',
    );

    const rows = [...element.querySelectorAll('[data-testid="inbox-conversation"]')];
    expect(rows.map((row) => row.getAttribute('data-sla'))).toEqual(['RED', 'AMBER', 'GREEN']);
    expect(plain(rows[0]!.textContent)).toContain('Vermell · 50 h sense resposta');
    expect(plain(rows[0]!.textContent)).toContain('Pacient antiga');
    expect(plain(rows[1]!.textContent)).toContain('Ambre · 30 h sense resposta');
    expect(plain(rows[2]!.textContent)).toContain('Verd · 3 h sense resposta');
    expect(rows[0]!.querySelector('a')!.getAttribute('href')).toBe('/xat/antiga');
    expect(element.textContent).toContain('Converses sense resposta (3)');

    const alert = element.querySelector('[data-testid="inbox-alert"]')!;
    expect(plain(alert.textContent)).toBe('Anna Puig Valoració baixa · fa 2 dies');
    expect(alert.querySelector('a')!.getAttribute('href')).toBe('/alertes');

    const decision = element.querySelector('[data-testid="inbox-decision"]')!;
    expect(plain(decision.textContent)).toBe('Anna Puig Lumbàlgia · qüestionari respost fa 5 h');
    expect(decision.querySelector('a')!.getAttribute('href')).toBe('/plans/plan-1');

    // Seccions buides.
    expect(element.querySelector('[data-testid="inbox-tele"]')).toBeNull();
    expect(element.textContent).toContain('No hi ha cap tele-consulta per confirmar.');
    expect(element.textContent).toContain('Tele-consultes per confirmar (0)');
  });

  it('adds the metrics summary for the administration', async () => {
    const { http, settle, element } = await render('ADMIN');
    http.expectOne('/api/bo/inbox').flush(emptyInbox);
    http.expectOne('/api/bo/metrics').flush({
      from: '2026-10-30',
      to: '2026-11-28',
      scope: 'ALL',
      patients: { total: 30, active: 12 },
      sessions: { scheduled: 10, completed: 8, missed: 2, adherence: 0.8 },
      ratings: { count: 0, average: null },
      chat: {
        answered: 3,
        waiting: 0,
        meanFirstResponseMinutes: 65,
        withinSlaPercent: null,
        slaHours: 48,
      },
      teleconsultations: { REQUESTED: 0, SCHEDULED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0 },
      alerts: { LOW_RATING: 0, DOUBT: 0, SLA_BREACH: 0, MISSED_SESSIONS: 0 },
      escalations: 0,
      daily: [],
      usage: { activeUsers: 0, averageActiveDays: null, screens: [] },
    } satisfies BoMetrics);
    await settle();

    expect(element.textContent).toContain('No tens res pendent.');
    expect(element.textContent).toContain('Cap conversa espera resposta.');
    const summary = element.querySelector('[data-testid="inbox-metrics"]')!;
    expect(summary.querySelector('h2')!.textContent).toContain('Resum dels últims 30 dies');
    expect(summary.querySelector('a')!.getAttribute('href')).toBe('/metriques');
    const value = (id: string) =>
      plain(summary.querySelector(`[data-testid="${id}"]`)!.textContent);
    expect(value('metric-adherence')).toBe('80,0 %');
    expect(value('metric-sla')).toBe('— sense dades');
    expect(value('metric-response')).toBe('1 h 5 min');
    expect(value('metric-active')).toBe('12 / 30');
  });
});
