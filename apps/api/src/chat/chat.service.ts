import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  autoReply,
  type Locale,
  ChatEvent,
  type ChatMessageView,
  type ConversationUpdatedEvent,
  type ConversationView,
  type MediaKind,
  type MediaUploadResponse,
  type MessagesPage,
  type MessageStatusEvent,
  messagePreview,
  type SendMessageResult,
} from '@e-rehab/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException, type ErrorText } from '../common/api-exception';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import { DataCipher } from '../crypto/data-cipher.service';
import type { Conversation, Prisma } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import { localDateOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../storage/media.service';
import { PushMessages } from '../push/push-messages';
import { PushService } from '../push/push.service';
import { StorageService } from '../storage/storage.service';
import { closedSince, isOpen } from './business-hours';
import { ChatAccessService, type ChatSide } from './chat-access.service';
import { ChatRealtime } from './chat-realtime.service';
import { ChatSettingsService } from './chat-settings.service';
import type { SendMessageDto } from './dto/chat.dto';

const PAGE = 50;

const messageInclude = {
  sender: { select: { id: true, fullName: true, role: true } },
  attachment: true,
  exercise: { include: { thumbnailAsset: true } },
  session: { include: { planPhase: { include: { treatment: true } }, feedback: true } },
} satisfies Prisma.MessageInclude;

type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

const badRequest = (message: ErrorText, details?: Record<string, unknown>) =>
  new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, message, details);

/**
 * Xat (RF-09, ADR-036 a ADR-040). Els missatges s'envien per REST (idempotents) i el socket només
 * n'empeny els canvis. Els cossos es desen xifrats. Les lectures i escriptures dels professionals
 * queden auditades.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ChatAccessService,
    private readonly patients: PatientAccessService,
    private readonly settings: ChatSettingsService,
    private readonly realtime: ChatRealtime,
    private readonly cipher: DataCipher,
    private readonly storage: StorageService,
    private readonly media: MediaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly push: PushService,
  ) {}

  // ---------------------------------------------------------------------------
  // Vistes
  // ---------------------------------------------------------------------------

  /**
   * Els textos del catàleg (títol de l'exercici, nom del tractament) van en l'idioma del pacient: el de
   * la conversa, com les respostes ràpides i l'automàtica (ADR-052, ADR-084). Així el missatge que arriba
   * pel socket i el que es torna a carregar diuen el mateix a tots dos costats.
   */
  async messageView(row: MessageRow, locale: Locale): Promise<ChatMessageView> {
    const attachment = row.attachment?.status === 'READY' ? row.attachment : null;
    const thumbnail =
      row.exercise?.thumbnailAsset?.status === 'READY' ? row.exercise.thumbnailAsset : null;
    return {
      id: row.id,
      conversationId: row.conversationId,
      kind: row.kind,
      body: row.bodyEnc ? this.cipher.decrypt(row.bodyEnc) : null,
      sender: row.sender,
      fromStaff: row.fromStaff,
      sentAt: row.sentAt.toISOString(),
      deliveredAt: row.deliveredAt?.toISOString() ?? null,
      readAt: row.readAt?.toISOString() ?? null,
      attachment: attachment
        ? {
            id: attachment.id,
            kind: attachment.kind as MediaKind,
            mimeType: attachment.mimeType,
            url: await this.storage.readUrl(attachment.key),
          }
        : null,
      exercise: row.exercise
        ? {
            id: row.exercise.id,
            title: resolveText(row.exercise.title, locale),
            thumbnailUrl: thumbnail ? await this.storage.readUrl(thumbnail.key) : null,
          }
        : null,
      link: row.linkUrl ? { url: row.linkUrl, title: row.linkTitle ?? row.linkUrl } : null,
      session: row.session
        ? {
            id: row.session.id,
            localDate: localDateOf(row.session.scheduledAt),
            treatmentName: resolveText(row.session.planPhase.treatment.name, locale),
            rating: row.session.feedback?.rating ?? null,
          }
        : null,
    };
  }

  /** No llegits per a un costat: el pacient llegeix els de l'equip i l'equip els del pacient. */
  private unreadFilter(conversationId: string, side: ChatSide): Prisma.MessageWhereInput {
    return { conversationId, readAt: null, fromStaff: side !== 'STAFF' };
  }

  async conversationView(conversation: Conversation, side: ChatSide): Promise<ConversationView> {
    const [patient, physio, unread, last] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: conversation.patientId },
        select: { id: true, fullName: true, locale: true },
      }),
      this.access.physioOf(conversation.patientId),
      side === 'GUARDIAN'
        ? Promise.resolve(0)
        : this.prisma.message.count({ where: this.unreadFilter(conversation.id, side) }),
      this.prisma.message.findFirst({
        where: { conversationId: conversation.id },
        orderBy: { sentAt: 'desc' },
        include: { attachment: true, exercise: true },
      }),
    ]);
    return {
      id: conversation.id,
      patient,
      physio: physio ? { id: physio.id, fullName: physio.fullName } : null,
      unread,
      lastMessage: last
        ? {
            preview: messagePreview({
              kind: last.kind,
              body: last.bodyEnc ? this.cipher.decrypt(last.bodyEnc) : null,
              attachment: last.attachment
                ? { id: '', kind: last.attachment.kind as MediaKind, mimeType: '', url: '' }
                : null,
              exercise: last.exercise
                ? {
                    id: '',
                    title: resolveText(last.exercise.title, patient.locale),
                    thumbnailUrl: null,
                  }
                : null,
              link: last.linkUrl ? { url: last.linkUrl, title: last.linkTitle ?? '' } : null,
            }),
            sentAt: last.sentAt.toISOString(),
            fromStaff: last.fromStaff,
          }
        : null,
      waitingSince: conversation.waitingSince?.toISOString() ?? null,
      readOnly: side === 'GUARDIAN',
    };
  }

  // ---------------------------------------------------------------------------
  // Converses
  // ---------------------------------------------------------------------------

  async mine(patient: AuthPrincipal): Promise<ConversationView> {
    return this.conversationView(await this.access.conversationFor(patient.id), 'PATIENT');
  }

  /** Converses dels menors d'un tutor (només lectura, RF-LEG-2). */
  async wards(guardian: AuthPrincipal): Promise<ConversationView[]> {
    const wards = await this.prisma.patientProfile.findMany({
      where: { guardianUserId: guardian.id },
      select: { userId: true },
    });
    return Promise.all(
      wards.map(async ({ userId }) =>
        this.conversationView(await this.access.conversationFor(userId), 'GUARDIAN'),
      ),
    );
  }

  /** Converses dels pacients visibles per al professional, primer les que esperen resposta. */
  async staffList(actor: AuthPrincipal, ctx: RequestContext): Promise<ConversationView[]> {
    const conversations = await this.prisma.conversation.findMany({
      where: { lastMessageAt: { not: null }, patient: this.patients.visiblePatients(actor) },
      orderBy: [{ waitingSince: { sort: 'asc', nulls: 'last' } }, { lastMessageAt: 'desc' }],
      take: 200,
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'chat.list',
      entity: 'Conversation',
      ip: ctx.ip,
      metadata: { count: conversations.length },
    });
    return Promise.all(conversations.map((c) => this.conversationView(c, 'STAFF')));
  }

  async staffConversationFor(actor: AuthPrincipal, patientId: string): Promise<ConversationView> {
    await this.patients.assertCanAccess(actor, patientId);
    return this.conversationView(await this.access.conversationFor(patientId), 'STAFF');
  }

  async conversation(actor: AuthPrincipal, conversationId: string): Promise<ConversationView> {
    const { conversation, side } = await this.access.resolve(actor, conversationId);
    return this.conversationView(conversation, side);
  }

  // ---------------------------------------------------------------------------
  // Missatges
  // ---------------------------------------------------------------------------

  async messages(
    actor: AuthPrincipal,
    conversationId: string,
    before: string | undefined,
    ctx: RequestContext,
  ): Promise<MessagesPage> {
    const { conversation, side } = await this.access.resolve(actor, conversationId);
    // Abans de llegir: el que s'obre ja queda lliurat (i la resposta ho reflecteix).
    if (side !== 'GUARDIAN') await this.deliverPending(conversation.id, side);
    const rows = await this.prisma.message.findMany({
      where: { conversationId, ...(before && { sentAt: { lt: new Date(before) } }) },
      include: messageInclude,
      orderBy: { sentAt: 'desc' },
      take: PAGE + 1,
    });
    const page = rows.slice(0, PAGE).reverse();
    const locale = await this.patientLocale(conversation);
    if (side !== 'PATIENT') {
      await this.audit.record({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'chat.read',
        entity: 'Conversation',
        entityId: conversation.id,
        subjectUserId: conversation.patientId,
        ip: ctx.ip,
      });
    }
    return {
      messages: await Promise.all(page.map((row) => this.messageView(row, locale))),
      hasMore: rows.length > PAGE,
    };
  }

  /** Marca com a lliurats els missatges de l'altre costat (s'han obert o rebut). */
  async deliverPending(conversationId: string, side: Exclude<ChatSide, 'GUARDIAN'>): Promise<void> {
    const pending = await this.prisma.message.findMany({
      where: { conversationId, deliveredAt: null, fromStaff: side !== 'STAFF' },
      select: { id: true },
    });
    if (pending.length === 0) return;
    const deliveredAt = this.clock.now();
    const ids = pending.map((m) => m.id);
    await this.prisma.message.updateMany({ where: { id: { in: ids } }, data: { deliveredAt } });
    this.realtime.toConversation(conversationId, ChatEvent.MESSAGE_STATUS, {
      conversationId,
      ids,
      deliveredAt: deliveredAt.toISOString(),
    } satisfies MessageStatusEvent);
  }

  async markRead(actor: AuthPrincipal, conversationId: string): Promise<{ read: number }> {
    const { conversation, side } = await this.access.resolve(actor, conversationId);
    if (side === 'GUARDIAN') return { read: 0 };
    const unread = await this.prisma.message.findMany({
      where: this.unreadFilter(conversationId, side),
      select: { id: true, deliveredAt: true },
    });
    if (unread.length === 0) return { read: 0 };
    const now = this.clock.now();
    const ids = unread.map((m) => m.id);
    await this.prisma.$transaction([
      this.prisma.message.updateMany({
        where: { id: { in: ids }, deliveredAt: null },
        data: { deliveredAt: now },
      }),
      this.prisma.message.updateMany({ where: { id: { in: ids } }, data: { readAt: now } }),
    ]);
    this.realtime.toConversation(conversationId, ChatEvent.MESSAGE_STATUS, {
      conversationId,
      ids,
      deliveredAt: now.toISOString(),
      readAt: now.toISOString(),
    } satisfies MessageStatusEvent);
    await this.notifyUpdated(conversation);
    return { read: ids.length };
  }

  async send(
    actor: AuthPrincipal,
    conversationId: string,
    dto: SendMessageDto,
    ctx: RequestContext,
  ): Promise<SendMessageResult> {
    const { conversation, side } = await this.access.resolve(actor, conversationId);
    if (side === 'GUARDIAN') {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.CHAT_READ_ONLY, {
        ca: 'Com a tutor pots llegir el xat, però no escriure-hi',
        es: 'Como tutor puedes leer el chat, pero no escribir en él',
        en: 'As a guardian you can read the chat, but not write in it',
      });
    }

    // Idempotència: el mateix id del mateix remitent retorna el missatge ja desat.
    const existing = await this.prisma.message.findUnique({
      where: { id: dto.id },
      include: messageInclude,
    });
    if (existing) {
      if (existing.conversationId !== conversationId || existing.senderId !== actor.id) {
        throw new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, {
          ca: 'Aquest id ja existeix',
          es: 'Este id ya existe',
          en: 'This ID already exists',
        });
      }
      return {
        message: await this.messageView(existing, await this.patientLocale(conversation)),
        autoReply: null,
      };
    }

    const fromStaff = side === 'STAFF';
    const data = await this.validate(actor, conversation, fromStaff, dto);
    const now = this.clock.now();
    const physio = await this.access.physioOf(conversation.patientId);
    // Presència de totes les instàncies de l'API (ADR-085).
    const recipientOnline = await (fromStaff
      ? this.realtime.isOnline(conversation.patientId)
      : physio
        ? this.realtime.isOnline(physio.id)
        : this.realtime.anyAdminOnline());

    const created = await this.prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          id: dto.id,
          conversationId,
          senderId: actor.id,
          fromStaff,
          sentAt: now,
          deliveredAt: recipientOnline ? now : null,
          ...data,
        },
        include: messageInclude,
      });
      if (fromStaff) {
        // Resposta d'un professional: deixa d'esperar i es resol l'alerta de SLA, si n'hi havia.
        if (conversation.waitingMessageId) {
          await tx.alert.updateMany({
            where: { type: 'SLA_BREACH', sourceId: conversation.waitingMessageId, status: 'OPEN' },
            data: {
              status: 'RESOLVED',
              resolvedAt: now,
              resolvedById: actor.id,
              resolutionAction: 'CHAT',
              resolutionNote: 'Resposta pel xat',
            },
          });
        }
        await tx.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: now, waitingSince: null, waitingMessageId: null },
        });
      } else {
        await tx.conversation.update({
          where: { id: conversationId },
          data: {
            lastMessageAt: now,
            ...(!conversation.waitingSince && { waitingSince: now, waitingMessageId: dto.id }),
          },
        });
      }
      return message;
    });

    const autoReply = fromStaff ? null : await this.autoReply(conversation, now);
    if (fromStaff) {
      await this.audit.record({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'chat.send',
        entity: 'Message',
        entityId: created.id,
        subjectUserId: conversation.patientId,
        ip: ctx.ip,
        metadata: { kind: created.kind },
      });
    }

    const message = await this.messageView(created, await this.patientLocale(conversation));
    this.realtime.toConversation(conversationId, ChatEvent.MESSAGE_NEW, message);
    if (autoReply) this.realtime.toConversation(conversationId, ChatEvent.MESSAGE_NEW, autoReply);
    await this.notifyUpdated(conversation, physio?.id);
    // Si el pacient no té la app oberta, un avís push (sense el contingut del missatge, ADR-049).
    if (fromStaff && !recipientOnline) {
      await this.push.notify(conversation.patientId, PushMessages.chatMessage());
    }
    return { message, autoReply };
  }

  /** Camps del missatge segons el tipus, comprovant-ne els requisits. */
  private async validate(
    actor: AuthPrincipal,
    conversation: Conversation,
    fromStaff: boolean,
    dto: SendMessageDto,
  ): Promise<
    Omit<Prisma.MessageUncheckedCreateInput, 'id' | 'conversationId' | 'sentAt' | 'fromStaff'>
  > {
    const body = dto.body?.trim() || null;
    const base = { kind: dto.kind, bodyEnc: body ? this.cipher.encrypt(body) : null };

    let sessionId: string | null = null;
    if (dto.sessionId) {
      const session = await this.prisma.scheduledSession.findFirst({
        where: { id: dto.sessionId, patientId: conversation.patientId },
      });
      if (!session)
        throw badRequest(
          {
            ca: 'La sessió no és d’aquest pacient',
            es: 'La sesión no es de este paciente',
            en: 'The session does not belong to this patient',
          },
          { field: 'sessionId' },
        );
      sessionId = session.id;
    }

    switch (dto.kind) {
      case 'TEXT':
        if (!body)
          throw badRequest(
            { ca: 'El missatge és buit', es: 'El mensaje está vacío', en: 'The message is empty' },
            { field: 'body' },
          );
        return { ...base, sessionId };
      case 'ATTACHMENT': {
        const asset = dto.attachmentId
          ? await this.prisma.mediaAsset.findUnique({ where: { id: dto.attachmentId } })
          : null;
        const ok =
          asset &&
          asset.scope === 'CHAT' &&
          asset.status === 'READY' &&
          asset.uploadedById === actor.id &&
          asset.key.startsWith(`chat/${conversation.id}/`);
        if (!ok)
          throw badRequest(
            {
              ca: 'Cal un adjunt ja pujat a aquesta conversa',
              es: 'Hace falta un adjunto ya subido a esta conversación',
              en: 'An attachment already uploaded to this conversation is required',
            },
            { field: 'attachmentId' },
          );
        return { ...base, attachmentId: asset.id, sessionId };
      }
      case 'EXERCISE_CARD': {
        if (!fromStaff)
          throw badRequest({
            ca: 'Només l’equip pot enviar exercicis',
            es: 'Solo el equipo puede enviar ejercicios',
            en: 'Only the team can send exercises',
          });
        const exercise = dto.exerciseId
          ? await this.prisma.exercise.findFirst({
              where: { id: dto.exerciseId, status: 'PUBLISHED' },
            })
          : null;
        if (!exercise)
          throw badRequest(
            {
              ca: 'Cal un exercici publicat',
              es: 'Hace falta un ejercicio publicado',
              en: 'A published exercise is required',
            },
            { field: 'exerciseId' },
          );
        return { ...base, exerciseId: exercise.id };
      }
      case 'LINK':
        if (!fromStaff)
          throw badRequest({
            ca: 'Només l’equip pot enviar enllaços',
            es: 'Solo el equipo puede enviar enlaces',
            en: 'Only the team can send links',
          });
        if (!dto.linkUrl || !dto.linkTitle?.trim()) {
          throw badRequest(
            {
              ca: 'Cal l’adreça (https) i el títol de l’enllaç',
              es: 'Hacen falta la dirección (https) y el título del enlace',
              en: 'The link needs an address (https) and a title',
            },
            { field: 'linkUrl' },
          );
        }
        return { ...base, linkUrl: dto.linkUrl, linkTitle: dto.linkTitle.trim() };
    }
  }

  /** Fora d'horari, una resposta automàtica per període tancat (ADR-039). */
  private async patientLocale(conversation: Conversation): Promise<Locale> {
    const patient = await this.prisma.user.findUnique({
      where: { id: conversation.patientId },
      select: { locale: true },
    });
    return patient?.locale ?? 'ca';
  }

  private async autoReply(conversation: Conversation, now: Date): Promise<ChatMessageView | null> {
    const settings = await this.settings.get();
    if (isOpen(now, settings)) return null;
    const since = closedSince(now, settings)!;
    const already = await this.prisma.message.count({
      where: { conversationId: conversation.id, kind: 'AUTO_REPLY', sentAt: { gte: since } },
    });
    if (already > 0) return null;
    const sentAt = new Date(now.getTime() + 1);
    const locale = await this.patientLocale(conversation);
    const row = await this.prisma.message.create({
      data: {
        id: randomUUID(),
        conversationId: conversation.id,
        senderId: null,
        fromStaff: true,
        kind: 'AUTO_REPLY',
        // En l'idioma del pacient (ADR-052).
        bodyEnc: this.cipher.encrypt(autoReply(settings, locale)),
        sentAt,
        deliveredAt: sentAt,
      },
      include: messageInclude,
    });
    await this.prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: sentAt },
    });
    return this.messageView(row, locale);
  }

  /** Avisa el pacient, el fisioterapeuta i l'administració que la llista ha canviat. */
  private async notifyUpdated(conversation: Conversation, physioId?: string): Promise<void> {
    const physio = physioId ?? (await this.access.physioOf(conversation.patientId))?.id;
    const payload: ConversationUpdatedEvent = { conversationId: conversation.id };
    this.realtime.toUsers(
      [conversation.patientId, ...(physio ? [physio] : [])],
      ChatEvent.CONVERSATION_UPDATED,
      payload,
      true,
    );
  }

  // ---------------------------------------------------------------------------
  // Adjunts (ADR-040)
  // ---------------------------------------------------------------------------

  async requestAttachment(
    actor: AuthPrincipal,
    conversationId: string,
    input: { kind: MediaKind; mimeType: string; sizeBytes: number },
  ): Promise<MediaUploadResponse> {
    const { side } = await this.access.resolve(actor, conversationId);
    if (side === 'GUARDIAN') {
      throw new ApiException(HttpStatus.FORBIDDEN, ApiErrorCode.CHAT_READ_ONLY, {
        ca: 'Com a tutor pots llegir el xat, però no escriure-hi',
        es: 'Como tutor puedes leer el chat, pero no escribir en él',
        en: 'As a guardian you can read the chat, but not write in it',
      });
    }
    return this.media.requestUpload(actor, input, {
      scope: 'CHAT',
      folder: `chat/${conversationId}`,
    });
  }

  async completeAttachment(
    actor: AuthPrincipal,
    conversationId: string,
    assetId: string,
    ctx: RequestContext,
  ) {
    await this.access.resolve(actor, conversationId);
    return this.media.complete(actor, assetId, ctx);
  }
}
