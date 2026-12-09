/**
 * Tele-consultes de demostració (Fase 5), amb dates relatives al dia del seed: cada execució les torna
 * a crear. Els textos lliures i l'enllaç es desen xifrats, com a l'API (ADR-041). L'enllaç de Meet és
 * d'exemple. Contingut de demostració — pendent de validació professional.
 */
import type { DataCipher } from '../src/crypto/data-cipher.service';
import type { PrismaClient } from '../src/generated/prisma/client';
import { addLocalDays, atLocal, localDateOf } from '../src/plans/local-time';
import { seedId } from './seed-catalog';

export async function seedTeleconsultations(
  prisma: PrismaClient,
  cipher: DataCipher,
  users: { anna: string; pau: string; fisio1: string },
  now = new Date(),
): Promise<number> {
  const today = localDateOf(now);
  const ids = ['anna-next', 'anna-done', 'pau-request'].map((key) => seedId(`tele:${key}`));
  await prisma.teleconsultation.deleteMany({ where: { id: { in: ids } } });

  await prisma.teleconsultation.create({
    data: {
      id: ids[0],
      patientId: users.anna,
      physioId: users.fisio1,
      requestedById: users.anna,
      origin: 'PATIENT',
      reasonEnc: cipher.encrypt(
        'Quiero revisar cómo hago el deslizamiento del talón: todavía me cuesta doblar la rodilla.',
      ),
      preferredSlots: [{ date: addLocalDays(today, 1), period: 'AFTERNOON' }],
      status: 'SCHEDULED',
      scheduledAt: atLocal(addLocalDays(today, 1), '17:00'),
      durationMinutes: 30,
      provider: 'MEET',
      meetingUrlEnc: cipher.encrypt('https://meet.google.com/abc-defg-hij'),
    },
  });
  const pastDay = addLocalDays(today, -12);
  await prisma.teleconsultation.create({
    data: {
      id: ids[1],
      patientId: users.anna,
      physioId: users.fisio1,
      requestedById: users.fisio1,
      origin: 'STAFF',
      reasonEnc: cipher.encrypt('Valoración inicial después de la intervención.'),
      preferredSlots: [],
      status: 'COMPLETED',
      scheduledAt: atLocal(pastDay, '10:00'),
      durationMinutes: 45,
      provider: 'ZOOM',
      meetingUrlEnc: cipher.encrypt('https://us02web.zoom.us/j/1234567890'),
      outcomeNotesEnc: cipher.encrypt('Buena movilidad inicial. Empezar la fase 1 del plan.'),
      completedAt: atLocal(pastDay, '10:45'),
    },
  });
  await prisma.teleconsultation.create({
    data: {
      id: ids[2],
      patientId: users.pau,
      physioId: users.fisio1,
      requestedById: users.pau,
      origin: 'PATIENT',
      reasonEnc: cipher.encrypt('Quiero saber si ya puedo volver a correr.'),
      preferredSlots: [
        { date: addLocalDays(today, 2), period: 'MORNING' },
        { date: addLocalDays(today, 3), period: 'AFTERNOON' },
      ],
    },
  });
  return ids.length;
}
