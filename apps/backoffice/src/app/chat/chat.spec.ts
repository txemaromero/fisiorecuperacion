import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  AlertView,
  ChatMessageView,
  ChatSettings,
  ConversationView,
  Locale,
  QuickReplyView,
  Role,
} from '@e-rehab/shared';
import { alertSummary } from '../alerts/alerts.page';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { BoChatStore, upsertMessage } from './bo-chat.store';
import { ChatListPage, slaStatus } from './chat-list.page';
import { ConversationPage, staffState, stamp } from './conversation.page';

describe('backoffice chat helpers', () => {
  const now = new Date('2026-11-27T12:00:00Z');
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  let i18n: I18n;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    i18n = TestBed.inject(I18n);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  it('colours the SLA traffic light of each conversation', () => {
    expect(slaStatus({ waitingSince: null }, 48, now)).toEqual({ level: null, text: 'Respost' });
    expect(slaStatus({ waitingSince: ago(3) }, 48, now)).toEqual({
      level: 'GREEN',
      text: 'En termini · espera fa 3 h',
    });
    expect(slaStatus({ waitingSince: ago(26) }, 48, now).level).toBe('AMBER');
    expect(slaStatus({ waitingSince: ago(50) }, 48, now)).toEqual({
      level: 'RED',
      text: 'Fora de termini · espera fa 50 h',
    });
    expect(slaStatus({ waitingSince: ago(0.2) }, 48, now).text).toContain('menys d’1');
  });

  it('describes message states and times in Madrid', () => {
    expect(staffState({ readAt: null, deliveredAt: null })).toBe('Enviat');
    expect(staffState({ readAt: null, deliveredAt: 'x' })).toBe('Lliurat');
    expect(staffState({ readAt: 'x', deliveredAt: 'x' })).toBe('Llegit');
    expect(stamp('2026-11-27T17:40:00Z')).toContain('18:40');
  });

  it('follows the active language', () => {
    i18n.use('es', false);
    expect(slaStatus({ waitingSince: ago(50) }, 48, now).text).toBe(
      'Fuera de plazo · espera desde hace 50 h',
    );
    expect(staffState({ readAt: 'x', deliveredAt: 'x' })).toBe('Leído');
    i18n.use('en', false);
    expect(slaStatus({ waitingSince: null }, 48, now).text).toBe('Answered');
    expect(staffState({ readAt: null, deliveredAt: 'x' })).toBe('Delivered');
    expect(stamp('2026-11-27T17:40:00Z')).toBe('27/11/2026, 18:40');
  });

  it('keeps messages ordered without duplicates', () => {
    const base = {
      conversationId: 'c',
      kind: 'TEXT' as const,
      body: 'x',
      sender: null,
      fromStaff: false,
      deliveredAt: null,
      readAt: null,
      attachment: null,
      exercise: null,
      link: null,
      session: null,
    };
    const list = upsertMessage([{ ...base, id: 'b', sentAt: '2026-11-27T10:00:00Z' }], {
      ...base,
      id: 'a',
      sentAt: '2026-11-27T09:00:00Z',
    });
    expect(
      upsertMessage(list, { ...base, id: 'b', sentAt: '2026-11-27T10:00:00Z', readAt: 'x' }).map(
        (m) => [m.id, m.readAt],
      ),
    ).toEqual([
      ['a', null],
      ['b', 'x'],
    ]);
  });

  it('summarises SLA alerts', () => {
    const alert: AlertView = {
      id: 'a',
      type: 'SLA_BREACH',
      status: 'OPEN',
      createdAt: now.toISOString(),
      patient: { id: 'p', fullName: 'Anna Puig' },
      details: { conversationId: 'c1', hours: 49 },
      resolvedAt: null,
      resolutionAction: null,
      resolutionNote: null,
    };
    expect(alertSummary(alert)).toBe('49 hores sense resposta al xat');
  });
});

describe('ChatListPage · horari del xat', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  async function render() {
    let resolveSettings!: (settings: ChatSettings) => void;
    const saveSettings = vi.fn((settings: ChatSettings) => Promise.resolve(settings));
    await TestBed.configureTestingModule({
      imports: [ChatListPage],
      providers: [
        provideRouter([]),
        provideI18nTesting(),
        {
          provide: BoChatStore,
          useValue: {
            conversations: signal([]),
            refreshList: () => Promise.resolve(),
            settings: () =>
              new Promise<ChatSettings>((resolve) => {
                resolveSettings = resolve;
              }),
            saveSettings,
          },
        },
        {
          provide: AuthStore,
          useValue: { hasRole: (...roles: Role[]) => roles.includes('ADMIN') },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ChatListPage);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const toggle = (day: string) =>
      [...element.querySelectorAll<HTMLButtonElement>('mat-button-toggle button')].find((b) =>
        b.textContent?.includes(day),
      )!;
    const saveButton = () =>
      [...element.querySelectorAll<HTMLButtonElement>('button[type="submit"]')][0]!;
    return {
      fixture,
      element,
      settle,
      toggle,
      saveButton,
      saveSettings,
      resolveSettings: (s: ChatSettings) => resolveSettings(s),
    };
  }

  it('keeps the form locked until the saved hours arrive, so no change is overwritten', async () => {
    const { settle, toggle, saveButton, saveSettings, resolveSettings } = await render();
    await settle();

    // Encara no ha arribat l'horari: no es pot tocar ni desar.
    expect(toggle('Dissabte').disabled).toBe(true);
    expect(saveButton().disabled).toBe(true);

    resolveSettings({
      openDays: [1, 2, 3, 4, 5],
      openTime: '08:00',
      closeTime: '20:00',
      slaHours: 48,
    });
    await settle();
    expect(toggle('Dissabte').disabled).toBe(false);
    expect(toggle('Dilluns').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Dissabte').getAttribute('aria-pressed')).toBe('false');

    // El canvi que es fa ara és el que es desa.
    toggle('Dissabte').click();
    await settle();
    saveButton().click();
    await settle();
    expect(saveSettings).toHaveBeenCalledWith({
      openDays: [1, 2, 3, 4, 5, 6],
      openTime: '08:00',
      closeTime: '20:00',
      slaHours: 48,
    });
  });
});

describe('ConversationPage · respostes ràpides (ADR-084)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  const shared: QuickReplyView = {
    id: 'shared',
    title: { ca: 'Gel', es: 'Hielo' },
    body: { ca: 'Posa’t gel.', es: 'Ponte hielo.' },
    shared: true,
  };
  const onlyCatalan: QuickReplyView = {
    id: 'visit',
    title: { ca: 'Visita' },
    body: { ca: 'Et trucarem.' },
    shared: true,
  };
  const own: QuickReplyView = {
    id: 'own',
    title: { ca: 'Pròpia' },
    body: { ca: 'Text propi.' },
    shared: false,
  };

  async function render(options: { patientLocale: Locale; admin?: boolean }) {
    const store = {
      current: signal<ConversationView | null>({
        id: 'c1',
        patient: { id: 'p', fullName: 'Anna Puig', locale: options.patientLocale },
        physio: null,
        unread: 0,
        lastMessage: null,
        waitingSince: null,
        readOnly: false,
      }),
      messages: signal([]),
      hasMore: signal(false),
      typing: signal<string | null>(null),
      open: () => Promise.resolve(),
      close: () => undefined,
      typingChanged: () => undefined,
      quickReplies: vi.fn(() => Promise.resolve([shared, onlyCatalan, own])),
      createQuickReply: vi.fn(() => Promise.resolve(own)),
      updateQuickReply: vi.fn(() => Promise.resolve(own)),
      deleteQuickReply: vi.fn(() => Promise.resolve()),
    };
    await TestBed.configureTestingModule({
      imports: [ConversationPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        { provide: BoChatStore, useValue: store },
        { provide: AuthStore, useValue: { hasRole: () => options.admin ?? false } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ConversationPage);
    fixture.componentRef.setInput('id', 'c1');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const page = fixture.componentInstance as unknown as {
      useReply(reply: QuickReplyView): void;
      toggle(panel: 'replies'): void;
    };
    return { fixture, element, settle, store, page };
  }

  it('inserts the version in the patient language, or the Catalan one if it has none', async () => {
    const { fixture, page } = await render({ patientLocale: 'es' });
    const text = fixture.componentInstance.form.controls.text;
    page.useReply(shared);
    expect(text.value).toBe('Ponte hielo.');
    page.useReply(onlyCatalan);
    expect(text.value).toBe('Ponte hielo.\nEt trucarem.');
  });

  it('edits an own reply and leaves the shared ones to the administration', async () => {
    const { fixture, element, settle, store, page } = await render({
      patientLocale: 'ca',
      admin: true,
    });
    page.toggle('replies');
    await settle();
    const ownRow = element.querySelector('[data-testid="reply-own"]')!;
    const sharedRow = element.querySelector('[data-testid="reply-shared"]')!;
    expect(sharedRow.textContent).toContain('Compartida');
    expect(sharedRow.querySelector('button')).toBeNull();
    // L'administració hi té l'enllaç a la pàgina de les compartides.
    expect(
      element.querySelector('a[href="/administracio/respostes-rapides"]')?.textContent?.trim(),
    ).toBe('Gestionar les respostes compartides');

    const editButton = [...ownRow.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Editar «Pròpia»'),
    )!;
    editButton.click();
    await settle();
    const form = fixture.componentInstance.replyForm;
    expect(form.getRawValue()).toEqual({ title: 'Pròpia', body: 'Text propi.' });
    form.setValue({ title: ' Pròpia 2 ', body: 'Text nou.' });
    await fixture.componentInstance.saveReply();
    expect(store.updateQuickReply).toHaveBeenCalledWith('own', 'Pròpia 2', 'Text nou.');
    expect(store.createQuickReply).not.toHaveBeenCalled();
    // Després de desar, el formulari torna a afegir-ne de noves.
    form.setValue({ title: 'Nova', body: 'Text.' });
    await fixture.componentInstance.saveReply();
    expect(store.createQuickReply).toHaveBeenCalledWith('Nova', 'Text.');
  });

  it('does not offer the link to the shared replies to a physio', async () => {
    const { element, settle, page } = await render({ patientLocale: 'ca' });
    page.toggle('replies');
    await settle();
    expect(element.querySelector('a[href="/administracio/respostes-rapides"]')).toBeNull();
  });
});

describe('ConversationPage · obertura de la conversa', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem('er.bo.locale');
  });

  it('opens the conversation once, without reloading it over and over', async () => {
    await TestBed.configureTestingModule({
      imports: [ConversationPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
        {
          provide: AuthStore,
          useValue: { user: signal(null), hasRole: () => false, accessToken: () => null },
        },
      ],
    }).compileComponents();
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ConversationPage);
    fixture.componentRef.setInput('id', 'c1');
    fixture.detectChanges();
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const next = async (url: string) => {
      for (let i = 0; i < 20; i++) {
        const [request] = http.match(url);
        if (request) return request;
        await settle();
      }
      throw new Error(`No hi ha cap petició a ${url}`);
    };
    const conversation: ConversationView = {
      id: 'c1',
      patient: { id: 'p', fullName: 'Anna Puig', locale: 'ca' },
      physio: null,
      unread: 0,
      lastMessage: null,
      waitingSince: null,
      readOnly: false,
    };
    const message: ChatMessageView = {
      id: 'm1',
      conversationId: 'c1',
      kind: 'TEXT',
      body: 'Fes només la meitat de repeticions.',
      sender: null,
      fromStaff: true,
      sentAt: '2026-11-27T10:00:00Z',
      deliveredAt: null,
      readAt: null,
      attachment: null,
      exercise: null,
      link: null,
      session: null,
    };

    (await next('/api/bo/quick-replies')).flush([]);
    (await next('/api/conversations/c1')).flush(conversation);
    (await next('/api/conversations/c1/messages')).flush({ messages: [message], hasMore: false });
    for (let i = 0; i < 5; i++) await settle();

    // Abans, obrir la conversa tornava a llançar l'efecte: la llista es buidava i es tornava a
    // carregar sense parar (el missatge apareixia i desapareixia).
    expect(http.match('/api/conversations/c1')).toHaveLength(0);
    expect(http.match('/api/conversations/c1/messages')).toHaveLength(0);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Fes només la meitat de repeticions.',
    );
  });
});
