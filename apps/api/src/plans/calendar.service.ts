import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  APP_NAME,
  ApiErrorCode,
  type CalendarFeedInfo,
  type CalendarSize,
  DEFAULT_LOCALE,
  DEFAULT_USER_PREFERENCES,
  type Locale,
  type NotificationAdvance,
  type NotificationSound,
  type UserPreferences,
} from '@e-rehab/shared';
import { ApiException } from '../common/api-exception';
import type { Env } from '../config/env';
import { generateToken, hashToken } from '../crypto/secure-token';
import { PrismaService } from '../prisma/prisma.service';
import { Clock } from '../jobs/clock';
import type { PreferencesDto } from './dto/plans.dto';
import { buildIcs, type IcsEvent } from './ics';
import { sessionInclude, sessionView } from './plan-views';

/** Durada orientativa d'una sessió al calendari extern. */
const SESSION_MINUTES = 30;
/** Les sessions passades només s'exporten un temps (el calendari no creix sense límit). */
const PAST_DAYS = 60;

/** Textos del calendari extern, en l'idioma del compte (els botons es diuen com a l'app). */
const ICS_TEXTS: Record<
  Locale,
  {
    session: (phase: number | null) => string;
    tele: (physio: string | null) => string;
    teleDescription: string;
  }
> = {
  ca: {
    session: (phase) =>
      `Sessió d'exercicis${phase ? ` (fase ${phase})` : ''}. Obre l'app per començar-la.`,
    tele: (physio) => `Tele-consulta amb ${physio ?? "l'equip"}`,
    teleDescription:
      "Tele-consulta per videotrucada. A l'hora acordada, obre l'app i prem «Unir-se».",
  },
  es: {
    session: (phase) =>
      `Sesión de ejercicios${phase ? ` (fase ${phase})` : ''}. Abre la app para empezarla.`,
    tele: (physio) => `Teleconsulta con ${physio ?? 'el equipo'}`,
    teleDescription:
      'Teleconsulta por videollamada. A la hora acordada, abre la app y pulsa «Unirse».',
  },
  en: {
    session: (phase) =>
      `Exercise session${phase ? ` (phase ${phase})` : ''}. Open the app to start it.`,
    tele: (physio) => `Teleconsultation with ${physio ?? 'the team'}`,
    teleDescription: 'Video teleconsultation. At the agreed time, open the app and tap “Join”.',
  },
};

interface PreferencesRow {
  calendarColor: string;
  calendarSize: string;
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  soundName: string;
  advanceMinutes: number;
}

const preferencesView = (row: PreferencesRow): UserPreferences => ({
  calendarColor: row.calendarColor,
  calendarSize: row.calendarSize as CalendarSize,
  notificationsEnabled: row.notificationsEnabled,
  soundEnabled: row.soundEnabled,
  soundName: row.soundName as NotificationSound,
  advanceMinutes: row.advanceMinutes as NotificationAdvance,
});

/** Calendari extern (ICS) i preferències del calendari de l'app (RF-10, ADR-033). */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {}

  /** Calendari iCalendar amb les sessions del pacient, en l'idioma del seu compte. */
  async ics(patientId: string): Promise<string> {
    const now = this.clock.now();
    const owner = await this.prisma.user.findUnique({
      where: { id: patientId },
      select: { locale: true },
    });
    const locale: Locale = owner?.locale ?? DEFAULT_LOCALE;
    const texts = ICS_TEXTS[locale];
    const sessions = await this.prisma.scheduledSession.findMany({
      where: {
        patientId,
        scheduledAt: { gte: new Date(now.getTime() - PAST_DAYS * 86_400_000) },
      },
      include: sessionInclude,
      orderBy: { scheduledAt: 'asc' },
    });
    const app = this.config.get('APP_PUBLIC_URL', { infer: true });
    const events: IcsEvent[] = sessions.map((session) => {
      const view = sessionView(session, locale);
      return {
        uid: `${session.id}@e-rehab`,
        start: session.scheduledAt,
        durationMinutes: SESSION_MINUTES,
        summary: `${APP_NAME} · ${view.treatment.name}`,
        description: texts.session(view.treatment.phase),
        url: `${app}/sessio/${session.id}`,
        cancelled: session.status === 'SKIPPED',
      };
    });
    // Tele-consultes programades (o cancel·lades): amb l'enllaç a l'app, no el de la reunió.
    const teleconsultations = await this.prisma.teleconsultation.findMany({
      where: {
        patientId,
        status: { in: ['SCHEDULED', 'CANCELLED'] },
        scheduledAt: { gte: new Date(now.getTime() - PAST_DAYS * 86_400_000) },
      },
      include: { physio: { select: { fullName: true } } },
      orderBy: { scheduledAt: 'asc' },
    });
    for (const tele of teleconsultations) {
      events.push({
        uid: `tele-${tele.id}@e-rehab`,
        start: tele.scheduledAt!,
        durationMinutes: tele.durationMinutes,
        summary: `${APP_NAME} · ${texts.tele(tele.physio?.fullName ?? null)}`,
        description: texts.teleDescription,
        url: `${app}/tabs/tele-fisio`,
        cancelled: tele.status === 'CANCELLED',
      });
    }
    events.sort((a, b) => a.start.getTime() - b.start.getTime());
    return buildIcs(events, { name: APP_NAME, now });
  }

  async feedInfo(userId: string): Promise<CalendarFeedInfo> {
    const token = await this.prisma.calendarFeedToken.findFirst({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return { active: token !== null, createdAt: token?.createdAt.toISOString() ?? null };
  }

  /** Crea l'enllaç de subscripció i revoca l'anterior (només n'hi ha un d'actiu). */
  async createFeed(userId: string): Promise<CalendarFeedInfo> {
    const token = generateToken();
    const now = this.clock.now();
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.calendarFeedToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return tx.calendarFeedToken.create({ data: { userId, tokenHash: hashToken(token) } });
    });
    const api = this.config.get('API_PUBLIC_URL', { infer: true });
    return {
      active: true,
      createdAt: created.createdAt.toISOString(),
      url: `${api}/calendar/feed/${token}.ics`,
    };
  }

  async revokeFeed(userId: string): Promise<CalendarFeedInfo> {
    await this.prisma.calendarFeedToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
    return { active: false, createdAt: null };
  }

  /** Feed públic: el token és l'única credencial (256 bits, revocable). */
  async feed(token: string): Promise<string> {
    const found = await this.prisma.calendarFeedToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { select: { status: true } } },
    });
    if (!found || found.revokedAt || found.user.status !== 'ACTIVE') {
      throw new ApiException(HttpStatus.NOT_FOUND, ApiErrorCode.NOT_FOUND, {
        ca: 'Calendari no trobat',
        es: 'Calendario no encontrado',
        en: 'Calendar not found',
      });
    }
    await this.prisma.calendarFeedToken.update({
      where: { id: found.id },
      data: { lastUsedAt: this.clock.now() },
    });
    return this.ics(found.userId);
  }

  async preferences(userId: string): Promise<UserPreferences> {
    const prefs = await this.prisma.notificationPreference.findUnique({ where: { userId } });
    return prefs ? preferencesView(prefs) : DEFAULT_USER_PREFERENCES;
  }

  /** Només es canvien els camps que arriben (el calendari i les notificacions es desen per separat). */
  async updatePreferences(userId: string, dto: PreferencesDto): Promise<UserPreferences> {
    const changes = {
      calendarColor: dto.calendarColor,
      calendarSize: dto.calendarSize,
      notificationsEnabled: dto.notificationsEnabled,
      soundEnabled: dto.soundEnabled,
      soundName: dto.soundName,
      advanceMinutes: dto.advanceMinutes,
    };
    const prefs = await this.prisma.notificationPreference.upsert({
      where: { userId },
      update: changes,
      create: {
        userId,
        ...DEFAULT_USER_PREFERENCES,
        ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
      },
    });
    return preferencesView(prefs);
  }
}
