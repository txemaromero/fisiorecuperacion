/** Missatge mínim per calcular els temps de resposta del xat. */
export interface ChatPoint {
  conversationId: string;
  fromStaff: boolean;
  /** Null per a les respostes automàtiques i els missatges del sistema. */
  senderId: string | null;
  kind: string;
  sentAt: Date;
}

export interface ChatResponseStats {
  /** Minuts de cada primera resposta dins del període. */
  responseMinutes: number[];
  /** Esperes encara obertes al final del període. */
  waiting: number;
}

/**
 * Temps de primera resposta (ADR-064): cada espera comença amb el primer missatge del pacient sense
 * resposta i s'acaba amb el primer missatge d'un professional (la resposta automàtica i els missatges
 * del sistema no compten). Es compten les respostes que cauen dins de [from, to). Els missatges han
 * d'arribar ordenats per conversa i data.
 */
export function chatResponseStats(
  messages: readonly ChatPoint[],
  from: Date,
  to: Date,
): ChatResponseStats {
  const responseMinutes: number[] = [];
  let waiting = 0;
  let conversation: string | null = null;
  let waitStart: Date | null = null;
  const close = () => {
    if (waitStart && waitStart < to) waiting++;
  };
  for (const message of messages) {
    if (message.sentAt >= to) continue;
    if (message.conversationId !== conversation) {
      close();
      conversation = message.conversationId;
      waitStart = null;
    }
    if (!message.fromStaff) {
      if (message.kind !== 'SYSTEM') waitStart ??= message.sentAt;
      continue;
    }
    if (message.senderId === null || !waitStart) continue;
    if (message.sentAt >= from) {
      responseMinutes.push((message.sentAt.getTime() - waitStart.getTime()) / 60_000);
    }
    waitStart = null;
  }
  close();
  return { responseMinutes, waiting };
}
