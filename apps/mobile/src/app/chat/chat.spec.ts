import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ChatMessageView, ConversationView } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from '../i18n/i18n.service';
import { provideI18nTesting } from '../i18n/testing';
import { LocalDb } from '../offline/local-db';
import { offlineInterceptor } from '../offline/offline.interceptor';
import { observationsDraft } from '../plan/feedback.page';
import { ChatMessageComponent, timeOf } from './chat-message.component';
import { dayLabel } from './chat.page';
import {
  type ChatItem,
  ChatStore,
  chatSocketTarget,
  deliveryState,
  upsertMessage,
} from './chat.store';

const message = (overrides: Partial<ChatItem> = {}): ChatItem => ({
  id: 'm1',
  conversationId: 'c1',
  kind: 'TEXT',
  body: 'Hola',
  sender: { id: 'p1', fullName: 'Anna Puig', role: 'PATIENT' },
  fromStaff: false,
  sentAt: '2026-11-27T17:40:00.000Z',
  deliveredAt: null,
  readAt: null,
  attachment: null,
  exercise: null,
  link: null,
  session: null,
  ...overrides,
});

describe('chat helpers', () => {
  it('connects the socket to the same origin on the web and to the API origin on native', () => {
    expect(chatSocketTarget('/api')).toEqual({ url: '/chat', path: '/api/socket.io' });
    expect(chatSocketTarget('https://api.example.cat')).toEqual({
      url: 'https://api.example.cat/chat',
      path: '/socket.io',
    });
    expect(chatSocketTarget('http://10.0.2.2:3000')).toEqual({
      url: 'http://10.0.2.2:3000/chat',
      path: '/socket.io',
    });
    // Una API publicada sota un camí: el camí va davant del de Socket.IO.
    expect(chatSocketTarget('https://example.cat/api/')).toEqual({
      url: 'https://example.cat/chat',
      path: '/api/socket.io',
    });
  });

  it('derives the delivery state of own messages', () => {
    expect(deliveryState(message({ local: 'PENDING' }))).toBe('PENDING');
    expect(deliveryState(message({ local: 'FAILED' }))).toBe('FAILED');
    expect(deliveryState(message())).toBe('SENT');
    expect(deliveryState(message({ deliveredAt: '2026-11-27T17:41:00.000Z' }))).toBe('DELIVERED');
    expect(deliveryState(message({ deliveredAt: 'x', readAt: '2026-11-27T17:42:00.000Z' }))).toBe(
      'READ',
    );
  });

  it('keeps the list ordered and replaces the optimistic copy', () => {
    const pending = message({ id: 'a', local: 'PENDING', sentAt: '2026-11-27T17:45:00.000Z' });
    const older = message({ id: 'b', sentAt: '2026-11-27T17:00:00.000Z' });
    let list = upsertMessage([pending], older);
    expect(list.map((m) => m.id)).toEqual(['b', 'a']);
    list = upsertMessage(list, { ...pending, local: undefined, deliveredAt: 'x' });
    expect(list).toHaveLength(2);
    expect(list[1]!.local).toBeUndefined();
  });

  it('labels days and prepares the observations draft', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n);
    const now = new Date('2026-11-27T12:00:00Z');
    expect(dayLabel('2026-11-27T08:00:00Z', now)).toBe('Avui');
    expect(dayLabel('2026-11-26T08:00:00Z', now)).toBe('Ahir');
    expect(dayLabel('2026-11-23T08:00:00Z', now)).toBe('dilluns, 23 de novembre');
    expect(
      observationsDraft(
        {
          localDate: '2026-11-16',
          phaseOrder: 0,
          treatment: {
            id: 't',
            name: 'Pròtesi de genoll (Fase 1)',
            phase: 1,
            pathology: 'Pròtesi',
          },
        },
        3,
      ),
    ).toBe(
      'Sobre la sessió del dilluns, 16 de novembre (Pròtesi de genoll (Fase 1), fase 1 del pla), que he valorat amb un 3/10: ',
    );
    expect(observationsDraft(undefined, 3)).toBe('');
  });

  it('labels days and times in the app language', () => {
    TestBed.configureTestingModule({ providers: [provideI18nTesting()] });
    TestBed.inject(I18n).use('es', false);
    const now = new Date('2026-11-27T12:00:00Z');
    expect(dayLabel('2026-11-27T08:00:00Z', now)).toBe('Hoy');
    expect(dayLabel('2026-11-26T08:00:00Z', now)).toBe('Ayer');
    expect(dayLabel('2026-11-23T08:00:00Z', now)).toBe('lunes, 23 de noviembre');
    expect(timeOf('2026-11-27T17:40:00.000Z', 'en')).toBe('18:40');
  });
});

describe('ChatMessageComponent', () => {
  async function render(m: ChatMessageView | ChatItem, mine: boolean) {
    await TestBed.configureTestingModule({
      imports: [ChatMessageComponent],
      providers: [provideRouter([]), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(ChatMessageComponent);
    fixture.componentRef.setInput('message', m);
    fixture.componentRef.setInput('mine', mine);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('shows own messages on the right with their state in words', async () => {
    const { fixture, element } = await render(
      message({ readAt: '2026-11-27T17:42:00.000Z', deliveredAt: 'x' }),
      true,
    );
    expect(element.classList).toContain('mine');
    expect(element.querySelector('.meta')?.textContent).toContain('18:40');
    expect(element.querySelector('.meta')?.textContent).toContain('Llegit');
    expect(element.querySelector('.sender')).toBeNull();

    TestBed.inject(I18n).use('en', false);
    await fixture.whenStable();
    expect(element.querySelector('.meta')?.textContent).toContain('Read');
  });

  it('shows the physio name, exercise and link cards and a retry for failed messages', async () => {
    const { element } = await render(
      message({
        fromStaff: true,
        kind: 'EXERCISE_CARD',
        sender: { id: 'f1', fullName: 'Marta Riera', role: 'PHYSIO' },
        exercise: { id: 'e1', title: 'Pont de glutis', thumbnailUrl: null },
      }),
      false,
    );
    expect(element.classList).toContain('theirs');
    expect(element.querySelector('.sender')?.textContent).toBe('Marta Riera');
    expect(element.querySelector('a.card')?.getAttribute('href')).toBe('/exercici/e1');

    TestBed.resetTestingModule();
    const link = await render(
      message({
        kind: 'LINK',
        fromStaff: true,
        link: { url: 'https://example.org', title: 'Test' },
      }),
      false,
    );
    const anchor = link.element.querySelector('a.card')!;
    expect(anchor.getAttribute('rel')).toContain('noopener');
    expect(anchor.getAttribute('target')).toBe('_blank');

    TestBed.resetTestingModule();
    const failed = await render(message({ local: 'FAILED' }), true);
    expect(failed.element.querySelector('button.retry')?.textContent).toContain(
      'Tornar-ho a provar',
    );
  });

  it('centres automatic replies', async () => {
    const { element } = await render(
      message({ kind: 'AUTO_REPLY', fromStaff: true, sender: null }),
      false,
    );
    expect(element.classList).toContain('system');
    expect(element.textContent).toContain('Resposta automàtica');
  });
});

describe('ChatStore offline queue', () => {
  let http: HttpTestingController;

  function setup(): ChatStore {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([offlineInterceptor])),
        provideHttpClientTesting(),
        // Sense usuari: no es connecta el socket (el test fa servir la cua directament).
        {
          provide: AuthStore,
          useValue: {
            user: signal(null),
            accessToken: () => 'token',
            refresh: async () => true,
            onLogout: () => undefined,
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(ChatStore);
    // Primer, l'efecte inicial (sense usuari, `stop()`); després, la conversa.
    TestBed.tick();
    store.conversation.set({ id: 'c1', unread: 0 } as ConversationView);
    return store;
  }

  async function next(url: string) {
    for (let i = 0; i < 100; i++) {
      const [found] = http.match(url);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`No ha arribat cap petició a ${url}`);
  }

  beforeEach(async () => {
    await new LocalDb().clearAll();
  });

  it('keeps unsent messages on the device and sends them with the same id later', async () => {
    const store = setup();
    const sent = store.sendText('Tinc un dubte');
    const req = await next('/api/conversations/c1/messages');
    const id = req.request.body.id as string;
    req.error(new ProgressEvent('error'), { status: 0 });
    await sent;
    expect(store.pending()).toBe(1);

    // La app es torna a obrir: el missatge continua a la cua.
    TestBed.resetTestingModule();
    const reopened = setup();
    await (reopened as unknown as { restoreQueue(): Promise<void> }).restoreQueue();
    expect(reopened.messages().map((m) => [m.id, m.local])).toEqual([[id, 'PENDING']]);

    const retry = await next('/api/conversations/c1/messages');
    expect(retry.request.body).toMatchObject({ id, kind: 'TEXT', body: 'Tinc un dubte' });
    retry.flush({ message: message({ id, body: 'Tinc un dubte' }), autoReply: null });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(reopened.pending()).toBe(0);
    expect(await new LocalDb().queue('chat')).toEqual([]);
  });
});
