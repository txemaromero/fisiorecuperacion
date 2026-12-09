/*
 * Tele-fisioteràpia (RF-11, RF-BO-4, ADR-041 a ADR-043): tipus compartits per l'API, l'app i el
 * backoffice.
 */

export const TeleconsultationStatus = {
  REQUESTED: 'REQUESTED',
  SCHEDULED: 'SCHEDULED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  NO_SHOW: 'NO_SHOW',
} as const;
export type TeleconsultationStatus =
  (typeof TeleconsultationStatus)[keyof typeof TeleconsultationStatus];

export const TeleconsultationParty = { PATIENT: 'PATIENT', STAFF: 'STAFF' } as const;
export type TeleconsultationParty =
  (typeof TeleconsultationParty)[keyof typeof TeleconsultationParty];

export const MeetingProviderKind = { ZOOM: 'ZOOM', MEET: 'MEET', OTHER: 'OTHER' } as const;
export type MeetingProviderKind = (typeof MeetingProviderKind)[keyof typeof MeetingProviderKind];

export const MEETING_PROVIDER_CA: Record<MeetingProviderKind, string> = {
  ZOOM: 'Zoom',
  MEET: 'Google Meet',
  OTHER: 'Altre',
};

export const TELECONSULTATION_STATUS_CA: Record<TeleconsultationStatus, string> = {
  REQUESTED: 'Pendent de confirmar',
  SCHEDULED: 'Programada',
  COMPLETED: 'Feta',
  CANCELLED: 'Cancel·lada',
  NO_SHOW: 'No presentat',
};

/** Transicions permeses (ADR-041). SCHEDULED → SCHEDULED és reprogramar. */
export const TELECONSULTATION_TRANSITIONS: Readonly<
  Record<TeleconsultationStatus, readonly TeleconsultationStatus[]>
> = {
  REQUESTED: ['SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['SCHEDULED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function canTransitionTeleconsultation(
  from: TeleconsultationStatus,
  to: TeleconsultationStatus,
): boolean {
  return TELECONSULTATION_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------
// Franges preferides
// ---------------------------------------------------------------------------

export const SlotPeriod = { MORNING: 'MORNING', MIDDAY: 'MIDDAY', AFTERNOON: 'AFTERNOON' } as const;
export type SlotPeriod = (typeof SlotPeriod)[keyof typeof SlotPeriod];

export const SLOT_PERIOD_CA: Record<SlotPeriod, string> = {
  MORNING: 'Matí (9–13 h)',
  MIDDAY: 'Migdia (13–16 h)',
  AFTERNOON: 'Tarda (16–20 h)',
};

export interface PreferredSlot {
  /** AAAA-MM-DD (hora de Madrid). */
  date: string;
  period: SlotPeriod;
}

export const MAX_PREFERRED_SLOTS = 3;
/** Fins a quants dies endavant es poden proposar franges. */
export const PREFERRED_SLOT_DAYS = 14;

// ---------------------------------------------------------------------------
// Finestra per connectar-se i enllaços (ADR-042)
// ---------------------------------------------------------------------------

export const JOIN_OPENS_BEFORE_MINUTES = 10;
export const JOIN_CLOSES_AFTER_MINUTES = 15;

export function joinWindow(
  scheduledAt: string | Date,
  durationMinutes: number,
): { opensAt: Date; closesAt: Date } {
  const start = new Date(scheduledAt).getTime();
  return {
    opensAt: new Date(start - JOIN_OPENS_BEFORE_MINUTES * 60_000),
    closesAt: new Date(start + (durationMinutes + JOIN_CLOSES_AFTER_MINUTES) * 60_000),
  };
}

/** Es pot prémer «Unir-se»: programada, amb enllaç i dins de la finestra. */
export function canJoin(
  consultation: Pick<
    TeleconsultationView,
    'status' | 'scheduledAt' | 'durationMinutes' | 'meetingUrl'
  >,
  now: Date,
): boolean {
  if (
    consultation.status !== 'SCHEDULED' ||
    !consultation.scheduledAt ||
    !consultation.meetingUrl
  ) {
    return false;
  }
  const { opensAt, closesAt } = joinWindow(consultation.scheduledAt, consultation.durationMinutes);
  return now >= opensAt && now <= closesAt;
}

const MEET_PATH = /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
/** https://host[:port][/camí][?consulta][#fragment], sense usuari ni contrasenya (sense `@`). */
const HTTPS_URL = /^https:\/\/([a-z0-9.-]+)(?::\d{1,5})?(\/[^\s?#]*)?(\?[^\s#]*)?(#\S*)?$/i;

/** L'enllaç és https i del proveïdor triat (Zoom: *.zoom.us; Meet: meet.google.com/xxx-xxxx-xxx). */
export function meetingUrlMatches(provider: MeetingProviderKind, url: string): boolean {
  const match = HTTPS_URL.exec(url.trim());
  if (!match) return false;
  const host = match[1]!.toLowerCase();
  const path = match[2] ?? '/';
  switch (provider) {
    case 'ZOOM':
      return host === 'zoom.us' || host.endsWith('.zoom.us');
    case 'MEET':
      return host === 'meet.google.com' && MEET_PATH.test(path);
    default:
      return host.includes('.');
  }
}

// ---------------------------------------------------------------------------
// Vistes i peticions
// ---------------------------------------------------------------------------

export interface TeleconsultationView {
  id: string;
  status: TeleconsultationStatus;
  origin: TeleconsultationParty;
  reason: string;
  preferredSlots: PreferredSlot[];
  scheduledAt: string | null;
  /** Data i hora locals de Madrid (si està programada). */
  localDate: string | null;
  localTime: string | null;
  durationMinutes: number;
  provider: MeetingProviderKind | null;
  meetingUrl: string | null;
  patient: { id: string; fullName: string };
  physio: { id: string; fullName: string } | null;
  cancelledBy: TeleconsultationParty | null;
  cancelReason: string | null;
  /** Notes del resultat: només les veu l'equip. */
  outcomeNotes: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface RequestTeleconsultationInput {
  reason: string;
  preferredSlots: PreferredSlot[];
}

export interface ScheduleTeleconsultationInput {
  /** AAAA-MM-DD i HH:mm, hora de Madrid. */
  date: string;
  time: string;
  durationMinutes: number;
  provider: MeetingProviderKind;
  meetingUrl: string;
}

export interface ProposeTeleconsultationInput extends ScheduleTeleconsultationInput {
  patientId: string;
  reason: string;
}

export interface TeleconsultationOutcomeInput {
  status: 'COMPLETED' | 'NO_SHOW';
  notes?: string;
}

export const TELECONSULTATION_REASON_MAX = 1000;
export const TELECONSULTATION_DURATIONS = [15, 30, 45, 60] as const;
