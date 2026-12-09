import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiErrorCode,
  canTransitionTeleconsultation,
  joinWindow,
  type Locale,
  longDate,
  MEETING_PROVIDER_CA,
  MEETING_PROVIDER_LABELS,
  type PreferredSlot,
  PREFERRED_SLOT_DAYS,
  type TeleconsultationStatus,
  type TeleconsultationView,
} from '@e-rehab/shared';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { PatientAccessService } from '../backoffice/patient-access.service';
import { ApiException, type ErrorText } from '../common/api-exception';
import type { RequestContext } from '../common/request-context';
import type { Env } from '../config/env';
import { DataCipher } from '../crypto/data-cipher.service';
import type { Prisma, Teleconsultation } from '../generated/prisma/client';
import { Clock } from '../jobs/clock';
import type { MailMessage } from '../mail/mailer';
import { MailTemplates } from '../mail/mail-templates';
import { Mailer } from '../mail/mailer';
import { addLocalDays, atLocal, localDateOf, localTimeOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { PushMessages } from '../push/push-messages';
import { PushService } from '../push/push.service';
import type {
  CancelTeleconsultationDto,
  ProposeTeleconsultationDto,
  RequestTeleconsultationDto,
  ScheduleTeleconsultationDto,
  TeleconsultationOutcomeDto,
} from './dto/teleconsultations.dto';
import { MeetingProviders } from './meeting-provider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Peticions obertes (pendents o programades) que pot tenir alhora un pacient. */
const MAX_OPEN = 3;

const include = {
  patient: { select: { id: true, fullName: true, email: true, locale: true } },
  physio: { select: { id: true, fullName: true, email: true } },
} satisfies Prisma.TeleconsultationInclude;

type Row = Prisma.TeleconsultationGetPayload<{ include: typeof include }>;

const notFound = (): ApiException =>
  new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
    ca: 'Tele-consulta no trobada',
    es: 'Teleconsulta no encontrada',
    en: 'Teleconsultation not found',
  });

const invalid = (message: ErrorText, details?: Record<string, unknown>): ApiException =>
  new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, message, details);

const conflict = (message: ErrorText): ApiException =>
  new ApiException(HttpStatus.CONFLICT, ApiErrorCode.CONFLICT, message);

/** "dilluns, 16 de novembre a les 17:00" en l'idioma indicat. */
export function whenText(scheduledAt: Date, locale: Locale = 'ca'): string {
  const at = { ca: 'a les', es: 'a las', en: 'at' }[locale];
  return `${longDate(localDateOf(scheduledAt), locale)} ${at} ${localTimeOf(scheduledAt)}`;
}

/** El fisioterapeuta o, si no n'hi ha, l'equip. */
export function teamName(physio: { fullName: string } | null, locale: Locale = 'ca'): string {
  return (
    physio?.fullName ??
    {
      ca: "l'equip de Fisiorecuperación",
      es: 'el equipo de Fisiorecuperación',
      en: 'the Fisiorecuperación team',
    }[locale]
  );
}

/** Text del correu al pacient quan l'equip cancel·la la tele-consulta. */
function cancelledByStaffText(scheduledAt: Date | null, locale: Locale): string {
  if (!scheduledAt) {
    return {
      ca: "No s'ha pogut programar la tele-consulta que vas demanar. Pots escriure al teu fisioterapeuta pel xat.",
      es: 'No se ha podido programar la teleconsulta que pediste. Puedes escribir a tu fisioterapeuta por el chat.',
      en: 'The teleconsultation you asked for could not be scheduled. You can write to your physiotherapist in the chat.',
    }[locale];
  }
  const when = whenText(scheduledAt, locale);
  return {
    ca: `S'ha cancel·lat la tele-consulta del ${when}. El teu fisioterapeuta et proposarà una altra data si cal.`,
    es: `Se ha cancelado la teleconsulta del ${when}. Tu fisioterapeuta te propondrá otra fecha si hace falta.`,
    en: `The teleconsultation on ${when} has been cancelled. Your physiotherapist will suggest another date if needed.`,
  }[locale];
}

/**
 * Tele-consultes (RF-11, RF-BO-4, ADR-041 a ADR-043): el pacient en demana una o el professional la
 * proposa, el professional la confirma amb data, hora i enllaç, i en registra el resultat. Els textos
 * lliures i l'enllaç es desen xifrats; les accions dels professionals queden auditades.
 */
@Injectable()
export class TeleconsultationsService {
  private readonly logger = new Logger(TeleconsultationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly cipher: DataCipher,
    private readonly providers: MeetingProviders,
    private readonly mailer: Mailer,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
    private readonly push: PushService,
  ) {}

  view(row: Row, side: 'PATIENT' | 'STAFF'): TeleconsultationView {
    const open = (value: string | null) => (value ? this.cipher.decrypt(value) : null);
    return {
      id: row.id,
      status: row.status,
      origin: row.origin,
      reason: this.cipher.decrypt(row.reasonEnc),
      preferredSlots: row.preferredSlots as unknown as PreferredSlot[],
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
      localDate: row.scheduledAt ? localDateOf(row.scheduledAt) : null,
      localTime: row.scheduledAt ? localTimeOf(row.scheduledAt) : null,
      durationMinutes: row.durationMinutes,
      provider: row.provider,
      meetingUrl: open(row.meetingUrlEnc),
      patient: { id: row.patient.id, fullName: row.patient.fullName },
      physio: row.physio ? { id: row.physio.id, fullName: row.physio.fullName } : null,
      cancelledBy: row.cancelledBy,
      cancelReason: open(row.cancelReasonEnc),
      outcomeNotes: side === 'STAFF' ? open(row.outcomeNotesEnc) : null,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    };
  }

  private assertTransition(from: TeleconsultationStatus, to: TeleconsultationStatus): void {
    if (!canTransitionTeleconsultation(from, to)) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        ApiErrorCode.INVALID_TRANSITION,
        {
          ca: 'Aquesta tele-consulta ja no es pot modificar així',
          es: 'Esta teleconsulta ya no se puede modificar así',
          en: 'This teleconsultation can no longer be changed in this way',
        },
        { from, to },
      );
    }
  }

  private async physioOf(patientId: string) {
    const assignment = await this.prisma.physioAssignment.findFirst({
      where: { patientId, endedAt: null },
      include: { physio: { select: { id: true, fullName: true, email: true } } },
    });
    return assignment?.physio ?? null;
  }

  private appLink(): string {
    return `${this.config.get('APP_PUBLIC_URL', { infer: true })}/tabs/tele-fisio`;
  }

  private boLink(): string {
    return `${this.config.get('BACKOFFICE_PUBLIC_URL', { infer: true })}/tele-consultes`;
  }

  private async send(message: MailMessage): Promise<void> {
    try {
      await this.mailer.send(message);
    } catch (error) {
      this.logger.error('No s’ha pogut enviar el correu de la tele-consulta', error as Error);
    }
  }

  /** Avisa el fisioterapeuta del pacient o, si no en té, l'administració. */
  private async notifyStaff(
    patientId: string,
    build: (to: { email: string; fullName: string }) => MailMessage,
  ): Promise<void> {
    const physio = await this.physioOf(patientId);
    const recipients = physio
      ? [physio]
      : await this.prisma.user.findMany({
          where: { role: 'ADMIN', status: 'ACTIVE' },
          select: { email: true, fullName: true },
        });
    for (const to of recipients) await this.send(build(to));
  }

  private log(
    actor: AuthPrincipal,
    action: string,
    row: Pick<Teleconsultation, 'id' | 'patientId'>,
    ctx: RequestContext,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    return this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action,
      entity: 'Teleconsultation',
      entityId: row.id,
      subjectUserId: row.patientId,
      ip: ctx.ip,
      metadata,
    });
  }

  /** Data i hora de Madrid → instant; ha de ser futur. */
  private scheduledAtOf(dto: { date: string; time: string }): Date {
    const scheduledAt = atLocal(dto.date, dto.time);
    if (Number.isNaN(scheduledAt.getTime()))
      throw invalid(
        { ca: 'Data no vàlida', es: 'Fecha no válida', en: 'Invalid date' },
        { field: 'date' },
      );
    if (scheduledAt <= this.clock.now()) {
      throw invalid(
        {
          ca: 'La tele-consulta ha de ser en el futur',
          es: 'La teleconsulta tiene que ser en el futuro',
          en: 'The teleconsultation must be in the future',
        },
        { field: 'time' },
      );
    }
    return scheduledAt;
  }

  /** Enllaç de la reunió: el que crea el proveïdor o, si no en crea, l'introduït a mà i validat. */
  private async meetingUrlFor(
    dto: ScheduleTeleconsultationDto,
    request: { id: string; scheduledAt: Date; topic: string },
  ): Promise<string> {
    const provider = this.providers.get(dto.provider);
    const created = await provider.createLink({
      teleconsultationId: request.id,
      scheduledAt: request.scheduledAt,
      durationMinutes: dto.durationMinutes,
      topic: request.topic,
    });
    if (created) return created;
    const url = dto.meetingUrl?.trim();
    if (!url || !provider.accepts(url)) {
      throw invalid(
        dto.provider === 'OTHER'
          ? {
              ca: 'Cal un enllaç https de la videotrucada',
              es: 'Hace falta un enlace https de la videollamada',
              en: 'An https link to the video call is required',
            }
          : {
              ca: `Cal un enllaç de ${MEETING_PROVIDER_CA[dto.provider]} vàlid`,
              es: `Hace falta un enlace de ${MEETING_PROVIDER_CA[dto.provider]} válido`,
              en: `A valid ${MEETING_PROVIDER_CA[dto.provider]} link is required`,
            },
        { field: 'meetingUrl' },
      );
    }
    return url;
  }

  // ---------------------------------------------------------------------------
  // Pacient
  // ---------------------------------------------------------------------------

  async listForPatient(patientId: string): Promise<TeleconsultationView[]> {
    const rows = await this.prisma.teleconsultation.findMany({
      where: { patientId },
      include,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((row) => this.view(row, 'PATIENT'));
  }

  async request(
    patient: AuthPrincipal,
    dto: RequestTeleconsultationDto,
  ): Promise<TeleconsultationView> {
    const reason = dto.reason.trim();
    if (!reason)
      throw invalid(
        {
          ca: 'Explica el motiu de la tele-consulta',
          es: 'Explica el motivo de la teleconsulta',
          en: 'Explain the reason for the teleconsultation',
        },
        { field: 'reason' },
      );
    const today = localDateOf(this.clock.now());
    const last = addLocalDays(today, PREFERRED_SLOT_DAYS);
    const keys = new Set<string>();
    for (const slot of dto.preferredSlots) {
      if (slot.date < today || slot.date > last) {
        throw invalid(
          {
            ca: `Les franges han de ser dels pròxims ${PREFERRED_SLOT_DAYS} dies`,
            es: `Las franjas tienen que ser de los próximos ${PREFERRED_SLOT_DAYS} días`,
            en: `Time slots must be within the next ${PREFERRED_SLOT_DAYS} days`,
          },
          {
            field: 'preferredSlots',
          },
        );
      }
      const key = `${slot.date}:${slot.period}`;
      if (keys.has(key))
        throw invalid(
          {
            ca: 'Hi ha franges repetides',
            es: 'Hay franjas repetidas',
            en: 'Some time slots are repeated',
          },
          { field: 'preferredSlots' },
        );
      keys.add(key);
    }
    const open = await this.prisma.teleconsultation.count({
      where: { patientId: patient.id, status: { in: ['REQUESTED', 'SCHEDULED'] } },
    });
    if (open >= MAX_OPEN) {
      throw conflict({
        ca: `Ja tens ${MAX_OPEN} tele-consultes pendents o programades`,
        es: `Ya tienes ${MAX_OPEN} teleconsultas pendientes o programadas`,
        en: `You already have ${MAX_OPEN} pending or scheduled teleconsultations`,
      });
    }
    const physio = await this.physioOf(patient.id);
    const row = await this.prisma.teleconsultation.create({
      data: {
        patientId: patient.id,
        physioId: physio?.id ?? null,
        requestedById: patient.id,
        origin: 'PATIENT',
        reasonEnc: this.cipher.encrypt(reason),
        preferredSlots: dto.preferredSlots.map(({ date, period }) => ({ date, period })),
      },
      include,
    });
    await this.notifyStaff(patient.id, (to) =>
      MailTemplates.teleconsultationRequested(
        to.email,
        to.fullName,
        row.patient.fullName,
        this.boLink(),
      ),
    );
    return this.view(row, 'PATIENT');
  }

  async cancelByPatient(
    patient: AuthPrincipal,
    id: string,
    dto: CancelTeleconsultationDto,
  ): Promise<TeleconsultationView> {
    const row = UUID.test(id)
      ? await this.prisma.teleconsultation.findFirst({ where: { id, patientId: patient.id } })
      : null;
    if (!row) throw notFound();
    this.assertTransition(row.status, 'CANCELLED');
    if (row.status === 'SCHEDULED' && row.scheduledAt && row.scheduledAt <= this.clock.now()) {
      throw conflict({
        ca: 'La tele-consulta ja ha començat: no es pot cancel·lar',
        es: 'La teleconsulta ya ha empezado: no se puede cancelar',
        en: 'The teleconsultation has already started: it cannot be cancelled',
      });
    }
    const reason = dto.reason?.trim() || null;
    const updated = await this.prisma.teleconsultation.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledBy: 'PATIENT',
        cancelReasonEnc: reason ? this.cipher.encrypt(reason) : null,
      },
      include,
    });
    const detail = updated.scheduledAt
      ? `${updated.patient.fullName} ha cancel·lat la tele-consulta del ${whenText(updated.scheduledAt)}.`
      : `${updated.patient.fullName} ha retirat la petició de tele-consulta.`;
    await this.notifyStaff(updated.patientId, (to) =>
      MailTemplates.teleconsultationCancelled(to.email, to.fullName, detail, reason, this.boLink()),
    );
    return this.view(updated, 'PATIENT');
  }

  // ---------------------------------------------------------------------------
  // Backoffice
  // ---------------------------------------------------------------------------

  private async findVisible(actor: AuthPrincipal, id: string): Promise<Row> {
    const row = UUID.test(id)
      ? await this.prisma.teleconsultation.findFirst({
          where: { id, patient: this.access.visiblePatients(actor) },
          include,
        })
      : null;
    if (!row) throw notFound();
    return row;
  }

  async staffList(
    actor: AuthPrincipal,
    status: TeleconsultationStatus | undefined,
    ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    const rows = await this.prisma.teleconsultation.findMany({
      where: { status, patient: this.access.visiblePatients(actor) },
      include,
      orderBy: [{ scheduledAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: 200,
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'teleconsultation.list',
      entity: 'Teleconsultation',
      ip: ctx.ip,
      metadata: { status: status ?? null, count: rows.length },
    });
    return rows.map((row) => this.view(row, 'STAFF'));
  }

  async forPatient(
    actor: AuthPrincipal,
    patientId: string,
    ctx: RequestContext,
  ): Promise<TeleconsultationView[]> {
    await this.access.assertCanAccess(actor, patientId);
    const rows = await this.prisma.teleconsultation.findMany({
      where: { patientId },
      include,
      orderBy: { createdAt: 'desc' },
    });
    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'teleconsultation.list',
      entity: 'Teleconsultation',
      subjectUserId: patientId,
      ip: ctx.ip,
      metadata: { count: rows.length },
    });
    return rows.map((row) => this.view(row, 'STAFF'));
  }

  /** El professional en proposa una: queda programada directament. */
  async propose(
    actor: AuthPrincipal,
    dto: ProposeTeleconsultationDto,
    ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    const patientId = await this.access.assertCanAccess(actor, dto.patientId);
    const reason = dto.reason.trim();
    if (!reason)
      throw invalid(
        {
          ca: 'Explica el motiu de la tele-consulta',
          es: 'Explica el motivo de la teleconsulta',
          en: 'Explain the reason for the teleconsultation',
        },
        { field: 'reason' },
      );
    const scheduledAt = this.scheduledAtOf(dto);
    const physioId =
      actor.role === 'PHYSIO' ? actor.id : ((await this.physioOf(patientId))?.id ?? null);
    const id = randomUUID();
    const meetingUrl = await this.meetingUrlFor(dto, {
      id,
      scheduledAt,
      topic: 'Tele-consulta Fisiorecuperación',
    });
    const row = await this.prisma.teleconsultation.create({
      data: {
        id,
        patientId,
        physioId,
        requestedById: actor.id,
        origin: 'STAFF',
        reasonEnc: this.cipher.encrypt(reason),
        preferredSlots: [],
        status: 'SCHEDULED',
        scheduledAt,
        durationMinutes: dto.durationMinutes,
        provider: dto.provider,
        meetingUrlEnc: this.cipher.encrypt(meetingUrl),
      },
      include,
    });
    await this.log(actor, 'teleconsultation.propose', row, ctx);
    await this.notifyScheduled(row, false);
    return this.view(row, 'STAFF');
  }

  /** Confirmar una petició o reprogramar una tele-consulta. */
  async schedule(
    actor: AuthPrincipal,
    id: string,
    dto: ScheduleTeleconsultationDto,
    ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    const current = await this.findVisible(actor, id);
    this.assertTransition(current.status, 'SCHEDULED');
    const scheduledAt = this.scheduledAtOf(dto);
    const meetingUrl = await this.meetingUrlFor(dto, {
      id,
      scheduledAt,
      topic: 'Tele-consulta Fisiorecuperación',
    });
    const rescheduled = current.status === 'SCHEDULED';
    const row = await this.prisma.teleconsultation.update({
      where: { id },
      data: {
        status: 'SCHEDULED',
        scheduledAt,
        durationMinutes: dto.durationMinutes,
        provider: dto.provider,
        meetingUrlEnc: this.cipher.encrypt(meetingUrl),
        // En reprogramar-la, es torna a enviar el recordatori.
        reminderSentAt: null,
        physioId:
          current.physioId ??
          (actor.role === 'PHYSIO'
            ? actor.id
            : ((await this.physioOf(current.patientId))?.id ?? null)),
      },
      include,
    });
    await this.log(
      actor,
      rescheduled ? 'teleconsultation.reschedule' : 'teleconsultation.schedule',
      row,
      ctx,
    );
    await this.notifyScheduled(row, rescheduled);
    return this.view(row, 'STAFF');
  }

  async cancelByStaff(
    actor: AuthPrincipal,
    id: string,
    dto: CancelTeleconsultationDto,
    ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    const current = await this.findVisible(actor, id);
    this.assertTransition(current.status, 'CANCELLED');
    const reason = dto.reason?.trim() || null;
    const row = await this.prisma.teleconsultation.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledBy: 'STAFF',
        cancelReasonEnc: reason ? this.cipher.encrypt(reason) : null,
      },
      include,
    });
    await this.log(actor, 'teleconsultation.cancel', row, ctx);
    const locale = row.patient.locale;
    await this.send(
      MailTemplates.teleconsultationCancelled(
        row.patient.email,
        row.patient.fullName,
        cancelledByStaffText(row.scheduledAt, locale),
        reason,
        this.appLink(),
        locale,
      ),
    );
    await this.push.notify(row.patientId, PushMessages.teleCancelled());
    return this.view(row, 'STAFF');
  }

  /** Resultat (completada o no presentat): des que s'obre la finestra per connectar-s'hi. */
  async outcome(
    actor: AuthPrincipal,
    id: string,
    dto: TeleconsultationOutcomeDto,
    ctx: RequestContext,
  ): Promise<TeleconsultationView> {
    const current = await this.findVisible(actor, id);
    this.assertTransition(current.status, dto.status);
    const { opensAt } = joinWindow(current.scheduledAt!, current.durationMinutes);
    const now = this.clock.now();
    if (now < opensAt)
      throw conflict({
        ca: 'La tele-consulta encara no ha començat',
        es: 'La teleconsulta todavía no ha empezado',
        en: 'The teleconsultation has not started yet',
      });
    const notes = dto.notes?.trim() || null;
    const row = await this.prisma.teleconsultation.update({
      where: { id },
      data: {
        status: dto.status,
        outcomeNotesEnc: notes ? this.cipher.encrypt(notes) : null,
        completedAt: now,
      },
      include,
    });
    await this.log(actor, 'teleconsultation.outcome', row, ctx, { status: dto.status });
    return this.view(row, 'STAFF');
  }

  private async notifyScheduled(row: Row, rescheduled: boolean): Promise<void> {
    await this.send(
      MailTemplates.teleconsultationScheduled(
        row.patient.email,
        row.patient.fullName,
        whenText(row.scheduledAt!, row.patient.locale),
        teamName(row.physio, row.patient.locale),
        MEETING_PROVIDER_LABELS[row.patient.locale][row.provider!],
        this.appLink(),
        rescheduled,
        row.patient.locale,
      ),
    );
    await this.push.notify(
      row.patientId,
      rescheduled ? PushMessages.teleRescheduled() : PushMessages.teleScheduled(),
    );
  }
}
