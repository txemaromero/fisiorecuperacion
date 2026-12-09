import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { CHAT_NAMESPACE, ChatEvent, type TypingEvent } from '@e-rehab/shared';
import type { Namespace, Socket } from 'socket.io';
import type { AuthPrincipal } from '../auth/auth.types';
import { RevokedAccessService } from '../auth/revoked-access.service';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChatAccessService } from './chat-access.service';
import { ADMINS_ROOM, ChatRealtime, conversationRoom, userRoom } from './chat-realtime.service';
import { ChatService } from './chat.service';

interface SocketUser extends AuthPrincipal {
  fullName: string;
}

/**
 * Dades del socket. L'adaptador de PostgreSQL les envia a les altres instàncies (`fetchSockets`, en
 * msgpack): només hi poden anar dades serialitzables (el temporitzador de la caducitat, no).
 */
interface SocketData {
  user?: SocketUser;
}

type ChatSocket = Socket & { data: SocketData };

function bearerOf(socket: Socket): string | null {
  const auth = socket.handshake.auth as { token?: unknown } | undefined;
  if (typeof auth?.token === 'string' && auth.token) return auth.token;
  const [scheme, token] = (socket.handshake.headers.authorization ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/** Segons que falten perquè caduqui un JWT (camp `exp`), sense tornar-lo a verificar. */
function secondsLeft(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as {
      exp?: number;
    };
    return payload.exp ? payload.exp - Date.now() / 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * Socket.IO del xat (ADR-036). S'autentica en connectar-se amb l'access token; quan caduca, es
 * desconnecta i el client es torna a connectar amb un de nou. Cada usuari és a la seva sala
 * (`user:<id>`), l'administració a `staff:admins` i, en obrir una conversa, a `conversation:<id>`.
 * El servidor només empeny canvis: els missatges s'envien per REST.
 */
@WebSocketGateway({ namespace: CHAT_NAMESPACE })
export class ChatGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);
  /** Temporitzador de la caducitat del token de cada socket (fora de `socket.data`). */
  private readonly expiries = new WeakMap<ChatSocket, NodeJS.Timeout>();

  constructor(
    private readonly tokens: TokenService,
    private readonly realtime: ChatRealtime,
    private readonly access: ChatAccessService,
    private readonly chat: ChatService,
    private readonly prisma: PrismaService,
    private readonly revoked: RevokedAccessService,
  ) {}

  afterInit(server: Namespace): void {
    this.realtime.attach(server);
    // Compte bloquejat, suprimit o amb un rol nou: fora del xat a l'instant (ADR-066).
    this.revoked.onRevoke((userId) => this.realtime.disconnectUser(userId));
  }

  async handleConnection(socket: ChatSocket): Promise<void> {
    const token = bearerOf(socket);
    let principal: AuthPrincipal;
    try {
      if (!token) throw new Error('sense token');
      principal = this.tokens.verifyAccess(token);
      if (this.revoked.isRevoked(principal.id, principal.issuedAt)) throw new Error('revocat');
    } catch {
      socket.disconnect(true);
      return;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: principal.id },
      select: { fullName: true, status: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      socket.disconnect(true);
      return;
    }
    socket.data.user = { ...principal, fullName: user.fullName };
    await socket.join(userRoom(principal.id));
    if (principal.role === 'ADMIN') await socket.join(ADMINS_ROOM);
    // En caducar el token, fora: el client es reconnecta amb un token renovat.
    this.expiries.set(
      socket,
      setTimeout(() => socket.disconnect(true), Math.max(0, secondsLeft(token!) * 1000)),
    );

    if (principal.role === 'PATIENT') {
      const conversation = await this.access.conversationFor(principal.id);
      await socket.join(conversationRoom(conversation.id));
      await this.chat.deliverPending(conversation.id, 'PATIENT');
    }
  }

  handleDisconnect(socket: ChatSocket): void {
    clearTimeout(this.expiries.get(socket));
    this.expiries.delete(socket);
  }

  /** Obrir una conversa: només si s'hi té accés (la mateixa regla que l'API REST). */
  @SubscribeMessage(ChatEvent.JOIN)
  async join(
    @ConnectedSocket() socket: ChatSocket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<{ ok: boolean }> {
    const user = socket.data.user;
    if (!user || typeof body?.conversationId !== 'string') return { ok: false };
    try {
      const { side } = await this.access.resolve(user, body.conversationId);
      await socket.join(conversationRoom(body.conversationId));
      if (side === 'STAFF') await this.chat.deliverPending(body.conversationId, 'STAFF');
      return { ok: true };
    } catch (error) {
      this.logger.debug(`join rebutjat: ${(error as Error).message}`);
      return { ok: false };
    }
  }

  @SubscribeMessage(ChatEvent.LEAVE)
  async leave(
    @ConnectedSocket() socket: ChatSocket,
    @MessageBody() body: { conversationId?: string },
  ): Promise<{ ok: boolean }> {
    if (typeof body?.conversationId === 'string') {
      await socket.leave(conversationRoom(body.conversationId));
    }
    return { ok: true };
  }

  /** "Està escrivint…": només a qui és a la conversa, i el tutor (només lectura) no escriu. */
  @SubscribeMessage(ChatEvent.TYPING)
  typing(
    @ConnectedSocket() socket: ChatSocket,
    @MessageBody() body: { conversationId?: string; typing?: boolean },
  ): void {
    const user = socket.data.user;
    if (!user || user.role === 'GUARDIAN' || typeof body?.conversationId !== 'string') return;
    const room = conversationRoom(body.conversationId);
    if (!socket.rooms.has(room)) return;
    const event: TypingEvent = {
      conversationId: body.conversationId,
      user: { id: user.id, fullName: user.fullName },
      typing: body.typing === true,
    };
    socket.to(room).emit(ChatEvent.TYPING, event);
  }
}
