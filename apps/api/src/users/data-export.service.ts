import { Injectable } from '@nestjs/common';
import { APP_NAME, APP_TIMEZONE, INTL_LOCALE, type Locale } from '@e-rehab/shared';
import PDFDocument from 'pdfkit';
import { AuditService } from '../audit/audit.service';
import type { AuthPrincipal } from '../auth/auth.types';
import { resolveText } from '../common/locale';
import type { RequestContext } from '../common/request-context';
import { DataCipher } from '../crypto/data-cipher.service';
import { localDateOf, localTimeOf } from '../plans/local-time';
import { PrismaService } from '../prisma/prisma.service';
import { TeleconsultationsService } from '../teleconsultations/teleconsultations.service';

/** Totes les dades d'una persona (art. 15 i 20 RGPD, ADR-054). */
export interface DataExport {
  generatedAt: string;
  format: 'e-rehab/data-export@1';
  account: Record<string, unknown>;
  profile: Record<string, unknown> | null;
  consents: Record<string, unknown>[];
  preferences: Record<string, unknown> | null;
  devices: Record<string, unknown>[];
  calendarFeeds: Record<string, unknown>[];
  plans: Record<string, unknown>[];
  questionnaires: Record<string, unknown>[];
  /** Valoracions clíniques (ADR-061), sense les observacions de l'equip. */
  assessments: Record<string, unknown>[];
  alerts: Record<string, unknown>[];
  messages: Record<string, unknown>[];
  teleconsultations: Record<string, unknown>[];
  rightsRequests: Record<string, unknown>[];
  wards: Record<string, unknown>[];
  /** Qui ha accedit a les dades (professionals i administració), segons el registre d'auditoria. */
  accessLog: Record<string, unknown>[];
  /** Analítica pròpia: pantalles visitades per dia (ADR-073). */
  analytics: Record<string, unknown>[];
}

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Exportació de les dades personals en JSON i PDF (ADR-054). No hi surten les anotacions de l'equip
 * (notes del resultat de les tele-consultes, notes de les decisions i de les alertes: Llei 41/2002,
 * art. 18.3) ni les dades d'altres persones, a part del nom dels professionals.
 */
@Injectable()
export class DataExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: DataCipher,
    private readonly teleconsultations: TeleconsultationsService,
    private readonly audit: AuditService,
  ) {}

  async collect(
    userId: string,
    actor: AuthPrincipal,
    ctx: RequestContext,
    format: 'json' | 'pdf',
  ): Promise<{ data: DataExport; locale: Locale }> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        patientProfile: { include: { guardian: { select: { fullName: true, email: true } } } },
        preferences: true,
      },
    });
    const locale = user.locale;
    const open = (value: string | null) => (value ? this.cipher.decrypt(value) : null);

    const [
      consents,
      devices,
      feeds,
      plans,
      responses,
      alerts,
      conversation,
      teles,
      requests,
      wards,
      accesses,
      assessments,
      visits,
    ] = await Promise.all([
      this.prisma.consent.findMany({
        where: { userId },
        include: {
          document: { select: { type: true, version: true, locale: true } },
          grantedBy: { select: { id: true, fullName: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.deviceToken.findMany({ where: { userId } }),
      this.prisma.calendarFeedToken.findMany({ where: { userId } }),
      this.prisma.treatmentPlan.findMany({
        where: { patientId: userId },
        include: {
          physio: { select: { fullName: true } },
          phases: {
            include: {
              treatment: true,
              sessions: {
                include: {
                  exerciseLogs: { include: { exercise: { select: { title: true } } } },
                  feedback: { include: { attachments: true } },
                },
                orderBy: { scheduledAt: 'asc' },
              },
            },
            orderBy: { order: 'asc' },
          },
        },
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.questionnaireResponse.findMany({
        where: { patientId: userId },
        include: { questionnaire: { select: { kind: true, version: true, title: true } } },
        orderBy: { submittedAt: 'asc' },
      }),
      this.prisma.alert.findMany({ where: { patientId: userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.conversation.findUnique({
        where: { patientId: userId },
        include: {
          messages: {
            include: {
              sender: { select: { fullName: true } },
              attachment: true,
              exercise: { select: { title: true } },
            },
            orderBy: { sentAt: 'asc' },
          },
        },
      }),
      this.teleconsultations.listForPatient(userId),
      this.prisma.dataRightsRequest.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      this.prisma.patientProfile.findMany({
        where: { guardianUserId: userId },
        include: { user: { select: { id: true, fullName: true, status: true } } },
      }),
      this.prisma.auditLog.findMany({
        where: { subjectUserId: userId, NOT: { actorId: userId } },
        include: { actor: { select: { fullName: true } } },
        orderBy: { at: 'asc' },
      }),
      this.prisma.clinicalAssessment.findMany({
        where: { patientId: userId },
        orderBy: { assessedOn: 'asc' },
      }),
      this.prisma.screenVisit.findMany({
        where: { userId },
        orderBy: [{ day: 'asc' }, { screen: 'asc' }],
      }),
    ]);

    const profile = user.patientProfile;
    const data: DataExport = {
      generatedAt: new Date().toISOString(),
      format: 'e-rehab/data-export@1',
      account: {
        id: user.id,
        email: user.email,
        pendingEmail: user.pendingEmail,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        locale: user.locale,
        googleLinked: user.googleSub !== null,
        twoFactor: user.totpEnabledAt !== null,
        createdAt: iso(user.createdAt),
        emailVerifiedAt: iso(user.emailVerifiedAt),
        lastLoginAt: iso(user.lastLoginAt),
      },
      profile: profile && {
        birthDate: day(profile.birthDate),
        heightCm: profile.heightCm,
        weightKg: profile.weightKg,
        usualSport: profile.usualSport,
        photo: profile.photoKey !== null,
        guardian: profile.guardian,
      },
      consents: consents.map((c) => ({
        type: c.type,
        granted: c.granted,
        at: iso(c.createdAt),
        document: c.document && `${c.document.type} ${c.document.version} (${c.document.locale})`,
        grantedBy: c.grantedBy && c.grantedBy.id !== userId ? c.grantedBy.fullName : null,
        ip: c.ip,
        deviceId: c.deviceId,
        userAgent: c.userAgent,
      })),
      preferences: user.preferences && {
        calendarColor: user.preferences.calendarColor,
        calendarSize: user.preferences.calendarSize,
        notificationsEnabled: user.preferences.notificationsEnabled,
        soundEnabled: user.preferences.soundEnabled,
        soundName: user.preferences.soundName,
        advanceMinutes: user.preferences.advanceMinutes,
      },
      devices: devices.map((d) => ({
        platform: d.platform,
        createdAt: iso(d.createdAt),
        lastSeenAt: iso(d.lastSeenAt),
      })),
      calendarFeeds: feeds.map((f) => ({
        createdAt: iso(f.createdAt),
        revokedAt: iso(f.revokedAt),
        lastUsedAt: iso(f.lastUsedAt),
      })),
      plans: plans.map((plan) => ({
        id: plan.id,
        status: plan.status,
        goal: plan.goal,
        physio: plan.physio.fullName,
        startDate: day(plan.startDate),
        endDate: day(plan.endDate),
        decision: plan.decision,
        decidedAt: iso(plan.decidedAt),
        phases: plan.phases.map((phase) => ({
          order: phase.order + 1,
          treatment: resolveText(phase.treatment.name, locale),
          startDate: day(phase.startDate),
          durationDays: phase.durationDays,
          weekdays: phase.weekdays,
          suggestedTime: phase.suggestedTime,
          sessions: phase.sessions.map((s) => ({
            date: localDateOf(s.scheduledAt),
            time: localTimeOf(s.scheduledAt),
            status: s.status,
            startedAt: iso(s.startedAt),
            completedAt: iso(s.completedAt),
            exercisesDone: s.exerciseLogs
              .filter((log) => log.done)
              .map((log) => resolveText(log.exercise.title, locale)),
            feedback: s.feedback && {
              rating: s.feedback.rating,
              hasDoubt: s.feedback.hasDoubt,
              comment: s.feedback.comment,
              at: iso(s.feedback.createdAt),
              attachments: s.feedback.attachments.map((a) => ({
                kind: a.kind,
                mimeType: a.mimeType,
                sizeBytes: a.sizeBytes,
                at: iso(a.createdAt),
              })),
            },
          })),
        })),
      })),
      questionnaires: responses.map((r) => ({
        questionnaire: `${resolveText(r.questionnaire.title, locale)} (${r.questionnaire.version})`,
        planId: r.planId,
        submittedAt: iso(r.submittedAt),
        answers: r.answers,
      })),
      alerts: alerts.map((a) => ({
        type: a.type,
        status: a.status,
        createdAt: iso(a.createdAt),
        resolvedAt: iso(a.resolvedAt),
        resolutionAction: a.resolutionAction,
      })),
      messages: (conversation?.messages ?? []).map((m) => ({
        sentAt: iso(m.sentAt),
        from: m.fromStaff ? (m.sender?.fullName ?? APP_NAME) : user.fullName,
        kind: m.kind,
        body: open(m.bodyEnc),
        attachment: m.attachment && { kind: m.attachment.kind, mimeType: m.attachment.mimeType },
        exercise: m.exercise && resolveText(m.exercise.title, locale),
        link: m.linkUrl,
        readAt: iso(m.readAt),
      })),
      teleconsultations: teles.map((t) => ({
        status: t.status,
        origin: t.origin,
        reason: t.reason,
        preferredSlots: t.preferredSlots,
        scheduledAt: t.scheduledAt,
        durationMinutes: t.durationMinutes,
        provider: t.provider,
        meetingUrl: t.meetingUrl,
        physio: t.physio?.fullName ?? null,
        cancelledBy: t.cancelledBy,
        cancelReason: t.cancelReason,
        createdAt: t.createdAt,
        completedAt: t.completedAt,
      })),
      assessments: assessments.map((a) => ({
        kind: a.kind,
        assessedOn: day(a.assessedOn),
        data: a.data,
      })),
      rightsRequests: requests.map((r) => ({
        type: r.type,
        status: r.status,
        message: open(r.messageEnc),
        createdAt: iso(r.createdAt),
        resolvedAt: iso(r.resolvedAt),
        resolution: open(r.resolutionEnc),
      })),
      wards: wards.map((w) => ({
        fullName: w.user.fullName,
        birthDate: day(w.birthDate),
        status: w.user.status,
      })),
      accessLog: accesses.map((entry) => ({
        at: iso(entry.at),
        who: entry.actor?.fullName ?? null,
        role: entry.actorRole,
        action: entry.action,
      })),
      analytics: visits.map((v) => ({ day: day(v.day), screen: v.screen, count: v.count })),
    };

    await this.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'account.export',
      entity: 'User',
      entityId: userId,
      subjectUserId: userId,
      ip: ctx.ip,
      metadata: { format },
    });
    return { data, locale };
  }

  // ---------------------------------------------------------------------------
  // PDF (pdfkit, Helvetica: només caràcters WinAnsi)
  // ---------------------------------------------------------------------------

  async pdf(data: DataExport, locale: Locale): Promise<Buffer> {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `${APP_NAME} · ${PDF_TEXT[locale].title}`, Author: APP_NAME },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve) =>
      doc.on('end', () => resolve(Buffer.concat(chunks))),
    );
    const texts = PDF_TEXT[locale];
    const when = (value: string) =>
      new Date(value).toLocaleString(INTL_LOCALE[locale], { timeZone: APP_TIMEZONE });

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(winAnsi(`${APP_NAME} · ${texts.title}`));
    doc.moveDown(0.3);
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#444444')
      .text(winAnsi(`${texts.generated}: ${when(data.generatedAt)}`))
      .text(winAnsi(texts.intro));
    doc.fillColor('#000000');

    const sections: [keyof typeof texts.sections, unknown][] = [
      ['account', data.account],
      ['profile', data.profile],
      ['consents', data.consents],
      ['plans', data.plans],
      ['questionnaires', data.questionnaires],
      ['assessments', data.assessments],
      ['alerts', data.alerts],
      ['messages', data.messages],
      ['teleconsultations', data.teleconsultations],
      ['rightsRequests', data.rightsRequests],
      ['preferences', data.preferences],
      ['devices', data.devices],
      ['calendarFeeds', data.calendarFeeds],
      ['wards', data.wards],
      ['accessLog', data.accessLog],
      ['analytics', data.analytics],
    ];
    for (const [key, value] of sections) {
      doc.moveDown(1);
      doc.font('Helvetica-Bold').fontSize(14).text(winAnsi(texts.sections[key]));
      doc.moveDown(0.3);
      doc.font('Helvetica').fontSize(9.5);
      const empty = value === null || (Array.isArray(value) && value.length === 0);
      if (empty) {
        doc.fillColor('#666666').text(winAnsi(texts.none)).fillColor('#000000');
        continue;
      }
      this.write(doc, value, 0, when);
    }
    doc.end();
    return done;
  }

  private write(
    doc: PDFKit.PDFDocument,
    value: unknown,
    depth: number,
    when: (value: string) => string,
  ): void {
    const indent = 50 + depth * 14;
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item !== null && typeof item === 'object') {
          doc.font('Helvetica-Bold').text(`${i + 1}.`, indent, undefined, { continued: false });
          doc.font('Helvetica');
          this.write(doc, item, depth + 1, when);
        } else {
          doc.text(winAnsi(`• ${format(item, when)}`), indent);
        }
      });
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (item !== null && typeof item === 'object' && !isPlainList(item)) {
          doc.font('Helvetica-Bold').text(winAnsi(`${key}:`), indent);
          doc.font('Helvetica');
          this.write(doc, item, depth + 1, when);
        } else {
          doc.text(winAnsi(`${key}: ${format(item, when)}`), indent, undefined, {
            width: 495 - depth * 14,
          });
        }
      }
      return;
    }
    doc.text(winAnsi(format(value, when)), indent);
  }
}

const isPlainList = (value: unknown) =>
  Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object');

function format(value: unknown, when: (value: string) => string): string {
  if (value === null || value === undefined) return '–';
  if (Array.isArray(value)) return value.map((v) => format(v, when)).join(', ');
  if (typeof value === 'boolean') return value ? '✓' : '✗';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return when(value);
  return String(value);
}

/** Caràcters que la Helvetica estàndard (WinAnsi) no pot dibuixar → «?». */
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
export function winAnsi(text: string): string {
  return [...text.replace(/✓/g, 'sí').replace(/✗/g, 'no')]
    .map((char) => {
      const code = char.codePointAt(0)!;
      if (char === '\n' || char === '\t') return char;
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) return char;
      return WIN_ANSI_EXTRA.has(char) ? char : '?';
    })
    .join('');
}

const PDF_TEXT: Record<
  Locale,
  {
    title: string;
    generated: string;
    intro: string;
    none: string;
    sections: Record<
      | 'account'
      | 'profile'
      | 'consents'
      | 'plans'
      | 'questionnaires'
      | 'assessments'
      | 'alerts'
      | 'messages'
      | 'teleconsultations'
      | 'rightsRequests'
      | 'preferences'
      | 'devices'
      | 'calendarFeeds'
      | 'wards'
      | 'accessLog'
      | 'analytics',
      string
    >;
  }
> = {
  ca: {
    title: 'Les meves dades',
    generated: 'Generat el',
    intro:
      "Còpia de les dades personals que tenim de tu (art. 15 i 20 del RGPD). La mateixa informació, en format JSON, es pot descarregar des de l'app.",
    none: 'Cap dada.',
    sections: {
      account: 'Compte',
      profile: 'Perfil',
      consents: 'Consentiments',
      plans: 'Plans, sessions i valoracions',
      questionnaires: 'Qüestionaris',
      assessments: 'Valoracions clíniques',
      alerts: 'Avisos al fisioterapeuta',
      messages: 'Xat',
      teleconsultations: 'Tele-consultes',
      rightsRequests: 'Sol·licituds de drets',
      preferences: 'Preferències',
      devices: 'Dispositius amb notificacions',
      calendarFeeds: 'Subscripcions al calendari',
      wards: 'Menors a càrrec',
      accessLog: 'Qui ha accedit a les teves dades',
      analytics: "Ús de l'app (pantalles visitades)",
    },
  },
  es: {
    title: 'Mis datos',
    generated: 'Generado el',
    intro:
      'Copia de los datos personales que tenemos de ti (art. 15 y 20 del RGPD). La misma información, en formato JSON, se puede descargar desde la app.',
    none: 'Ningún dato.',
    sections: {
      account: 'Cuenta',
      profile: 'Perfil',
      consents: 'Consentimientos',
      plans: 'Planes, sesiones y valoraciones',
      questionnaires: 'Cuestionarios',
      assessments: 'Valoraciones clínicas',
      alerts: 'Avisos al fisioterapeuta',
      messages: 'Chat',
      teleconsultations: 'Teleconsultas',
      rightsRequests: 'Solicitudes de derechos',
      preferences: 'Preferencias',
      devices: 'Dispositivos con notificaciones',
      calendarFeeds: 'Suscripciones al calendario',
      wards: 'Menores a cargo',
      accessLog: 'Quién ha accedido a tus datos',
      analytics: 'Uso de la app (pantallas visitadas)',
    },
  },
  en: {
    title: 'My data',
    generated: 'Generated on',
    intro:
      'A copy of the personal data we hold about you (GDPR art. 15 and 20). The same information can be downloaded in JSON format from the app.',
    none: 'No data.',
    sections: {
      account: 'Account',
      profile: 'Profile',
      consents: 'Consents',
      plans: 'Plans, sessions and ratings',
      questionnaires: 'Questionnaires',
      assessments: 'Clinical assessments',
      alerts: 'Alerts to your physiotherapist',
      messages: 'Chat',
      teleconsultations: 'Teleconsultations',
      rightsRequests: 'Rights requests',
      preferences: 'Preferences',
      devices: 'Devices with notifications',
      calendarFeeds: 'Calendar subscriptions',
      wards: 'Minors in your care',
      accessLog: 'Who has accessed your data',
      analytics: 'App usage (screens visited)',
    },
  },
};
