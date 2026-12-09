import { autoReply, chatHoursText, slaText } from './i18n.js';
import type { I18nText, MediaKind } from './catalog.js';
import type { Locale } from './locale.js';
import type { Role } from './roles.js';

/*
 * Xat (RF-09, RF-BO-3, ADR-036 a ADR-040): tipus compartits per l'API, l'app i el backoffice.
 */

export const MessageKind = {
  TEXT: 'TEXT',
  ATTACHMENT: 'ATTACHMENT',
  EXERCISE_CARD: 'EXERCISE_CARD',
  LINK: 'LINK',
  SYSTEM: 'SYSTEM',
  AUTO_REPLY: 'AUTO_REPLY',
} as const;
export type MessageKind = (typeof MessageKind)[keyof typeof MessageKind];

/** Tipus que pot enviar un usuari (SYSTEM i AUTO_REPLY només els crea l'API). */
export type SendableKind = 'TEXT' | 'ATTACHMENT' | 'EXERCISE_CARD' | 'LINK';

export const MESSAGE_MAX_LENGTH = 4000;

/** Socket.IO (ADR-036). L'app i el backoffice hi accedeixen per `/api/socket.io` (proxy). */
export const CHAT_NAMESPACE = '/chat';
export const CHAT_SOCKET_PATH = '/socket.io';

export const ChatEvent = {
  /** Servidor → clients: missatge nou d'una conversa. */
  MESSAGE_NEW: 'message:new',
  /** Servidor → clients: missatges lliurats o llegits. */
  MESSAGE_STATUS: 'message:status',
  /** Tots dos sentits: algú escriu. */
  TYPING: 'typing',
  /** Servidor → clients: canvis a la llista (no llegits, darrer missatge). */
  CONVERSATION_UPDATED: 'conversation:updated',
  /** Client → servidor: obrir o tancar una conversa (sala). */
  JOIN: 'conversation:join',
  LEAVE: 'conversation:leave',
} as const;

// ---------------------------------------------------------------------------
// Horari d'atenció i SLA (ADR-039)
// ---------------------------------------------------------------------------

export interface ChatSettings {
  /** Dies ISO (1 = dilluns … 7 = diumenge). Buit = sempre tancat. */
  openDays: number[];
  /** "HH:mm" (hora de Madrid). */
  openTime: string;
  /** "HH:mm"; "24:00" = fins a mitjanit. */
  closeTime: string;
  /** Temps màxim de resposta. */
  slaHours: number;
}

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  openDays: [1, 2, 3, 4, 5],
  openTime: '08:00',
  closeTime: '20:00',
  slaHours: 48,
};

/** "de dilluns a divendres, de 8:00 a 20:00". */
export function describeChatHours(
  settings: Pick<ChatSettings, 'openDays' | 'openTime' | 'closeTime'>,
): string {
  return chatHoursText(settings, 'ca');
}

/** "2 dies" o "36 hores". */
export function describeSla(slaHours: number): string {
  return slaText(slaHours, 'ca');
}

/** Resposta automàtica fora d'horari (RF-09). */
export function autoReplyText(settings: ChatSettings): string {
  return autoReply(settings, 'ca');
}

export const EMERGENCY_NOTICE_CA =
  "El xat no és un servei d'urgències. Si és una urgència, truca al 112.";

export interface ChatInfo {
  settings: ChatSettings;
  hoursText: string;
  slaText: string;
  open: boolean;
  /** Pròxima obertura (ISO) si ara és tancat. */
  nextOpenAt: string | null;
}

/** Semàfor del SLA al backoffice (RF-BO-1): verd < meitat, ambre < SLA, vermell ≥ SLA. */
export type SlaLevel = 'GREEN' | 'AMBER' | 'RED';

export function slaLevel(waitingSince: Date | string, now: Date, slaHours: number): SlaLevel {
  const hours = (now.getTime() - new Date(waitingSince).getTime()) / 3_600_000;
  if (hours >= slaHours) return 'RED';
  return hours >= slaHours / 2 ? 'AMBER' : 'GREEN';
}

// ---------------------------------------------------------------------------
// Vistes
// ---------------------------------------------------------------------------

export interface ChatPerson {
  id: string;
  fullName: string;
  role: Role;
}

export interface ChatAttachmentView {
  id: string;
  kind: MediaKind;
  mimeType: string;
  /** URL signada de curta durada (només per als participants). */
  url: string;
}

export interface ChatMessageView {
  id: string;
  conversationId: string;
  kind: MessageKind;
  body: string | null;
  sender: ChatPerson | null;
  /** De l'equip (professional, sistema o resposta automàtica): es mostra a l'esquerra a l'app. */
  fromStaff: boolean;
  sentAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  attachment: ChatAttachmentView | null;
  exercise: { id: string; title: string; thumbnailUrl: string | null } | null;
  link: { url: string; title: string } | null;
  session: { id: string; localDate: string; treatmentName: string; rating: number | null } | null;
}

export interface ConversationView {
  id: string;
  /** `locale`: l'idioma del pacient, per inserir les respostes ràpides en el seu idioma (ADR-084). */
  patient: { id: string; fullName: string; locale: Locale };
  /** Fisioterapeuta assignat ara (null: l'atén l'equip de Fisiorecuperación). */
  physio: { id: string; fullName: string } | null;
  /** No llegits per a qui demana la vista. */
  unread: number;
  lastMessage: { preview: string; sentAt: string; fromStaff: boolean } | null;
  /** Primer missatge del pacient sense resposta. */
  waitingSince: string | null;
  /** Tutor: pot llegir però no escriure. */
  readOnly: boolean;
}

export interface MessagesPage {
  messages: ChatMessageView[];
  /** Hi ha missatges més antics (paginar amb `before`). */
  hasMore: boolean;
}

export interface SendMessageInput {
  /** Generat al client (idempotent). */
  id: string;
  kind: SendableKind;
  body?: string;
  attachmentId?: string;
  exerciseId?: string;
  linkUrl?: string;
  linkTitle?: string;
  sessionId?: string;
}

export interface SendMessageResult {
  message: ChatMessageView;
  /** Resposta automàtica, si s'ha escrit fora d'horari. */
  autoReply: ChatMessageView | null;
}

/** Límits d'una resposta ràpida, per idioma: l'API, el paquet de contingut i el backoffice (ADR-084). */
export const QUICK_REPLY_TITLE_MAX = 80;
export const QUICK_REPLY_BODY_MAX = 2000;

/**
 * Resposta ràpida (ADR-084). Les compartides es tradueixen (`{ ca, es?, en? }`); les pròpies només
 * tenen `ca`, que fa de text únic. Al xat s'insereix el text en l'idioma del pacient.
 */
export interface QuickReplyView {
  id: string;
  title: I18nText;
  body: I18nText;
  /** Compartida per tot l'equip (si no, és pròpia). */
  shared: boolean;
}

// Esdeveniments del socket

export interface MessageStatusEvent {
  conversationId: string;
  ids: string[];
  deliveredAt?: string;
  readAt?: string;
}

export interface TypingEvent {
  conversationId: string;
  user: { id: string; fullName: string };
  typing: boolean;
}

export interface ConversationUpdatedEvent {
  conversationId: string;
}

/** Text curt per a la llista de converses. */
export function messagePreview(
  message: Pick<ChatMessageView, 'kind' | 'body' | 'attachment' | 'exercise' | 'link'>,
): string {
  switch (message.kind) {
    case 'ATTACHMENT':
      return message.attachment?.kind === 'VIDEO' ? '🎬 Vídeo' : '📷 Foto';
    case 'EXERCISE_CARD':
      return `Exercici: ${message.exercise?.title ?? ''}`.trim();
    case 'LINK':
      return `Enllaç: ${message.link?.title ?? ''}`.trim();
    default:
      return (message.body ?? '').slice(0, 120);
  }
}
