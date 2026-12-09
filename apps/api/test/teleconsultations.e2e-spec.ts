import ICAL from 'ical.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { TeleconsultationRemindersService } from '../src/teleconsultations/teleconsultation-reminders.service';
import { createUser, mailbox, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Rellotge simulat; hora de Madrid a l'hivern (UTC+1). */
class FakeClock extends Clock {
  current = new Date('2026-11-25T09:00:00Z');
  override now(): Date {
    return new Date(this.current);
  }
  set(local: string): void {
    this.current = new Date(`${local}:00+01:00`);
  }
}

const MEET = 'https://meet.google.com/abc-defg-hij';

describe('Teleconsultations (e2e)', () => {
  let t: TestApp;
  const clock = new FakeClock();
  let physio: User;
  let otherPhysio: User;
  let admin: User;
  let patient: User;

  const http = () => request(t.app.getHttpServer());
  const auth = (user: User) => `Bearer ${tokenFor(t.app, user)}`;
  const as = (user: User) => ({
    get: (url: string) => http().get(url).set('Authorization', auth(user)),
    post: (url: string) => http().post(url).set('Authorization', auth(user)),
  });

  const ask = (slots = [{ date: '2026-11-27', period: 'AFTERNOON' }]) =>
    as(patient)
      .post('/teleconsultations')
      .send({ reason: 'Em fa mal l’espatlla en aixecar el braç', preferredSlots: slots });

  const scheduleBody = (overrides: Record<string, unknown> = {}) => ({
    date: '2026-11-27',
    time: '17:00',
    durationMinutes: 30,
    provider: 'MEET',
    meetingUrl: MEET,
    ...overrides,
  });

  beforeAll(async () => {
    t = await createTestApp((builder) => builder.overrideProvider(Clock).useValue(clock));
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    clock.set('2026-11-25T10:00'); // dimecres
    physio = await createUser(t.app, t.prisma, {
      email: 'fisio@example.test',
      role: 'PHYSIO',
      fullName: 'Marta Fisio',
    });
    otherPhysio = await createUser(t.app, t.prisma, {
      email: 'altre@example.test',
      role: 'PHYSIO',
    });
    admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    patient = await createUser(t.app, t.prisma, {
      email: 'anna@example.test',
      fullName: 'Anna Pacient',
    });
    await t.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
    });
  });

  it('goes from REQUESTED to SCHEDULED to COMPLETED with the join link', async () => {
    const requested = await ask().expect(201);
    expect(requested.body).toMatchObject({
      status: 'REQUESTED',
      origin: 'PATIENT',
      reason: 'Em fa mal l’espatlla en aixecar el braç',
      preferredSlots: [{ date: '2026-11-27', period: 'AFTERNOON' }],
      physio: { id: physio.id, fullName: 'Marta Fisio' },
      scheduledAt: null,
      meetingUrl: null,
    });
    const id = requested.body.id as string;
    expect(mailbox(t.app).to(physio.email)[0]?.subject).toContain('demana una tele-consulta');
    const row = await t.prisma.teleconsultation.findUniqueOrThrow({ where: { id } });
    expect(row.reasonEnc).not.toContain('espatlla');

    // Només el fisioterapeuta assignat (o l'administració).
    expect((await as(otherPhysio).get('/bo/teleconsultations').expect(200)).body).toEqual([]);
    await as(otherPhysio)
      .post(`/bo/teleconsultations/${id}/schedule`)
      .send(scheduleBody())
      .expect(404);
    const pending = await as(physio).get('/bo/teleconsultations?status=REQUESTED').expect(200);
    expect(pending.body).toEqual([expect.objectContaining({ id, reason: requested.body.reason })]);

    // Enllaç d'un altre proveïdor, data passada i sense enllaç: 400.
    for (const body of [
      scheduleBody({ meetingUrl: 'https://example.org/sala' }),
      scheduleBody({ date: '2026-11-25', time: '09:00' }),
      scheduleBody({ meetingUrl: undefined }),
      scheduleBody({ durationMinutes: 20 }),
    ]) {
      await as(physio).post(`/bo/teleconsultations/${id}/schedule`).send(body).expect(400);
    }
    const scheduled = await as(physio)
      .post(`/bo/teleconsultations/${id}/schedule`)
      .send(scheduleBody())
      .expect(200);
    expect(scheduled.body).toMatchObject({
      status: 'SCHEDULED',
      scheduledAt: '2026-11-27T16:00:00.000Z',
      localDate: '2026-11-27',
      localTime: '17:00',
      provider: 'MEET',
      meetingUrl: MEET,
    });
    const confirmation = mailbox(t.app).to(patient.email)[0]!;
    expect(confirmation.subject).toContain('confirmada');
    expect(confirmation.text).toContain('divendres, 27 de novembre a les 17:00');
    expect(confirmation.text).not.toContain(MEET);

    const mine = await as(patient).get('/teleconsultations').expect(200);
    expect(mine.body).toEqual([
      expect.objectContaining({ id, status: 'SCHEDULED', meetingUrl: MEET }),
    ]);

    // El resultat, només des que s'obre la finestra per connectar-s'hi (10 minuts abans).
    await as(physio)
      .post(`/bo/teleconsultations/${id}/outcome`)
      .send({ status: 'COMPLETED' })
      .expect(409);
    clock.set('2026-11-27T16:52');
    const done = await as(physio)
      .post(`/bo/teleconsultations/${id}/outcome`)
      .send({ status: 'COMPLETED', notes: 'Bona evolució; mantenir els exercicis.' })
      .expect(200);
    expect(done.body).toMatchObject({
      status: 'COMPLETED',
      outcomeNotes: 'Bona evolució; mantenir els exercicis.',
    });
    const forPatient = await as(patient).get('/teleconsultations').expect(200);
    expect(forPatient.body[0]).toMatchObject({ status: 'COMPLETED', outcomeNotes: null });

    // Un estat final ja no canvia.
    const again = await as(physio).post(`/bo/teleconsultations/${id}/cancel`).send({}).expect(409);
    expect(again.body.code).toBe('INVALID_TRANSITION');
    await as(patient).post(`/teleconsultations/${id}/cancel`).send({}).expect(409);

    const actions = (
      await t.prisma.auditLog.findMany({ where: { actorId: physio.id }, select: { action: true } })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'teleconsultation.list',
        'teleconsultation.schedule',
        'teleconsultation.outcome',
      ]),
    );
  });

  it('validates the preferred slots and limits open requests', async () => {
    await ask([{ date: '2026-11-24', period: 'MORNING' }]).expect(400);
    await ask([{ date: '2026-12-10', period: 'MORNING' }]).expect(400);
    await ask([
      { date: '2026-11-27', period: 'MORNING' },
      { date: '2026-11-27', period: 'MORNING' },
    ]).expect(400);
    await ask([
      { date: '2026-11-26', period: 'MORNING' },
      { date: '2026-11-27', period: 'MORNING' },
      { date: '2026-11-28', period: 'MORNING' },
      { date: '2026-11-29', period: 'MORNING' },
    ]).expect(400);
    await as(patient)
      .post('/teleconsultations')
      .send({ reason: '  ', preferredSlots: [] })
      .expect(400);

    await ask().expect(201);
    await ask().expect(201);
    await ask().expect(201);
    await ask().expect(409);
    await as(physio).get('/teleconsultations').expect(403);
  });

  it('lets each side cancel, the physio propose and reschedule', async () => {
    const id = (await ask().expect(201)).body.id as string;
    const withdrawn = await as(patient)
      .post(`/teleconsultations/${id}/cancel`)
      .send({ reason: 'Ja estic millor' })
      .expect(200);
    expect(withdrawn.body).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'PATIENT',
      cancelReason: 'Ja estic millor',
    });
    expect(mailbox(t.app).to(physio.email)[0]?.text).toContain('ha retirat la petició');

    // Proposta del professional: queda programada.
    await as(otherPhysio)
      .post('/bo/teleconsultations')
      .send({ patientId: patient.id, reason: 'Seguiment', ...scheduleBody() })
      .expect(404);
    const proposed = await as(physio)
      .post('/bo/teleconsultations')
      .send({
        patientId: patient.id,
        reason: 'Seguiment de la fase 2',
        ...scheduleBody({ provider: 'ZOOM', meetingUrl: 'https://us02web.zoom.us/j/123456789' }),
      })
      .expect(201);
    expect(proposed.body).toMatchObject({ status: 'SCHEDULED', origin: 'STAFF', provider: 'ZOOM' });
    const proposedId = proposed.body.id as string;

    // Reprogramar: continua programada, nou correu i el recordatori es tornarà a enviar.
    await t.prisma.teleconsultation.update({
      where: { id: proposedId },
      data: { reminderSentAt: new Date() },
    });
    const moved = await as(physio)
      .post(`/bo/teleconsultations/${proposedId}/schedule`)
      .send(
        scheduleBody({
          date: '2026-11-30',
          time: '10:30',
          provider: 'OTHER',
          meetingUrl: 'https://jitsi.example.org/e-rehab',
        }),
      )
      .expect(200);
    expect(moved.body).toMatchObject({
      status: 'SCHEDULED',
      localDate: '2026-11-30',
      localTime: '10:30',
    });
    expect(
      (await t.prisma.teleconsultation.findUniqueOrThrow({ where: { id: proposedId } }))
        .reminderSentAt,
    ).toBeNull();
    expect(mailbox(t.app).to(patient.email)[0]?.subject).toContain('canviada');

    // El pacient no la pot cancel·lar si ja ha començat; el professional sí.
    clock.set('2026-11-30T10:35');
    await as(patient).post(`/teleconsultations/${proposedId}/cancel`).send({}).expect(409);
    const cancelled = await as(physio)
      .post(`/bo/teleconsultations/${proposedId}/cancel`)
      .send({ reason: 'Problemes de connexió' })
      .expect(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', cancelledBy: 'STAFF' });
    expect(mailbox(t.app).to(patient.email)[0]?.text).toContain('Motiu: Problemes de connexió');
  });

  it('sends the reminder 24 hours before, once, and again after rescheduling', async () => {
    const id = (await ask().expect(201)).body.id as string;
    await as(physio).post(`/bo/teleconsultations/${id}/schedule`).send(scheduleBody()).expect(200);
    const reminders = t.app.get(TeleconsultationRemindersService);
    const sentReminders = () =>
      mailbox(t.app)
        .to(patient.email)
        .filter((m) => m.subject.includes('Recordatori')).length;

    clock.set('2026-11-26T16:00'); // 25 h abans
    expect(await reminders.sendReminders(clock.now())).toEqual({ reminders: 0 });
    clock.set('2026-11-26T17:30'); // 23 h 30 min abans
    expect(await reminders.sendReminders(clock.now())).toEqual({ reminders: 1 });
    expect(await reminders.sendReminders(clock.now())).toEqual({ reminders: 0 });
    expect(sentReminders()).toBe(1);

    await as(physio)
      .post(`/bo/teleconsultations/${id}/schedule`)
      .send(scheduleBody({ date: '2026-11-28', time: '10:00' }))
      .expect(200);
    clock.set('2026-11-27T11:00');
    expect(await reminders.sendReminders(clock.now())).toEqual({ reminders: 1 });
    expect(sentReminders()).toBe(2);
  });

  it('adds the teleconsultation to the ICS calendar without the meeting link', async () => {
    const id = (await ask().expect(201)).body.id as string;
    await as(physio).post(`/bo/teleconsultations/${id}/schedule`).send(scheduleBody()).expect(200);
    const res = await as(patient).get('/calendar/export.ics').expect(200);
    expect(res.text).not.toContain('meet.google.com');
    const events = new ICAL.Component(ICAL.parse(res.text))
      .getAllSubcomponents('vevent')
      .map((e) => new ICAL.Event(e));
    expect(events).toHaveLength(1);
    expect(events[0]!.summary).toBe('Fisiorecuperación · Tele-consulta amb Marta Fisio');
    expect(events[0]!.startDate.toJSDate().toISOString()).toBe('2026-11-27T16:00:00.000Z');
    expect(events[0]!.endDate.toJSDate().toISOString()).toBe('2026-11-27T16:30:00.000Z');

    // En l'idioma del compte: el text del botó és el de l'app («Join»).
    await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'en' } });
    const english = new ICAL.Event(
      new ICAL.Component(
        ICAL.parse((await as(patient).get('/calendar/export.ics').expect(200)).text),
      ).getAllSubcomponents('vevent')[0]!,
    );
    expect(english.summary).toBe('Fisiorecuperación · Teleconsultation with Marta Fisio');
    expect(english.description).toContain('tap “Join”');
  });
});
