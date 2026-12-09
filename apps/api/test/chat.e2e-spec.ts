import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSearchText } from '../src/catalog/search-text';
import { ChatSlaService } from '../src/chat/chat-sla.service';
import type { User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { createUser, mailbox, minorBirthDate, tokenFor } from './utils/fixtures';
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
  advanceHours(hours: number): void {
    this.current = new Date(this.current.getTime() + hours * 3_600_000);
  }
}

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(100, 2),
]);

describe('Chat (e2e)', () => {
  let t: TestApp;
  let port: number;
  const clock = new FakeClock();
  let physio: User;
  let otherPhysio: User;
  let admin: User;
  let patient: User;
  let minor: User;
  let guardian: User;
  let exerciseId: string;
  const sockets: Socket[] = [];

  const http = () => request(t.app.getHttpServer());
  const auth = (user: User) => `Bearer ${tokenFor(t.app, user)}`;
  const as = (user: User) => ({
    get: (url: string) => http().get(url).set('Authorization', auth(user)),
    post: (url: string) => http().post(url).set('Authorization', auth(user)),
    put: (url: string) => http().put(url).set('Authorization', auth(user)),
    delete: (url: string) => http().delete(url).set('Authorization', auth(user)),
  });

  const text = (body: string, extra: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    kind: 'TEXT',
    body,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp((builder) => builder.overrideProvider(Clock).useValue(clock));
    await t.app.listen(0);
    port = (t.app.getHttpServer().address() as AddressInfo).port;
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await t?.close();
  });

  beforeEach(async () => {
    sockets.forEach((s) => s.disconnect());
    sockets.length = 0;
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    clock.set('2026-11-25T10:00'); // dimecres, dins de l'horari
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
    guardian = await createUser(t.app, t.prisma, { email: 'tutor@example.test', role: 'GUARDIAN' });
    minor = await createUser(t.app, t.prisma, {
      email: 'nil@example.test',
      fullName: 'Nil Menor',
      birthDate: minorBirthDate(),
    });
    await t.prisma.patientProfile.update({
      where: { userId: minor.id },
      data: { guardianUserId: guardian.id },
    });
    await t.prisma.physioAssignment.createMany({
      data: [
        { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
        { patientId: minor.id, physioId: physio.id, assignedById: admin.id },
      ],
    });
    const exercise = await t.prisma.exercise.create({
      data: {
        title: { ca: 'Pont de glutis' },
        description: { ca: 'Descripció' },
        precautions: { ca: 'Sense dolor' },
        defaultLoad: { sets: 3, reps: 10 },
        searchText: buildSearchText({ ca: 'Pont de glutis' }),
        status: 'PUBLISHED',
        authorId: admin.id,
        validatedById: physio.id,
      },
    });
    exerciseId = exercise.id;
  });

  async function patientConversation(user: User = patient): Promise<string> {
    const res = await as(user).get('/conversations/mine').expect(200);
    return res.body.id as string;
  }

  describe('access and messages', () => {
    it('shows the conversation only to the patient, the guardian (read only), the assigned physio and admins', async () => {
      const mine = await as(patient).get('/conversations/mine').expect(200);
      expect(mine.body).toMatchObject({
        patient: { id: patient.id, fullName: 'Anna Pacient', locale: 'ca' },
        physio: { id: physio.id, fullName: 'Marta Fisio' },
        unread: 0,
        readOnly: false,
      });
      const id = mine.body.id as string;
      const fromBo = await as(physio).get(`/bo/patients/${patient.id}/conversation`).expect(200);
      expect(fromBo.body.id).toBe(id);

      await as(otherPhysio).get(`/bo/patients/${patient.id}/conversation`).expect(404);
      await as(otherPhysio).get(`/conversations/${id}/messages`).expect(404);
      await as(otherPhysio).post(`/conversations/${id}/messages`).send(text('Hola')).expect(404);
      await as(admin).get(`/conversations/${id}/messages`).expect(200);
      await as(minor).get(`/conversations/${id}/messages`).expect(404);
      await as(guardian).get(`/conversations/${id}/messages`).expect(404);

      // El tutor veu la conversa del menor, però no hi pot escriure.
      const minorConversation = await patientConversation(minor);
      const wards = await as(guardian).get('/conversations/wards').expect(200);
      expect(wards.body).toEqual([
        expect.objectContaining({
          id: minorConversation,
          readOnly: true,
          patient: expect.objectContaining({ fullName: 'Nil Menor' }),
        }),
      ]);
      await as(guardian).get(`/conversations/${minorConversation}/messages`).expect(200);
      const blocked = await as(guardian)
        .post(`/conversations/${minorConversation}/messages`)
        .send(text('Hola'))
        .expect(403);
      expect(blocked.body.code).toBe('CHAT_READ_ONLY');
      await as(physio).get('/conversations/mine').expect(403);
    });

    it('exchanges idempotent, encrypted messages with unread counts, read receipts and cards', async () => {
      const id = await patientConversation();
      const first = text('Em fa mal en baixar escales');
      const sent = await as(patient).post(`/conversations/${id}/messages`).send(first).expect(201);
      expect(sent.body).toMatchObject({
        message: { id: first.id, kind: 'TEXT', body: first.body, fromStaff: false, readAt: null },
        autoReply: null,
      });
      // Reenviar el mateix id no el duplica; un altre remitent amb el mateix id és un conflicte.
      await as(patient).post(`/conversations/${id}/messages`).send(first).expect(201);
      expect(await t.prisma.message.count()).toBe(1);
      await as(physio).post(`/conversations/${id}/messages`).send(first).expect(409);

      // El text es desa xifrat.
      const row = await t.prisma.message.findUniqueOrThrow({ where: { id: first.id } });
      expect(row.bodyEnc).not.toContain('escales');

      const list = await as(physio).get('/bo/conversations').expect(200);
      expect(list.body).toEqual([
        expect.objectContaining({
          id,
          unread: 1,
          waitingSince: '2026-11-25T09:00:00.000Z',
          lastMessage: expect.objectContaining({ preview: first.body, fromStaff: false }),
        }),
      ]);
      expect((await as(otherPhysio).get('/bo/conversations').expect(200)).body).toEqual([]);

      const read = await as(physio).get(`/conversations/${id}/messages`).expect(200);
      expect(read.body.messages[0].deliveredAt).not.toBeNull();
      expect((await as(physio).post(`/conversations/${id}/read`).expect(200)).body).toEqual({
        read: 1,
      });
      const afterRead = await as(patient).get(`/conversations/${id}/messages`).expect(200);
      expect(afterRead.body.messages[0].readAt).not.toBeNull();

      // Targetes de l'equip: exercici publicat i enllaç https.
      const card = await as(physio)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'EXERCISE_CARD', exerciseId, body: 'Prova aquest' })
        .expect(201);
      expect(card.body.message).toMatchObject({
        fromStaff: true,
        exercise: { id: exerciseId, title: 'Pont de glutis' },
        sender: { id: physio.id, fullName: 'Marta Fisio', role: 'PHYSIO' },
      });
      await as(physio)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'LINK', linkUrl: 'http://example.org', linkTitle: 'Test' })
        .expect(400);
      await as(physio)
        .post(`/conversations/${id}/messages`)
        .send({
          id: randomUUID(),
          kind: 'LINK',
          linkUrl: 'https://example.org/test',
          linkTitle: 'Test de Lysholm',
        })
        .expect(201);
      await as(patient)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'EXERCISE_CARD', exerciseId })
        .expect(400);
      await as(patient).post(`/conversations/${id}/messages`).send(text('   ')).expect(400);

      const mine = await as(patient).get('/conversations/mine').expect(200);
      expect(mine.body).toMatchObject({ unread: 2, waitingSince: null });
      await as(patient).post(`/conversations/${id}/read`).expect(200);
      expect((await as(patient).get('/conversations/mine').expect(200)).body.unread).toBe(0);

      const actions = (
        await t.prisma.auditLog.findMany({
          where: { actorId: physio.id },
          select: { action: true },
        })
      ).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['chat.list', 'chat.read', 'chat.send']));

      // El títol de l'exercici va en l'idioma del pacient (el de la conversa), a tots dos costats.
      await t.prisma.exercise.update({
        where: { id: exerciseId },
        data: { title: { ca: 'Pont de glutis', es: 'Puente de glúteos' } },
      });
      await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'es' } });
      try {
        for (const who of [patient, physio]) {
          const list = await as(who).get(`/conversations/${id}/messages`).expect(200);
          const cards = (
            list.body.messages as { kind: string; exercise: { title: string } | null }[]
          ).filter((m) => m.kind === 'EXERCISE_CARD');
          expect(cards.map((m) => m.exercise?.title)).toEqual(['Puente de glúteos']);
        }
      } finally {
        await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'ca' } });
        await t.prisma.exercise.update({
          where: { id: exerciseId },
          data: { title: { ca: 'Pont de glutis' } },
        });
      }
    });

    it('creates a single conversation when several requests arrive at once', async () => {
      const ids = await Promise.all(
        Array.from({ length: 5 }, () => as(patient).get('/conversations/mine').expect(200)),
      );
      expect(new Set(ids.map((res) => res.body.id as string)).size).toBe(1);
      expect(await t.prisma.conversation.count({ where: { patientId: patient.id } })).toBe(1);
    });

    it('links a message to a session of the same patient only', async () => {
      const id = await patientConversation();
      await as(patient)
        .post(`/conversations/${id}/messages`)
        .send(text('Sobre la sessió', { sessionId: randomUUID() }))
        .expect(400);
    });
  });

  describe('opening hours and SLA (simulated clock)', () => {
    it('answers automatically once per closed period', async () => {
      const id = await patientConversation();
      clock.set('2026-11-25T21:00'); // dimecres, ja tancat
      const night = await as(patient)
        .post(`/conversations/${id}/messages`)
        .send(text('Hola?'))
        .expect(201);
      expect(night.body.autoReply).toMatchObject({
        kind: 'AUTO_REPLY',
        fromStaff: true,
        sender: null,
      });
      expect(night.body.autoReply.body).toContain('de dilluns a divendres, de 8:00 a 20:00');
      expect(night.body.autoReply.body).toContain('112');
      clock.set('2026-11-25T23:00');
      expect(
        (await as(patient).post(`/conversations/${id}/messages`).send(text('Encara?')).expect(201))
          .body.autoReply,
      ).toBeNull();
      clock.set('2026-11-26T09:00'); // obert
      expect(
        (await as(patient).post(`/conversations/${id}/messages`).send(text('Bon dia')).expect(201))
          .body.autoReply,
      ).toBeNull();
      clock.set('2026-11-28T11:00'); // dissabte: un altre període tancat
      expect(
        (await as(patient).post(`/conversations/${id}/messages`).send(text('Dissabte')).expect(201))
          .body.autoReply,
      ).not.toBeNull();
      expect(await t.prisma.message.count({ where: { kind: 'AUTO_REPLY' } })).toBe(2);

      expect((await as(patient).get('/chat/info').expect(200)).body).toMatchObject({
        open: false,
        hoursText: 'de dilluns a divendres, de 8:00 a 20:00',
        slaText: '2 dies',
        nextOpenAt: '2026-11-30T07:00:00.000Z',
      });

      // L'administració canvia l'horari: sempre obert.
      const always = {
        openDays: [1, 2, 3, 4, 5, 6, 7],
        openTime: '00:00',
        closeTime: '24:00',
        slaHours: 48,
      };
      await as(physio).put('/bo/settings/chat').send(always).expect(403);
      await as(admin)
        .put('/bo/settings/chat')
        .send({ ...always, openTime: '20:00', closeTime: '08:00' })
        .expect(400);
      await as(admin).put('/bo/settings/chat').send(always).expect(200);
      expect((await as(physio).get('/bo/settings/chat').expect(200)).body).toEqual(always);
      expect((await as(patient).get('/chat/info').expect(200)).body.open).toBe(true);
    });

    it('raises one SLA alert after 48 hours without an answer and resolves it with the reply', async () => {
      const id = await patientConversation();
      await as(patient)
        .post(`/conversations/${id}/messages`)
        .send(text('Tinc un dubte'))
        .expect(201);
      const sla = t.app.get(ChatSlaService);

      clock.advanceHours(47);
      expect(await sla.check(clock.now())).toEqual({ alerts: 0 });
      clock.advanceHours(2);
      expect(await sla.check(clock.now())).toEqual({ alerts: 1 });
      // No es duplica, ni amb un altre missatge del pacient (la conversa ja esperava).
      await as(patient).post(`/conversations/${id}/messages`).send(text('Hola?')).expect(201);
      clock.advanceHours(1);
      expect(await sla.check(clock.now())).toEqual({ alerts: 0 });

      const alerts = await as(physio).get('/bo/alerts?status=OPEN').expect(200);
      expect(alerts.body).toEqual([
        expect.objectContaining({
          type: 'SLA_BREACH',
          patient: expect.objectContaining({ id: patient.id }),
          details: expect.objectContaining({ conversationId: id, hours: 49 }),
        }),
      ]);
      const mails = mailbox(t.app).to(physio.email);
      expect(mails[0]?.subject).toContain('sense resposta');
      expect(mails[0]?.text).toContain(`/xat/${id}`);

      await as(physio)
        .post(`/conversations/${id}/messages`)
        .send(text('Perdona el retard'))
        .expect(201);
      const alert = await t.prisma.alert.findFirstOrThrow({ where: { type: 'SLA_BREACH' } });
      expect(alert).toMatchObject({
        status: 'RESOLVED',
        resolutionAction: 'CHAT',
        resolvedById: physio.id,
      });
      expect(
        (await t.prisma.conversation.findUniqueOrThrow({ where: { id } })).waitingSince,
      ).toBeNull();
    });

    it('warns the admins when the patient has no physio', async () => {
      await t.prisma.physioAssignment.updateMany({
        where: { patientId: patient.id },
        data: { endedAt: new Date() },
      });
      const id = await patientConversation();
      await as(patient).post(`/conversations/${id}/messages`).send(text('Hi ha algú?')).expect(201);
      clock.advanceHours(49);
      expect(await t.app.get(ChatSlaService).check(clock.now())).toEqual({ alerts: 1 });
      expect(mailbox(t.app).to(admin.email)[0]?.subject).toContain('sense resposta');
      expect(mailbox(t.app).to(physio.email)).toEqual([]);
    });
  });

  describe('attachments and quick replies', () => {
    async function upload(
      user: User,
      conversationId: string,
      content = PNG,
      mimeType = 'image/png',
    ) {
      const requested = await as(user)
        .post(`/conversations/${conversationId}/attachments`)
        .send({ kind: 'IMAGE', mimeType, sizeBytes: content.length })
        .expect(201);
      await http()
        .put(requested.body.upload.url)
        .set('Content-Type', mimeType)
        .send(content)
        .expect(204);
      return requested.body.asset.id as string;
    }

    it('uploads a private photo and sends it to the conversation', async () => {
      const id = await patientConversation();
      const assetId = await upload(patient, id);
      await as(patient).post(`/conversations/${id}/attachments/${assetId}/complete`).expect(200);
      const sent = await as(patient)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'ATTACHMENT', attachmentId: assetId, body: 'Així està' })
        .expect(201);
      expect(sent.body.message.attachment).toMatchObject({ kind: 'IMAGE', mimeType: 'image/png' });
      const file = await http().get(sent.body.message.attachment.url).buffer(true).expect(200);
      expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
      const asset = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
      expect(asset).toMatchObject({ scope: 'CHAT', status: 'READY' });
      expect(asset.key.startsWith(`chat/${id}/`)).toBe(true);

      // Un adjunt d'una altra conversa, o encara no confirmat, no es pot enviar.
      const minorConversation = await patientConversation(minor);
      const foreign = await upload(minor, minorConversation);
      await as(minor)
        .post(`/conversations/${minorConversation}/attachments/${foreign}/complete`)
        .expect(200);
      await as(patient)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'ATTACHMENT', attachmentId: foreign })
        .expect(400);
      const pending = await upload(patient, id);
      await as(patient)
        .post(`/conversations/${id}/messages`)
        .send({ id: randomUUID(), kind: 'ATTACHMENT', attachmentId: pending })
        .expect(400);
    });

    it('checks the real type, the chat size limit and who can upload', async () => {
      const id = await patientConversation();
      const fake = await upload(patient, id, Buffer.from('no és una imatge'), 'image/png');
      await as(patient).post(`/conversations/${id}/attachments/${fake}/complete`).expect(422);
      await as(patient)
        .post(`/conversations/${id}/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 20 * 1024 * 1024 })
        .expect(400);
      // Els subtítols només són del catàleg (ADR-083).
      const subtitle = await as(patient)
        .post(`/conversations/${id}/attachments`)
        .send({ kind: 'SUBTITLE', mimeType: 'text/vtt', sizeBytes: 100 })
        .expect(400);
      expect(subtitle.body.code).toBe('MEDIA_REJECTED');
      const minorConversation = await patientConversation(minor);
      await as(guardian)
        .post(`/conversations/${minorConversation}/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 100 })
        .expect(403);
      await as(otherPhysio)
        .post(`/conversations/${id}/attachments`)
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 100 })
        .expect(404);
    });

    it('manages own quick replies with a single text (ADR-084)', async () => {
      const others = await t.prisma.quickReply.create({
        data: { ownerId: otherPhysio.id, title: { ca: 'Altre' }, body: { ca: 'No' } },
      });
      const own = await as(physio)
        .post('/bo/quick-replies')
        .send({ title: ' Gel ', body: 'Posa gel 15 minuts.' })
        .expect(201);
      expect(own.body).toEqual({
        id: own.body.id,
        title: { ca: 'Gel' },
        body: { ca: 'Posa gel 15 minuts.' },
        shared: false,
      });

      // Cadascú edita les seves; ni les d'una altra persona ni les compartides (404).
      const edited = await as(physio)
        .put(`/bo/quick-replies/${own.body.id}`)
        .send({ title: 'Gel i repòs', body: 'Gel 15 minuts i repòs.' })
        .expect(200);
      expect(edited.body).toMatchObject({ title: { ca: 'Gel i repòs' }, shared: false });
      await as(physio)
        .put(`/bo/quick-replies/${others.id}`)
        .send({ title: 'X', body: 'Y' })
        .expect(404);
      const blank = await as(physio)
        .put(`/bo/quick-replies/${own.body.id}`)
        .send({ title: '   ', body: 'Y' })
        .expect(400);
      expect(blank.body).toMatchObject({ code: 'VALIDATION_FAILED' });

      await as(physio).delete(`/bo/quick-replies/${others.id}`).expect(404);
      await as(physio).delete(`/bo/quick-replies/${own.body.id}`).expect(204);
      await as(patient).get('/bo/quick-replies').expect(403);
      await t.prisma.quickReply.deleteMany();
    });

    it('lets only the administration manage the shared ones, translated and audited (ADR-084)', async () => {
      const reply = {
        title: { ca: 'Gel', es: 'Hielo', en: ' ' },
        body: { ca: 'Posa’t gel.', es: 'Ponte hielo.' },
      };
      await as(physio).post('/bo/quick-replies/shared').send(reply).expect(403);
      // El català és obligatori i els límits són per idioma.
      await as(admin)
        .post('/bo/quick-replies/shared')
        .send({ ...reply, title: { es: 'Hielo' } })
        .expect(400);
      await as(admin)
        .post('/bo/quick-replies/shared')
        .send({ ...reply, body: { ca: 'x', en: 'y'.repeat(2001) } })
        .expect(400);
      await as(admin).post('/bo/quick-replies/shared').send({ title: reply.title }).expect(400);

      const created = await as(admin).post('/bo/quick-replies/shared').send(reply).expect(201);
      // Els idiomes buits no es desen.
      expect(created.body).toEqual({
        id: created.body.id,
        title: { ca: 'Gel', es: 'Hielo' },
        body: { ca: 'Posa’t gel.', es: 'Ponte hielo.' },
        shared: true,
      });
      const own = await as(physio)
        .post('/bo/quick-replies')
        .send({ title: 'Benvinguda', body: 'Hola!' })
        .expect(201);

      // Primer les compartides i després les pròpies, pel títol en català.
      const list = await as(physio).get('/bo/quick-replies').expect(200);
      expect(list.body.map((r: { title: { ca: string } }) => r.title.ca)).toEqual([
        'Gel',
        'Benvinguda',
      ]);

      const updated = await as(admin)
        .put(`/bo/quick-replies/shared/${created.body.id}`)
        .send({ title: { ca: 'Gel', en: 'Ice' }, body: { ca: 'Gel 15 minuts.', en: 'Ice.' } })
        .expect(200);
      expect(updated.body.body).toEqual({ ca: 'Gel 15 minuts.', en: 'Ice.' });
      // Una pròpia no es toca per la ruta de les compartides, ni una compartida per la de les pròpies.
      await as(admin).put(`/bo/quick-replies/shared/${own.body.id}`).send(reply).expect(404);
      await as(admin)
        .put(`/bo/quick-replies/${created.body.id}`)
        .send({ title: 'X', body: 'Y' })
        .expect(404);
      await as(physio).put(`/bo/quick-replies/shared/${created.body.id}`).send(reply).expect(403);

      await as(physio).delete(`/bo/quick-replies/${created.body.id}`).expect(404);
      await as(admin).delete(`/bo/quick-replies/${created.body.id}`).expect(204);
      // Només les compartides queden auditades (sense el text sencer).
      const audit = await t.prisma.auditLog.findMany({
        where: { entity: 'QuickReply' },
        orderBy: { action: 'asc' },
      });
      expect(audit.map((a) => [a.action, a.actorId, a.entityId])).toEqual([
        ['quickReply.shared.create', admin.id, created.body.id],
        ['quickReply.shared.delete', admin.id, created.body.id],
        ['quickReply.shared.update', admin.id, created.body.id],
      ]);
      expect(audit[2]!.metadata).toEqual({ title: 'Gel', locales: ['ca', 'en'] });
      await t.prisma.quickReply.deleteMany();
    });

    it('gives the staff the patient language, to insert the reply in it', async () => {
      await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'es' } });
      try {
        const view = await as(physio).get(`/bo/patients/${patient.id}/conversation`).expect(200);
        expect(view.body.patient).toEqual({
          id: patient.id,
          fullName: 'Anna Pacient',
          locale: 'es',
        });
      } finally {
        await t.prisma.user.update({ where: { id: patient.id }, data: { locale: 'ca' } });
      }
    });
  });

  describe('real time (Socket.IO)', () => {
    function connect(user: User | null, token?: string): Socket {
      const socket = io(`http://localhost:${port}/chat`, {
        path: '/socket.io',
        auth: { token: token ?? (user ? tokenFor(t.app, user) : '') },
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      });
      sockets.push(socket);
      return socket;
    }

    function next<T>(socket: Socket, event: string, timeout = 5000): Promise<T> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`sense ${event}`)), timeout);
        socket.once(event, (payload: T) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });
    }

    async function connected(socket: Socket): Promise<void> {
      if (!socket.connected) await next(socket, 'connect');
      // El servidor acaba de preparar la connexió (sales) just després de l'esdeveniment.
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    it('rejects sockets without a valid token', async () => {
      const socket = connect(null, 'no-és-un-token');
      const reason = await next<string>(socket, 'disconnect');
      expect(reason).toBe('io server disconnect');
    });

    it('pushes new messages, typing and read receipts to both sides', async () => {
      const id = await patientConversation();
      const patientSocket = connect(patient);
      const physioSocket = connect(physio);
      const intruder = connect(otherPhysio);
      await Promise.all([connected(patientSocket), connected(physioSocket), connected(intruder)]);

      expect(await physioSocket.emitWithAck('conversation:join', { conversationId: id })).toEqual({
        ok: true,
      });
      expect(await intruder.emitWithAck('conversation:join', { conversationId: id })).toEqual({
        ok: false,
      });

      const arrived = next<{ id: string; body: string }>(physioSocket, 'message:new');
      const updated = next<{ conversationId: string }>(physioSocket, 'conversation:updated');
      const sent = await as(patient)
        .post(`/conversations/${id}/messages`)
        .send(text('Hola, Marta'))
        .expect(201);
      expect(await arrived).toMatchObject({ id: sent.body.message.id, body: 'Hola, Marta' });
      expect(await updated).toEqual({ conversationId: id });
      // La fisioterapeuta està connectada: el missatge ja surt com a lliurat.
      expect(sent.body.message.deliveredAt).not.toBeNull();

      const typing = next<{ user: { fullName: string }; typing: boolean }>(patientSocket, 'typing');
      physioSocket.emit('typing', { conversationId: id, typing: true });
      expect(await typing).toMatchObject({ user: { fullName: 'Marta Fisio' }, typing: true });

      const status = next<{ ids: string[]; readAt: string }>(patientSocket, 'message:status');
      await as(physio).post(`/conversations/${id}/read`).expect(200);
      expect(await status).toMatchObject({
        ids: [sent.body.message.id],
        readAt: expect.any(String),
      });

      const reply = next<{ body: string; fromStaff: boolean }>(patientSocket, 'message:new');
      await as(physio)
        .post(`/conversations/${id}/messages`)
        .send(text('Bon dia, Anna'))
        .expect(201);
      expect(await reply).toMatchObject({ body: 'Bon dia, Anna', fromStaff: true });
    });
  });
});
