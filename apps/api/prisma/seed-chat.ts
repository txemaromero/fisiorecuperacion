/**
 * Xat de demostració (Fase 4): respostes ràpides compartides i converses d'Anna i de Nil amb dates
 * relatives al dia del seed. Cada execució les torna a crear. Els cossos es desen xifrats, com a l'API
 * (ADR-038). Contingut de demostració — pendent de validació professional.
 */
import { createHash } from 'node:crypto';
import type { I18nText } from '@e-rehab/shared';
import type { PrismaClient } from '../src/generated/prisma/client';
import type { DataCipher } from '../src/crypto/data-cipher.service';
import { addLocalDays, atLocal, localDateOf } from '../src/plans/local-time';
import { seedId } from './seed-catalog';

/** Respostes ràpides compartides, en els tres idiomes (ADR-084): al xat surt la de l'idioma del pacient. */
export const QUICK_REPLIES: readonly {
  key: string;
  title: Required<I18nText>;
  body: Required<I18nText>;
}[] = [
  {
    key: 'welcome',
    title: { ca: 'Benvinguda', es: 'Bienvenida', en: 'Welcome' },
    body: {
      ca: 'Hola! Sóc el teu fisioterapeuta. Explica’m com et trobes i en què et puc ajudar.',
      es: '¡Hola! Soy tu fisioterapeuta. Cuéntame cómo te encuentras y en qué puedo ayudarte.',
      en: 'Hello! I’m your physiotherapist. Tell me how you are feeling and how I can help you.',
    },
  },
  {
    key: 'ice',
    title: {
      ca: 'Gel després de la sessió',
      es: 'Hielo después de la sesión',
      en: 'Ice after the session',
    },
    body: {
      ca: 'Després de la sessió, posa’t gel 15 minuts a la zona, amb una tovallola entre el gel i la pell.',
      es: 'Después de la sesión, ponte hielo 15 minutos en la zona, con una toalla entre el hielo y la piel.',
      en: 'After the session, put ice on the area for 15 minutes, with a towel between the ice and your skin.',
    },
  },
  {
    key: 'pain',
    title: {
      ca: 'Dolor durant un exercici',
      es: 'Dolor durante un ejercicio',
      en: 'Pain during an exercise',
    },
    body: {
      ca: 'Si un exercici et fa mal (més de 4 sobre 10), atura’t, descansa i prova’l amb menys recorregut. Si continua, explica-m’ho.',
      es: 'Si un ejercicio te duele (más de 4 sobre 10), para, descansa y pruébalo con menos recorrido. Si continúa, cuéntamelo.',
      en: 'If an exercise hurts (more than 4 out of 10), stop, rest and try it with a smaller range of movement. If it keeps hurting, tell me.',
    },
  },
  {
    key: 'visit',
    title: { ca: 'Visita presencial', es: 'Visita presencial', en: 'In-person visit' },
    body: {
      ca: 'Per valorar-ho bé, et recomano una visita presencial. Et trucarem per concretar-la.',
      es: 'Para valorarlo bien, te recomiendo una visita presencial. Te llamaremos para concretarla.',
      en: 'To assess it properly, I recommend an in-person visit. We will call you to arrange it.',
    },
  },
];

interface SeedMessage {
  key: string;
  /** Dies respecte d'avui i hora local; o hores enrere respecte d'ara. */
  at: { day: number; time: string } | { hoursAgo: number };
  from: 'patient' | 'physio';
  body: string;
  exerciseKey?: string;
  /** El missatge parla de la sessió del pla d'aquell dia. */
  sessionDay?: number;
  read: boolean;
}

/** UUID estable per a un missatge (perquè l'id el genera el client a l'API). */
function messageId(key: string): string {
  const hex = createHash('sha256').update(`e-rehab:seed:message:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function seedChat(
  prisma: PrismaClient,
  cipher: DataCipher,
  users: { anna: string; nil: string; fisio1: string; fisio2: string },
  now = new Date(),
): Promise<{ quickReplies: number; messages: number }> {
  for (const reply of QUICK_REPLIES) {
    const id = seedId(`quick-reply:${reply.key}`);
    await prisma.quickReply.upsert({
      where: { id },
      update: { title: { ...reply.title }, body: { ...reply.body } },
      create: { id, title: { ...reply.title }, body: { ...reply.body } },
    });
  }

  const today = localDateOf(now);
  const conversations: { patientId: string; physioId: string; messages: SeedMessage[] }[] = [
    {
      patientId: users.anna,
      physioId: users.fisio1,
      messages: [
        {
          key: 'anna-ice',
          at: { day: -8, time: '18:40' },
          from: 'patient',
          body: '¿Cuántas veces al día tengo que ponerme hielo?',
          read: true,
        },
        {
          key: 'anna-ice-reply',
          at: { day: -8, time: '19:05' },
          from: 'physio',
          body: '¡Hola, Anna! Después de cada sesión, 15 minutos, con una toalla entre el hielo y la piel.',
          read: true,
        },
        {
          key: 'anna-pain',
          at: { day: -2, time: '18:50' },
          from: 'patient',
          body: 'Hoy me ha dolido al doblar la rodilla, sobre todo en el deslizamiento del talón.',
          sessionDay: -2,
          read: true,
        },
        {
          key: 'anna-pain-card',
          at: { day: -2, time: '19:30' },
          from: 'physio',
          body: 'Prueba este con menos recorrido y sin forzar. Si vuelve a dolerte, para.',
          exerciseKey: 'heel-slide',
          read: true,
        },
        {
          // Sense resposta: el semàfor del backoffice surt en ambre.
          key: 'anna-swelling',
          at: { hoursAgo: 26 },
          from: 'patient',
          body: 'Tengo la rodilla un poco hinchada después de la sesión. ¿Es normal?',
          read: false,
        },
      ],
    },
    {
      patientId: users.nil,
      physioId: users.fisio2,
      messages: [
        {
          // Resposta fora del SLA (73 h): les mètriques del seed no surten totes dins del termini.
          key: 'nil-swelling',
          at: { day: -12, time: '10:00' },
          from: 'patient',
          body: '¿Puedo hacer los ejercicios si el tobillo todavía está un poco hinchado?',
          read: true,
        },
        {
          key: 'nil-swelling-reply',
          at: { day: -9, time: '11:00' },
          from: 'physio',
          body: 'Sí, pero con menos repeticiones, y ponlo en alto al terminar.',
          read: true,
        },
        {
          key: 'nil-stairs',
          at: { day: -1, time: '18:00' },
          from: 'patient',
          body: 'He hecho los ejercicios, pero me duele el tobillo al bajar escaleras.',
          read: true,
        },
        {
          key: 'nil-stairs-reply',
          at: { day: -1, time: '18:30' },
          from: 'physio',
          body: '¡Muy bien, Nil! Baja las escaleras despacio y agárrate a la barandilla. Mañana lo hablamos.',
          read: true,
        },
      ],
    },
  ];

  let messages = 0;
  for (const conversation of conversations) {
    const existing = await prisma.conversation.findUnique({
      where: { patientId: conversation.patientId },
    });
    if (existing) await prisma.conversation.delete({ where: { id: existing.id } });
    const created = await prisma.conversation.create({
      data: { patientId: conversation.patientId },
    });

    let waiting: { at: Date; id: string } | null = null;
    let last: Date | null = null;
    for (const message of conversation.messages) {
      const sentAt =
        'hoursAgo' in message.at
          ? new Date(now.getTime() - message.at.hoursAgo * 3_600_000)
          : atLocal(addLocalDays(today, message.at.day), message.at.time);
      const session =
        message.sessionDay === undefined
          ? null
          : await prisma.scheduledSession.findFirst({
              where: {
                patientId: conversation.patientId,
                scheduledAt: {
                  gte: atLocal(addLocalDays(today, message.sessionDay), '00:00'),
                  lt: atLocal(addLocalDays(today, message.sessionDay + 1), '00:00'),
                },
              },
            });
      const id = messageId(message.key);
      const fromStaff = message.from === 'physio';
      await prisma.message.create({
        data: {
          id,
          conversationId: created.id,
          senderId: fromStaff ? conversation.physioId : conversation.patientId,
          fromStaff,
          kind: message.exerciseKey ? 'EXERCISE_CARD' : 'TEXT',
          bodyEnc: cipher.encrypt(message.body),
          exerciseId: message.exerciseKey ? seedId(`exercise:${message.exerciseKey}`) : null,
          sessionId: session?.id ?? null,
          sentAt,
          deliveredAt: sentAt,
          readAt: message.read ? new Date(sentAt.getTime() + 10 * 60_000) : null,
        },
      });
      messages++;
      last = sentAt;
      if (fromStaff) waiting = null;
      else waiting ??= { at: sentAt, id };
    }
    await prisma.conversation.update({
      where: { id: created.id },
      data: {
        lastMessageAt: last,
        waitingSince: waiting?.at ?? null,
        waitingMessageId: waiting?.id ?? null,
      },
    });
  }
  return { quickReplies: QUICK_REPLIES.length, messages };
}
