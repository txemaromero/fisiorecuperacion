import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import {
  ALLOWED_MEDIA_TYPES,
  CHAT_NAMESPACE,
  CHAT_SOCKET_PATH,
  ChatEvent,
  type ChatInfo,
  type ChatMessageView,
  type ConversationView,
  type MediaAssetView,
  type MediaKind,
  type MediaUploadResponse,
  type MessagesPage,
  type MessageStatusEvent,
  type SendMessageInput,
  type SendMessageResult,
  type TypingEvent,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';
import { isExternalUrl } from '../core/native';
import { uploadFile } from '../core/upload';
import { tr } from '../i18n/i18n.service';
import { LocalDb } from '../offline/local-db';

/** Missatge a la llista: el del servidor o un de propi encara a la cua (sense connexió). */
export interface ChatItem extends ChatMessageView {
  local?: 'PENDING' | 'FAILED';
  input?: SendMessageInput;
}

export interface ChatDraft {
  text: string;
  sessionId: string | null;
}

/** Estat que es mostra als missatges propis (RF-09). */
export function deliveryState(
  item: ChatItem,
): 'PENDING' | 'FAILED' | 'SENT' | 'DELIVERED' | 'READ' {
  if (item.local) return item.local;
  if (item.readAt) return 'READ';
  return item.deliveredAt ? 'DELIVERED' : 'SENT';
}

/** Insereix o actualitza un missatge mantenint l'ordre per data. */
export function upsertMessage(list: readonly ChatItem[], message: ChatItem): ChatItem[] {
  const next = list.filter((m) => m.id !== message.id);
  next.push(message);
  return next.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

/**
 * On es connecta el Socket.IO del xat (ADR-036). Amb el prefix relatiu de la web (`/api`), al mateix
 * origen: espai de noms `/chat` i camí `/api/socket.io`. Amb la URL absoluta de l'app nativa (ADR-070),
 * a l'origen de l'API, amb el camí de la URL davant (normalment, cap).
 */
export function chatSocketTarget(api: string): { url: string; path: string } {
  if (!isExternalUrl(api)) return { url: CHAT_NAMESPACE, path: `${api}${CHAT_SOCKET_PATH}` };
  const base = new URL(api);
  const pathname = base.pathname.replace(/\/+$/, '');
  return { url: `${base.origin}${CHAT_NAMESPACE}`, path: `${pathname}${CHAT_SOCKET_PATH}` };
}

/** Error de xarxa (sense connexió): el missatge queda a la cua i es reenvia després. */
const isOffline = (error: unknown) => error instanceof HttpErrorResponse && error.status === 0;

const TYPING_EVERY_MS = 2000;
const TYPING_SHOWN_MS = 5000;

/**
 * Xat del pacient (RF-09, ADR-036): connexió Socket.IO amb el token de la sessió, missatges i estats en
 * temps real, comptador de no llegits per a la pestanya i cua dels enviaments sense connexió (es
 * reenvien amb el mateix id quan torna la connexió, sense duplicats). La cua es desa al dispositiu
 * (ADR-046): si es tanca la app sense connexió, els missatges s'envien en tornar-la a obrir.
 */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly db = inject(LocalDb);

  readonly conversation = signal<ConversationView | null>(null);
  readonly messages = signal<ChatItem[]>([]);
  readonly hasMore = signal(false);
  readonly info = signal<ChatInfo | null>(null);
  readonly typing = signal<string | null>(null);
  readonly connected = signal(false);
  /** Text preparat per «Observacions» (RF-08): el redactor l'agafa en obrir el xat. */
  readonly draft = signal<ChatDraft | null>(null);
  readonly unread = computed(() => this.conversation()?.unread ?? 0);
  readonly pending = computed(() => this.messages().filter((m) => m.local === 'PENDING').length);

  private socket: Socket | null = null;
  private visible = false;
  private typingTimer: ReturnType<typeof setTimeout> | undefined;
  private lastTypingSent = 0;

  constructor() {
    // Només els pacients tenen una conversa pròpia (el tutor la llegeix des de la pestanya).
    effect(() => {
      const patient = this.auth.user()?.role === 'PATIENT';
      untracked(() => (patient ? void this.start() : this.stop()));
    });
    if (typeof window !== 'undefined') window.addEventListener('online', () => void this.flush());
  }

  private get base(): string {
    return `${this.api}/conversations`;
  }

  async start(): Promise<void> {
    if (this.socket) return;
    const target = chatSocketTarget(this.api);
    this.socket = io(target.url, {
      path: target.path,
      auth: (cb) => cb({ token: this.auth.accessToken() ?? '' }),
      transports: ['websocket', 'polling'],
    });
    const socket = this.socket;
    socket.on('connect', () => {
      this.connected.set(true);
      void this.refreshConversation();
      void this.flush();
      if (this.visible) void this.loadMessages();
    });
    socket.on('disconnect', (reason) => {
      this.connected.set(false);
      // El servidor tanca la connexió quan caduca el token: es renova i es torna a connectar.
      if (reason === 'io server disconnect') {
        void this.auth.refresh().then((ok) => ok && this.socket === socket && socket.connect());
      }
    });
    socket.on(ChatEvent.MESSAGE_NEW, (message: ChatMessageView) => {
      this.messages.update((list) => upsertMessage(list, message));
      if (message.fromStaff) this.typing.set(null);
      if (message.fromStaff && this.visible) void this.markRead();
      else void this.refreshConversation();
    });
    socket.on(ChatEvent.MESSAGE_STATUS, (event: MessageStatusEvent) => {
      const ids = new Set(event.ids);
      this.messages.update((list) =>
        list.map((m) =>
          ids.has(m.id)
            ? {
                ...m,
                deliveredAt: m.deliveredAt ?? event.deliveredAt ?? null,
                readAt: m.readAt ?? event.readAt ?? null,
              }
            : m,
        ),
      );
    });
    socket.on(ChatEvent.TYPING, (event: TypingEvent) => {
      clearTimeout(this.typingTimer);
      this.typing.set(event.typing ? event.user.fullName : null);
      if (event.typing) this.typingTimer = setTimeout(() => this.typing.set(null), TYPING_SHOWN_MS);
    });
    socket.on(ChatEvent.CONVERSATION_UPDATED, () => void this.refreshConversation());
    await this.refreshConversation();
    await this.restoreQueue();
  }

  /** Els missatges que van quedar a la cua (p. ex., es va tancar la app sense connexió). */
  private async restoreQueue(): Promise<void> {
    const stored = await this.db.queue<ChatItem>('chat');
    if (stored.length === 0) return;
    this.messages.update((list) =>
      stored.reduce((next, entry) => upsertMessage(next, entry.value), list),
    );
    void this.flush();
  }

  private persist(item: ChatItem): Promise<void> {
    return this.db.put('chat', item.id, { id: item.id, createdAt: item.sentAt, value: item });
  }

  stop(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected.set(false);
    this.conversation.set(null);
    this.messages.set([]);
    this.draft.set(null);
  }

  async refreshConversation(): Promise<void> {
    try {
      this.conversation.set(
        await firstValueFrom(this.http.get<ConversationView>(`${this.base}/mine`)),
      );
    } catch {
      // Sense connexió: es manté el que hi havia.
    }
  }

  /** En obrir la pestanya: horari, missatges i llegits. */
  async open(): Promise<void> {
    this.visible = true;
    this.info.set(
      await firstValueFrom(this.http.get<ChatInfo>(`${this.api}/chat/info`)).catch(() =>
        this.info(),
      ),
    );
    await this.refreshConversation();
    // Sense connexió i sense còpia desada: es mostra el que ja hi havia.
    await this.loadMessages().catch(() => undefined);
    await this.markRead();
  }

  close(): void {
    this.visible = false;
  }

  async loadMessages(before?: string): Promise<void> {
    const conversation = this.conversation();
    if (!conversation) return;
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    const page = await firstValueFrom(
      this.http.get<MessagesPage>(`${this.base}/${conversation.id}/messages${query}`),
    );
    this.messages.update((list) => {
      const local = before ? list : list.filter((m) => m.local);
      return page.messages.reduce(upsertMessage, before ? local : [...local]);
    });
    this.hasMore.set(page.hasMore);
  }

  loadOlder(): Promise<void> {
    const oldest = this.messages().find((m) => !m.local);
    return this.loadMessages(oldest?.sentAt);
  }

  async markRead(): Promise<void> {
    const conversation = this.conversation();
    if (!conversation) return;
    const unread = this.messages().some((m) => m.fromStaff && !m.readAt) || conversation.unread > 0;
    if (!unread) return;
    try {
      await firstValueFrom(this.http.post(`${this.base}/${conversation.id}/read`, {}));
      const now = new Date().toISOString();
      this.messages.update((list) =>
        list.map((m) => (m.fromStaff && !m.readAt ? { ...m, readAt: now } : m)),
      );
      await this.refreshConversation();
    } catch {
      // Es tornarà a intentar en la pròxima obertura.
    }
  }

  async sendText(body: string, sessionId: string | null = null): Promise<void> {
    const text = body.trim();
    if (!text) return;
    await this.enqueue({
      id: crypto.randomUUID(),
      kind: 'TEXT',
      body: text,
      ...(sessionId && { sessionId }),
    });
    this.typingChanged(false);
  }

  /** Foto o vídeo de la càmera o la galeria (RF-09). Cal connexió per pujar-lo. */
  async sendAttachment(file: File, caption = ''): Promise<void> {
    const conversation = this.conversation();
    if (!conversation) return;
    const kind: MediaKind | null = ALLOWED_MEDIA_TYPES.IMAGE.includes(file.type)
      ? 'IMAGE'
      : ALLOWED_MEDIA_TYPES.VIDEO.includes(file.type)
        ? 'VIDEO'
        : null;
    if (!kind) throw new Error(tr('chat.errors.fileType'));
    const requested = await firstValueFrom(
      this.http.post<MediaUploadResponse>(`${this.base}/${conversation.id}/attachments`, {
        kind,
        mimeType: file.type,
        sizeBytes: file.size,
      }),
    );
    await uploadFile(requested.upload, file);
    await firstValueFrom(
      this.http.post<MediaAssetView>(
        `${this.base}/${conversation.id}/attachments/${requested.asset.id}/complete`,
        {},
      ),
    );
    await this.enqueue({
      id: crypto.randomUUID(),
      kind: 'ATTACHMENT',
      attachmentId: requested.asset.id,
      ...(caption.trim() && { body: caption.trim() }),
    });
  }

  /** Torna a enviar un missatge que ha fallat. */
  retry(id: string): Promise<void> {
    const item = this.messages().find((m) => m.id === id);
    return item?.input ? this.deliver(item.input) : Promise.resolve();
  }

  /** Reenvia la cua (en tornar la connexió). */
  async flush(): Promise<void> {
    for (const item of this.messages().filter((m) => m.local === 'PENDING')) {
      if (item.input) await this.deliver(item.input);
    }
  }

  /** "Està escrivint…" (com a molt un avís cada 2 s). */
  typingChanged(typing: boolean): void {
    const conversation = this.conversation();
    if (!conversation || !this.socket?.connected) return;
    const now = Date.now();
    if (typing && now - this.lastTypingSent < TYPING_EVERY_MS) return;
    this.lastTypingSent = typing ? now : 0;
    this.socket.emit(ChatEvent.TYPING, { conversationId: conversation.id, typing });
  }

  private async enqueue(input: SendMessageInput): Promise<void> {
    const conversation = this.conversation();
    if (!conversation) return;
    const user = this.auth.user();
    const optimistic: ChatItem = {
      id: input.id,
      conversationId: conversation.id,
      kind: input.kind,
      body: input.body ?? null,
      sender: user ? { id: user.id, fullName: user.fullName, role: user.role } : null,
      fromStaff: false,
      sentAt: new Date().toISOString(),
      deliveredAt: null,
      readAt: null,
      attachment: null,
      exercise: null,
      link: null,
      session: null,
      local: 'PENDING',
      input,
    };
    this.messages.update((list) => upsertMessage(list, optimistic));
    await this.persist(optimistic);
    await this.deliver(input);
  }

  private async deliver(input: SendMessageInput): Promise<void> {
    const conversation = this.conversation();
    if (!conversation) return;
    try {
      const result = await firstValueFrom(
        this.http.post<SendMessageResult>(`${this.base}/${conversation.id}/messages`, input),
      );
      this.messages.update((list) => {
        let next = upsertMessage(list, result.message);
        if (result.autoReply) next = upsertMessage(next, result.autoReply);
        return next;
      });
      await this.db.delete('chat', input.id);
    } catch (error) {
      const local = isOffline(error) ? 'PENDING' : 'FAILED';
      this.messages.update((list) => list.map((m) => (m.id === input.id ? { ...m, local } : m)));
      const item = this.messages().find((m) => m.id === input.id);
      if (item) await this.persist(item);
      if (!isOffline(error)) throw error;
    }
  }
}
