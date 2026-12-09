import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { BoMetrics } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { todayLocal } from '../plans/plan-labels';
import { DailyChartComponent } from './daily-chart.component';
import {
  addDays,
  dailyTotals,
  defaultPeriod,
  formatMinutes,
  formatPercent,
  formatRatio,
  lastDays,
  metricTiles,
  hasUsage,
  niceTicks,
  periodDays,
  periodError,
  presetOf,
  screenName,
  usageRows,
  usageTiles,
} from './metrics-format';
import { MetricsPage } from './metrics.page';

/** Els espais de `Intl` (no separables) com a espais normals. */
const plain = (text: string | null | undefined) => text?.replace(/\s+/g, ' ').trim() ?? null;

function metrics(overrides: Partial<BoMetrics> = {}): BoMetrics {
  return {
    from: '2026-10-30',
    to: '2026-11-28',
    scope: 'OWN',
    patients: { total: 30, active: 12 },
    sessions: { scheduled: 150, completed: 120, missed: 14, adherence: 0.8955 },
    ratings: { count: 42, average: 7.8 },
    chat: {
      answered: 35,
      waiting: 2,
      meanFirstResponseMinutes: 205,
      withinSlaPercent: 91.4,
      slaHours: 48,
    },
    teleconsultations: { REQUESTED: 1, SCHEDULED: 2, COMPLETED: 5, CANCELLED: 1, NO_SHOW: 0 },
    alerts: { LOW_RATING: 3, DOUBT: 2, SLA_BREACH: 1, MISSED_SESSIONS: 0 },
    escalations: 1,
    daily: [
      { date: '2026-11-26', completed: 3, missed: 0 },
      { date: '2026-11-27', completed: 2, missed: 2 },
      { date: '2026-11-28', completed: 0, missed: 1 },
    ],
    usage: {
      activeUsers: 9,
      averageActiveDays: 3.4,
      screens: [
        { screen: '/tabs/inici', views: 250, users: 9 },
        { screen: '/sessio/:id', views: 310, users: 7 },
        { screen: '/configuracio/ajuda', views: 4, users: 2 },
        { screen: '/nova/pantalla', views: 1, users: 1 },
      ],
    },
    ...overrides,
  };
}

describe('metrics helpers', () => {
  let i18n: I18n;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  it('computes periods of local dates', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-10-24', 7)).toBe('2026-10-31');
    expect(defaultPeriod('2026-11-28')).toEqual({ from: '2026-10-30', to: '2026-11-28' });
    expect(lastDays(7, '2026-11-28')).toEqual({ from: '2026-11-22', to: '2026-11-28' });
    expect(periodDays({ from: '2026-11-28', to: '2026-11-28' })).toBe(1);
    expect(periodDays(lastDays(90, '2026-11-28'))).toBe(90);
  });

  it('validates the period like the API', () => {
    expect(periodError({ from: '2026-11-01', to: '2026-11-28' })).toBeNull();
    expect(periodError({ from: '', to: '2026-11-28' })).toBe('required');
    expect(periodError({ from: '2026-11-29', to: '2026-11-28' })).toBe('order');
    expect(periodError(lastDays(366, '2026-11-28'))).toBeNull();
    expect(periodError(lastDays(367, '2026-11-28'))).toBe('tooLong');
  });

  it('recognises the quick ranges', () => {
    expect(presetOf(lastDays(30, '2026-11-28'), '2026-11-28')).toBe(30);
    expect(presetOf(lastDays(7, '2026-11-28'), '2026-11-28')).toBe(7);
    expect(presetOf(lastDays(14, '2026-11-28'), '2026-11-28')).toBeNull();
    expect(presetOf(lastDays(30, '2026-11-27'), '2026-11-28')).toBeNull();
  });

  it('formats percentages and durations', () => {
    expect(plain(formatRatio(0.8955, 'ca'))).toBe('89,6 %');
    expect(plain(formatRatio(1, 'en'))).toBe('100.0%');
    expect(formatRatio(null)).toBeNull();
    expect(plain(formatPercent(91.4, 'es'))).toBe('91,4 %');
    expect(formatPercent(null)).toBeNull();
    expect(formatMinutes(65)).toBe('1 h 5 min');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(0)).toBe('0 min');
    expect(formatMinutes(3005)).toBe('50 h 5 min');
    expect(formatMinutes(null)).toBeNull();
  });

  it('rounds the axis ticks', () => {
    expect(niceTicks(0)).toEqual([0]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(8)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(13)).toEqual([0, 5, 10, 15]);
  });

  it('totals the daily sessions', () => {
    expect(dailyTotals(metrics().daily)).toEqual({
      completed: 5,
      missed: 3,
      peakMissed: { date: '2026-11-27', count: 2 },
    });
    expect(dailyTotals([{ date: '2026-11-28', completed: 1, missed: 0 }]).peakMissed).toBeNull();
  });

  it('builds the indicator tiles, with null values when there is no data', () => {
    const tiles = metricTiles(metrics(), 'ca');
    const byKey = Object.fromEntries(tiles.map((t) => [t.key, t]));
    expect(byKey['active']).toMatchObject({ value: '12 / 30', testId: 'metric-active' });
    expect(plain(byKey['adherence']!.value)).toBe('89,6 %');
    expect(byKey['sessions']).toMatchObject({
      value: '120',
      detail: '14 perdudes · 150 programades',
    });
    expect(byKey['rating']).toMatchObject({ value: '7,8/10', detail: '42 valoracions' });
    expect(byKey['response']).toMatchObject({
      value: '3 h 25 min',
      detail: '35 respostes · 2 esperes obertes',
      testId: 'metric-response',
    });
    expect(plain(byKey['sla']!.value)).toBe('91,4 %');
    expect(byKey['sla']!.detail).toBe('Temps màxim de resposta: 48 h');
    expect(byKey['escalations']!.value).toBe('1');

    const empty = metricTiles(
      metrics({
        sessions: { scheduled: 0, completed: 0, missed: 0, adherence: null },
        ratings: { count: 1, average: null },
        chat: {
          answered: 0,
          waiting: 1,
          meanFirstResponseMinutes: null,
          withinSlaPercent: null,
          slaHours: 48,
        },
      }),
      'ca',
    );
    const values = Object.fromEntries(empty.map((t) => [t.key, t.value]));
    expect(values['adherence']).toBeNull();
    expect(values['rating']).toBeNull();
    expect(values['response']).toBeNull();
    expect(values['sla']).toBeNull();
    expect(empty.find((t) => t.key === 'rating')!.detail).toBe('1 valoració');
  });

  it('describes the app usage with readable screen names', () => {
    const usage = metrics().usage;
    expect(hasUsage(usage)).toBe(true);
    expect(hasUsage({ activeUsers: 0, averageActiveDays: null, screens: [] })).toBe(false);
    expect(usageTiles(usage, 'ca').map((t) => [t.label, t.value, t.testId])).toEqual([
      ['Persones que fan servir l’app', '9', 'metric-app-users'],
      ['Dies d’ús per persona', '3,4', 'metric-app-days'],
    ]);
    expect(usageTiles({ ...usage, averageActiveDays: null }, 'ca')[1]!.value).toBeNull();
    expect(usageRows(usage, 'ca')).toEqual([
      { screen: '/tabs/inici', name: 'Inici', views: '250', users: '9' },
      { screen: '/sessio/:id', name: 'Sessió del pla', views: '310', users: '7' },
      { screen: '/configuracio/ajuda', name: 'Configuració: ajuda', views: '4', users: '2' },
      { screen: '/nova/pantalla', name: null, views: '1', users: '1' },
    ]);
    expect(screenName('/tabs/exercicis/zona/:slug')).toBe('Exercicis: tractaments d’una zona');
    expect(screenName('/tabs/exercicis/')).toBe('Exercicis: zones del cos');
    expect(screenName('/constructor')).toBeNull();
    i18n.use('en', false);
    expect(screenName('/sessio/:id/valoracio')).toBe('Session rating');
  });

  it('follows the active language', () => {
    i18n.use('en', false);
    const tiles = metricTiles(metrics(), 'en');
    expect(tiles.find((t) => t.key === 'rating')!.value).toBe('7.8/10');
    expect(tiles.find((t) => t.key === 'sessions')!.detail).toBe('14 missed · 150 scheduled');
    i18n.use('es', false);
    expect(metricTiles(metrics(), 'es')[0]!.label).toBe('Pacientes activos');
  });
});

describe('DailyChartComponent', () => {
  afterEach(() => localStorage.removeItem('er.bo.locale'));

  async function render(daily: BoMetrics['daily']) {
    await TestBed.configureTestingModule({
      imports: [DailyChartComponent],
      providers: [provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(DailyChartComponent);
    fixture.componentRef.setInput('daily', daily);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('summarises the chart and offers a table', async () => {
    const element = await render(metrics().daily);
    const svg = element.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      'Sessions fetes i perdudes per dia, del 26/11/2026 al 28/11/2026: 5 fetes i 3 perdudes. ' +
        'El dia amb més sessions perdudes és el 27/11/2026 (2).',
    );
    // Dia 1: només fetes; dia 2: fetes i perdudes; dia 3: només perdudes.
    expect(element.querySelectorAll('path.completed')).toHaveLength(2);
    expect(element.querySelectorAll('path.missed')).toHaveLength(2);
    const rows = [...element.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((cell) => plain(cell.textContent)),
    );
    expect(rows).toEqual([
      ['26/11/2026', '3', '0'],
      ['27/11/2026', '2', '2'],
      ['28/11/2026', '0', '1'],
    ]);
    expect(element.querySelector('table')!.getAttribute('aria-label')).toBe(
      'Sessions fetes i perdudes per dia',
    );
  });

  it('says so when there are no sessions', async () => {
    const element = await render([{ date: '2026-11-28', completed: 0, missed: 0 }]);
    expect(element.querySelector('svg')).toBeNull();
    expect(element.textContent).toContain('No hi ha sessions fetes ni perdudes en aquest període.');
  });
});

describe('MetricsPage', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    localStorage.removeItem('er.bo.locale');
  });

  async function render() {
    await TestBed.configureTestingModule({
      imports: [MetricsPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        {
          provide: AuthStore,
          useValue: {
            user: signal({ fullName: 'Marta Riera', role: 'PHYSIO' }),
            hasRole: (...roles: string[]) => roles.includes('PHYSIO'),
          },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(MetricsPage);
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

  it('loads the default period, then the quick ranges and the chosen dates', async () => {
    const { fixture, http, settle, element } = await render();
    // Sense període: l'API retorna els últims 30 dies.
    http.expectOne('/api/bo/metrics').flush(metrics());
    await settle();

    const page = fixture.componentInstance;
    expect(page.form.getRawValue()).toEqual({ from: '2026-10-30', to: '2026-11-28' });
    expect(element.textContent).toContain('Dades dels teus pacients assignats.');
    expect(element.textContent).toContain('Del 30/10/2026 al 28/11/2026 (30 dies).');
    expect(plain(element.querySelector('[data-testid="metric-adherence"]')!.textContent)).toBe(
      '89,6 %',
    );
    expect(plain(element.querySelector('[data-testid="metric-response"]')!.textContent)).toBe(
      '3 h 25 min',
    );
    const cells = (id: string) =>
      [...element.querySelectorAll(`[data-testid="${id}"] tr`)].map((tr) =>
        [...tr.children].map((cell) => plain(cell.textContent)),
      );
    expect(cells('metrics-tele')).toEqual([
      ['Estat', 'Nombre'],
      ['Pendent de confirmar', '1'],
      ['Programada', '2'],
      ['Feta', '5'],
      ['Cancel·lada', '1'],
      ['No presentat', '0'],
      ['Total', '9'],
    ]);
    expect(cells('metrics-alerts')).toContainEqual(['Valoració baixa', '3']);
    expect(cells('metrics-alerts')).toContainEqual(['Total', '6']);

    const today = todayLocal();
    void page.applyPreset(7);
    const week = lastDays(7, today);
    http
      .expectOne(`/api/bo/metrics?from=${week.from}&to=${week.to}`)
      .flush(
        metrics({ ...week, scope: 'OWN', sessions: { ...metrics().sessions, adherence: null } }),
      );
    await settle();
    expect(page.preset()).toBe(7);
    expect(plain(element.querySelector('[data-testid="metric-adherence"]')!.textContent)).toBe(
      '— sense dades',
    );

    page.form.setValue({ from: '2026-11-20', to: '2026-11-10' });
    await page.apply();
    await settle();
    http.expectNone((req) => req.url === '/api/bo/metrics');
    expect(element.querySelector('[role="alert"]')!.textContent).toContain(
      'La data d’inici no pot ser posterior a la de fi.',
    );

    page.form.setValue({ from: '2026-11-01', to: '2026-11-10' });
    void page.apply();
    http
      .expectOne('/api/bo/metrics?from=2026-11-01&to=2026-11-10')
      .flush(metrics({ from: '2026-11-01', to: '2026-11-10' }));
    await settle();
    expect(page.preset()).toBeNull();
    expect(element.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the app usage of the people who accepted the analytics', async () => {
    const { http, settle, element } = await render();
    http.expectOne('/api/bo/metrics').flush(metrics());
    await settle();

    const section = element.querySelector('[data-testid="metrics-usage"]')!;
    expect(section.querySelector('h2')!.textContent).toContain('Ús de l’app');
    expect(section.textContent).toContain(
      'Només es compten les persones que han acceptat el consentiment d’analítica d’ús.',
    );
    expect(plain(section.querySelector('[data-testid="metric-app-users"]')!.textContent)).toBe('9');
    expect(plain(section.querySelector('[data-testid="metric-app-days"]')!.textContent)).toBe(
      '3,4',
    );
    const table = section.querySelector('[data-testid="metrics-usage-screens"]')!;
    expect(plain(table.querySelector('caption')!.textContent)).toBe('Pantalles més vistes');
    expect([...table.querySelectorAll('thead th')].map((th) => th.getAttribute('scope'))).toEqual([
      'col',
      'col',
      'col',
    ]);
    const rows = [...table.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((cell) => plain(cell.textContent)),
    );
    expect(rows).toEqual([
      ['Inici', '250', '9'],
      ['Sessió del pla', '310', '7'],
      ['Configuració: ajuda', '4', '2'],
      ['/nova/pantalla', '1', '1'],
    ]);
    expect(table.querySelector('tbody th')!.getAttribute('scope')).toBe('row');
    expect(table.querySelector('tbody tr:last-child code')!.textContent).toBe('/nova/pantalla');
    expect(section.querySelector('[data-testid="metrics-usage-empty"]')).toBeNull();
  });

  it('says so when there is no app usage in the period', async () => {
    const { http, settle, element } = await render();
    http
      .expectOne('/api/bo/metrics')
      .flush(metrics({ usage: { activeUsers: 0, averageActiveDays: null, screens: [] } }));
    await settle();

    const section = element.querySelector('[data-testid="metrics-usage"]')!;
    expect(section.querySelector('[data-testid="metrics-usage-empty"]')!.textContent).toContain(
      'Encara no hi ha dades d’ús de l’app en aquest període.',
    );
    expect(section.querySelector('table')).toBeNull();
    expect(section.querySelector('er-metric-tile')).toBeNull();
    // La nota del consentiment hi és igualment.
    expect(section.textContent).toContain('analítica d’ús');
  });
});
