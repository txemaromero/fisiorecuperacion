import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode, type I18nText, type QuickReplyView } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { ApiException } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { QuickReplyDto, SharedQuickReplyDto } from './dto/chat.dto';
import { cleanI18nText, quickReplyView } from './quick-reply-text';

const asJson = (value: I18nText): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

const notFound = () =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Resposta no trobada',
    es: 'Respuesta no encontrada',
    en: 'Reply not found',
  });

const blank = (field: 'title' | 'body') =>
  new ApiException(
    HttpStatus.BAD_REQUEST,
    ApiErrorCode.VALIDATION_FAILED,
    field === 'title'
      ? {
          ca: 'Cal un títol en català',
          es: 'Hace falta un título en catalán',
          en: 'A title in Catalan is required',
        }
      : {
          ca: 'Cal un text en català',
          es: 'Hace falta un texto en catalán',
          en: 'A text in Catalan is required',
        },
    { fields: [`${field}.ca`] },
  );

/**
 * Respostes ràpides del xat al backoffice (RF-BO-3, ADR-084). Les pròpies són d'un sol text (`{ ca }`)
 * i les gestiona qui les ha escrit. Les compartides són per a tot l'equip, traduïbles, i només les
 * gestiona l'administració; cada canvi queda auditat (és configuració, com l'horari del xat).
 */
@Injectable()
export class QuickRepliesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Les compartides i les pròpies: primer les compartides, i cada grup pel títol en català. */
  async list(actor: AuthPrincipal): Promise<QuickReplyView[]> {
    const replies = await this.prisma.quickReply.findMany({
      where: { OR: [{ ownerId: null }, { ownerId: actor.id }] },
    });
    return replies
      .map(quickReplyView)
      .sort(
        (a, b) => Number(b.shared) - Number(a.shared) || a.title.ca.localeCompare(b.title.ca, 'ca'),
      );
  }

  async createOwn(actor: AuthPrincipal, dto: QuickReplyDto): Promise<QuickReplyView> {
    const { title, body } = this.ownTexts(dto);
    const reply = await this.prisma.quickReply.create({
      data: { ownerId: actor.id, title: asJson(title), body: asJson(body) },
    });
    return quickReplyView(reply);
  }

  /** Només les pròpies (una compartida o la d'una altra persona: 404). */
  async updateOwn(actor: AuthPrincipal, id: string, dto: QuickReplyDto): Promise<QuickReplyView> {
    const reply = await this.prisma.quickReply.findUnique({ where: { id } });
    if (!reply || reply.ownerId !== actor.id) throw notFound();
    const { title, body } = this.ownTexts(dto);
    const updated = await this.prisma.quickReply.update({
      where: { id },
      data: { title: asJson(title), body: asJson(body) },
    });
    return quickReplyView(updated);
  }

  async createShared(
    actor: AuthPrincipal,
    dto: SharedQuickReplyDto,
    ctx: RequestContext,
  ): Promise<QuickReplyView> {
    const { title, body } = this.sharedTexts(dto);
    return this.prisma.$transaction(async (tx) => {
      const reply = await tx.quickReply.create({
        data: { ownerId: null, title: asJson(title), body: asJson(body) },
      });
      await this.record(tx, actor, ctx, 'quickReply.shared.create', reply.id, title, body);
      return quickReplyView(reply);
    });
  }

  /** Només les compartides (una pròpia: 404; es fa servir la ruta de les pròpies). */
  async updateShared(
    actor: AuthPrincipal,
    id: string,
    dto: SharedQuickReplyDto,
    ctx: RequestContext,
  ): Promise<QuickReplyView> {
    const reply = await this.prisma.quickReply.findUnique({ where: { id } });
    if (!reply || reply.ownerId !== null) throw notFound();
    const { title, body } = this.sharedTexts(dto);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.quickReply.update({
        where: { id },
        data: { title: asJson(title), body: asJson(body) },
      });
      await this.record(tx, actor, ctx, 'quickReply.shared.update', id, title, body);
      return quickReplyView(updated);
    });
  }

  /** Cadascú esborra les seves; les compartides, només l'administració (i queda auditat). */
  async delete(actor: AuthPrincipal, id: string, ctx: RequestContext): Promise<void> {
    const reply = await this.prisma.quickReply.findUnique({ where: { id } });
    const own = !!reply && reply.ownerId === actor.id;
    const shared = !!reply && reply.ownerId === null && actor.role === 'ADMIN';
    if (!reply || (!own && !shared)) throw notFound();
    await this.prisma.$transaction(async (tx) => {
      await tx.quickReply.delete({ where: { id } });
      if (shared) {
        const view = quickReplyView(reply);
        await this.record(tx, actor, ctx, 'quickReply.shared.delete', id, view.title, view.body);
      }
    });
  }

  private ownTexts(dto: QuickReplyDto): { title: I18nText; body: I18nText } {
    const title = cleanI18nText({ ca: dto.title });
    const body = cleanI18nText({ ca: dto.body });
    if (!title) throw blank('title');
    if (!body) throw blank('body');
    return { title, body };
  }

  private sharedTexts(dto: SharedQuickReplyDto): { title: I18nText; body: I18nText } {
    const title = cleanI18nText(dto.title);
    const body = cleanI18nText(dto.body);
    if (!title) throw blank('title');
    if (!body) throw blank('body');
    return { title, body };
  }

  /** Sense el text sencer: el títol en català i els idiomes que té. */
  private record(
    tx: Prisma.TransactionClient,
    actor: AuthPrincipal,
    ctx: RequestContext,
    action: string,
    entityId: string,
    title: I18nText,
    body: I18nText,
  ): Promise<void> {
    return this.audit.record(
      {
        actorId: actor.id,
        actorRole: actor.role,
        action,
        entity: 'QuickReply',
        entityId,
        ip: ctx.ip,
        metadata: { title: title.ca, locales: Object.keys(body) },
      },
      tx,
    );
  }
}
