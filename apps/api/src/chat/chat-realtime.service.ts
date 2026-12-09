import { Injectable, Logger } from '@nestjs/common';
import type { Namespace } from 'socket.io';

export const userRoom = (id: string) => `user:${id}`;
export const conversationRoom = (id: string) => `conversation:${id}`;
export const ADMINS_ROOM = 'staff:admins';

/** Temps màxim per saber qui està connectat a les altres instàncies (ADR-085). */
const PRESENCE_TIMEOUT_MS = 1_000;

/**
 * Enllaç entre els serveis i el gateway de Socket.IO (ADR-036): els serveis hi empenyen els
 * esdeveniments i hi pregunten qui està connectat (per saber si un missatge s'ha lliurat). Amb
 * l'adaptador de PostgreSQL (ADR-085), les sales i la presència són de totes les instàncies de l'API.
 */
@Injectable()
export class ChatRealtime {
  private readonly logger = new Logger(ChatRealtime.name);
  private server: Namespace | null = null;

  attach(server: Namespace): void {
    this.server = server;
  }

  /** L'usuari té algun socket obert, en qualsevol instància. */
  isOnline(userId: string): Promise<boolean> {
    return this.anyoneIn(userRoom(userId));
  }

  /** Hi ha algú de l'administració connectat, en qualsevol instància. */
  anyAdminOnline(): Promise<boolean> {
    return this.anyoneIn(ADMINS_ROOM);
  }

  /**
   * Amb una sola instància respon de seguida; amb diverses, pregunta a les altres. Si alguna no respon
   * a temps (una que acaba de caure), compta com a no connectat: el missatge es marcarà com a lliurat
   * quan el destinatari es connecti o obri la conversa (`deliverPending`).
   */
  private async anyoneIn(room: string): Promise<boolean> {
    if (!this.server) return false;
    try {
      const sockets = await this.server.in(room).timeout(PRESENCE_TIMEOUT_MS).fetchSockets();
      return sockets.length > 0;
    } catch (error) {
      this.logger.warn(`Presència sense resposta (${room}): ${(error as Error).message}`);
      return false;
    }
  }

  /** Tanca totes les connexions d'un usuari (compte revocat, ADR-066): en reconnectar-se, es rebutja. */
  disconnectUser(userId: string): void {
    this.server?.in(userRoom(userId)).disconnectSockets(true);
  }

  toConversation(conversationId: string, event: string, payload: unknown): void {
    this.server?.to(conversationRoom(conversationId)).emit(event, payload);
  }

  /** A uns usuaris concrets i, si cal, a tota l'administració. */
  toUsers(userIds: readonly string[], event: string, payload: unknown, admins = false): void {
    if (!this.server) return;
    const rooms = userIds.map(userRoom);
    if (admins) rooms.push(ADMINS_ROOM);
    if (rooms.length) this.server.to(rooms).emit(event, payload);
  }
}
