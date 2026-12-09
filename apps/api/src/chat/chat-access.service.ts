import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiErrorCode } from '@e-rehab/shared';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException } from '../common/api-exception';
import { type Conversation, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Com participa qui fa la petició: el pacient, el seu tutor (només lectura) o un professional. */
export type ChatSide = 'PATIENT' | 'GUARDIAN' | 'STAFF';

export interface ChatAccess {
  conversation: Conversation;
  side: ChatSide;
}

export const conversationNotFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Conversa no trobada',
    es: 'Conversación no encontrada',
    en: 'Conversation not found',
  });

/**
 * Qui veu una conversa (ADR-037): el pacient, el tutor del menor (només lectura), el fisioterapeuta
 * assignat ara i l'administració (l'«equip de Fisiorecuperación» quan no n'hi ha cap d'assignat). La regla dels
 * professionals és la de la resta de dades del pacient (`PatientAccessService`): 404 si no hi té accés.
 */
@Injectable()
export class ChatAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly patients: PatientAccessService,
  ) {}

  /**
   * La conversa del pacient (es crea la primera vegada). Si dues peticions la creen alhora (p. ex., el
   * socket i la pantalla en obrir l'app), la segona topa amb la clau única i llegeix la de la primera.
   */
  async conversationFor(patientId: string): Promise<Conversation> {
    try {
      return await this.prisma.conversation.upsert({
        where: { patientId },
        update: {},
        create: { patientId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.prisma.conversation.findUniqueOrThrow({ where: { patientId } });
      }
      throw error;
    }
  }

  async resolve(actor: AuthPrincipal, conversationId: string): Promise<ChatAccess> {
    if (!UUID.test(conversationId)) throw conversationNotFound();
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      include: { patient: { include: { patientProfile: { select: { guardianUserId: true } } } } },
    });
    if (!conversation) throw conversationNotFound();
    const { patient, ...plain } = conversation;

    if (actor.role === 'PATIENT' && patient.id === actor.id)
      return { conversation: plain, side: 'PATIENT' };
    if (actor.role === 'GUARDIAN' && patient.patientProfile?.guardianUserId === actor.id) {
      return { conversation: plain, side: 'GUARDIAN' };
    }
    if (actor.role === 'PHYSIO' || actor.role === 'ADMIN') {
      await this.patients.assertCanAccess(actor, patient.id).catch(() => {
        throw conversationNotFound();
      });
      return { conversation: plain, side: 'STAFF' };
    }
    throw conversationNotFound();
  }

  /** Fisioterapeuta assignat ara al pacient (o null: l'atén l'equip). */
  async physioOf(
    patientId: string,
  ): Promise<{ id: string; fullName: string; email: string } | null> {
    const assignment = await this.prisma.physioAssignment.findFirst({
      where: { patientId, endedAt: null },
      include: { physio: { select: { id: true, fullName: true, email: true } } },
    });
    return assignment?.physio ?? null;
  }
}
