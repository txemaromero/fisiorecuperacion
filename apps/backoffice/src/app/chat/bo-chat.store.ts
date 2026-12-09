import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import {
  ALLOWED_MEDIA_TYPES,
  CHAT_NAMESPACE,
  CHAT_SOCKET_PATH,
  ChatEvent,
  type ChatMessageView,
  type ChatSettings,
  type ConversationView,
  type MediaAssetView,
  type MediaKind,
  type MediaUploadResponse,
  type MessagesPage,
  type MessageStatusEvent,
  type QuickReplyView,
  type SendMessageInput,
  type SendMessageResult,
  type TypingEvent,
  type UploadTarget,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';
import { tr } from '../i18n/i18n.service';

/** Insereix o actualitza un missatge mantenint l'ordre per data. */
export function upsertMessage(
  list: readonly ChatMessageView[],
  message: ChatMessageView,
): ChatMessageView[] {
  const next = list.filter((m) => m.id !== message.id);
  next.push(message);
  return next.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

/** Puja el fitxer directament a l'emmagatzematge (ADR-027): PUT (local) o POST prefirmat (S3). */
async function uploadFile(target: UploadTarget, file: File): Promise<void> {
  let response: Response;
  if (target.method === 'PUT') {
    response = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file });
  } else {
    const form = new FormData();
    for (const [key, value] of Object.entries(target.fields ?? {})) form.append(key, value);
    form.append('file', file);
    response = await fetch(target.url, { method: 'POST', body: form });
  }
  if (!response.ok) throw new Error(tr('chat.errors.upload'));
}

const TYPING_EVERY_MS = 2000;

/**
 * Xat del backoffice (RF-BO-3, ADR-036): llista de converses amb els no llegits, conversa oberta en
 * temps real (missatges, estats i "està escrivint") i enviament de text, adjunts, targetes i enllaços.
 */
@Injectable({ providedIn: 'root' })
export class BoChatStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);

  readonly conversations = signal<ConversationView[]>([]);
  readonly totalUnread = computed(() => this.conversations().reduce((sum, c) => sum + c.unread, 0));
  readonly current = signal<ConversationView | null>(null);
  readonly messages = signal<ChatMessageView[]>([]);
  readonly hasMore = signal(false);
  readonly typing = signal<string | null>(null);

  private socket: Socket | null = null;
  private typingTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private lastTypingSent = 0;

  constructor() {
    effect(() => {
      const staff = this.auth.user() && this.auth.hasRole('PHYSIO', 'ADMIN');
      untracked(() => (staff ? this.start() : this.stop()));
    });
  }

  private start(): void {
    if (this.socket) return;
    const socket = io(CHAT_NAMESPACE, {
      path: `${this.api}${CHAT_SOCKET_PATH}`,
      auth: (cb) => cb({ token: this.auth.accessToken() ?? '' }),
      transports: ['websocket', 'polling'],
    });
    this.socket = socket;
    socket.on('connect', () => {
      this.scheduleRefresh();
      const current = this.current();
      if (current) void this.join(current.id);
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') {
        void this.auth.refresh().then((ok) => ok && this.socket === socket && socket.connect());
      }
    });
    socket.on(ChatEvent.MESSAGE_NEW, (message: ChatMessageView) => {
      if (message.conversationId !== this.current()?.id) return;
      this.messages.update((list) => upsertMessage(list, message));
      if (!message.fromStaff) {
        this.typing.set(null);
        void this.markRead();
      }
    });
    socket.on(ChatEvent.MESSAGE_STATUS, (event: MessageStatusEvent) => {
      if (event.conversationId !== this.current()?.id) return;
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
      if (event.conversationId !== this.current()?.id) return;
      clearTimeout(this.typingTimer);
      this.typing.set(event.typing ? event.user.fullName : null);
      if (event.typing) this.typingTimer = setTimeout(() => this.typing.set(null), 5000);
    });
    socket.on(ChatEvent.CONVERSATION_UPDATED, () => this.scheduleRefresh());
  }

  private stop(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.conversations.set([]);
    this.current.set(null);
    this.messages.set([]);
  }

  /** Molts esdeveniments seguits → una sola petició de la llista. */
  private scheduleRefresh(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => void this.refreshList(), 300);
  }

  async refreshList(): Promise<void> {
    try {
      this.conversations.set(
        await firstValueFrom(this.http.get<ConversationView[]>(`${this.api}/bo/conversations`)),
      );
    } catch {
      // Es tornarà a provar en el pròxim canvi.
    }
  }

  async open(conversationId: string): Promise<void> {
    const previous = this.current();
    if (previous && previous.id !== conversationId)
      this.socket?.emit(ChatEvent.LEAVE, { conversationId: previous.id });
    this.messages.set([]);
    this.typing.set(null);
    this.current.set(
      await firstValueFrom(
        this.http.get<ConversationView>(`${this.api}/conversations/${conversationId}`),
      ),
    );
    await this.join(conversationId);
    await this.loadMessages();
    await this.markRead();
  }

  close(): void {
    const current = this.current();
    if (current) this.socket?.emit(ChatEvent.LEAVE, { conversationId: current.id });
    this.current.set(null);
    this.messages.set([]);
  }

  private async join(conversationId: string): Promise<void> {
    if (this.socket?.connected) await this.socket.emitWithAck(ChatEvent.JOIN, { conversationId });
  }

  async loadMessages(before?: string): Promise<void> {
    const current = this.current();
    if (!current) return;
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    const page = await firstValueFrom(
      this.http.get<MessagesPage>(`${this.api}/conversations/${current.id}/messages${query}`),
    );
    this.messages.update((list) => page.messages.reduce(upsertMessage, before ? list : []));
    this.hasMore.set(page.hasMore);
  }

  loadOlder(): Promise<void> {
    return this.loadMessages(this.messages()[0]?.sentAt);
  }

  async markRead(): Promise<void> {
    const current = this.current();
    if (!current || !this.messages().some((m) => !m.fromStaff && !m.readAt)) return;
    await firstValueFrom(this.http.post(`${this.api}/conversations/${current.id}/read`, {}));
    const now = new Date().toISOString();
    this.messages.update((list) =>
      list.map((m) => (!m.fromStaff && !m.readAt ? { ...m, readAt: now } : m)),
    );
    this.scheduleRefresh();
  }

  async send(input: Omit<SendMessageInput, 'id'>): Promise<void> {
    const current = this.current();
    if (!current) return;
    const result = await firstValueFrom(
      this.http.post<SendMessageResult>(`${this.api}/conversations/${current.id}/messages`, {
        id: crypto.randomUUID(),
        ...input,
      }),
    );
    this.messages.update((list) => upsertMessage(list, result.message));
    this.typingChanged(false);
    this.scheduleRefresh();
  }

  async sendAttachment(file: File, caption = ''): Promise<void> {
    const current = this.current();
    if (!current) return;
    const kind: MediaKind | null = ALLOWED_MEDIA_TYPES.IMAGE.includes(file.type)
      ? 'IMAGE'
      : ALLOWED_MEDIA_TYPES.VIDEO.includes(file.type)
        ? 'VIDEO'
        : null;
    if (!kind) throw new Error(tr('chat.errors.fileType'));
    const requested = await firstValueFrom(
      this.http.post<MediaUploadResponse>(`${this.api}/conversations/${current.id}/attachments`, {
        kind,
        mimeType: file.type,
        sizeBytes: file.size,
      }),
    );
    await uploadFile(requested.upload, file);
    await firstValueFrom(
      this.http.post<MediaAssetView>(
        `${this.api}/conversations/${current.id}/attachments/${requested.asset.id}/complete`,
        {},
      ),
    );
    await this.send({
      kind: 'ATTACHMENT',
      attachmentId: requested.asset.id,
      ...(caption.trim() && { body: caption.trim() }),
    });
  }

  typingChanged(typing: boolean): void {
    const current = this.current();
    if (!current || !this.socket?.connected) return;
    const now = Date.now();
    if (typing && now - this.lastTypingSent < TYPING_EVERY_MS) return;
    this.lastTypingSent = typing ? now : 0;
    this.socket.emit(ChatEvent.TYPING, { conversationId: current.id, typing });
  }

  // --- Respostes ràpides i horari -------------------------------------------

  quickReplies(): Promise<QuickReplyView[]> {
    return firstValueFrom(this.http.get<QuickReplyView[]>(`${this.api}/bo/quick-replies`));
  }

  createQuickReply(title: string, body: string): Promise<QuickReplyView> {
    return firstValueFrom(
      this.http.post<QuickReplyView>(`${this.api}/bo/quick-replies`, { title, body }),
    );
  }

  updateQuickReply(id: string, title: string, body: string): Promise<QuickReplyView> {
    return firstValueFrom(
      this.http.put<QuickReplyView>(`${this.api}/bo/quick-replies/${id}`, { title, body }),
    );
  }

  deleteQuickReply(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`${this.api}/bo/quick-replies/${id}`));
  }

  settings(): Promise<ChatSettings> {
    return firstValueFrom(this.http.get<ChatSettings>(`${this.api}/bo/settings/chat`));
  }

  saveSettings(settings: ChatSettings): Promise<ChatSettings> {
    return firstValueFrom(this.http.put<ChatSettings>(`${this.api}/bo/settings/chat`, settings));
  }

  patientConversation(patientId: string): Promise<ConversationView> {
    return firstValueFrom(
      this.http.get<ConversationView>(
        `${this.api}/bo/patients/${encodeURIComponent(patientId)}/conversation`,
      ),
    );
  }
}
