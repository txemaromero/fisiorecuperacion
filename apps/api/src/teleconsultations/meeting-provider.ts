import { Injectable } from '@nestjs/common';
import { MeetingProviderKind, meetingUrlMatches } from '@e-rehab/shared';

export interface MeetingLinkRequest {
  teleconsultationId: string;
  scheduledAt: Date;
  durationMinutes: number;
  topic: string;
}

/**
 * Proveïdor de videotrucades (RF-11, ADR-042). La tele-consulta no integra cap SDK de vídeo: només
 * redirigeix a l'enllaç. Avui els enllaços s'introdueixen a mà; una implementació amb l'API de Zoom o de
 * Google podrà crear-los sola (`createLink`) sense canviar la resta.
 */
export interface MeetingProvider {
  readonly kind: MeetingProviderKind;
  /** L'enllaç introduït a mà és vàlid per a aquest proveïdor. */
  accepts(url: string): boolean;
  /** Crea la reunió automàticament; `null` si cal introduir l'enllaç a mà. */
  createLink(request: MeetingLinkRequest): Promise<string | null>;
}

/** Implementació inicial: enllaç a mà, validat pel proveïdor (Zoom, Meet o qualsevol https). */
export class ManualMeetingProvider implements MeetingProvider {
  constructor(readonly kind: MeetingProviderKind) {}

  accepts(url: string): boolean {
    return meetingUrlMatches(this.kind, url);
  }

  createLink(): Promise<string | null> {
    return Promise.resolve(null);
  }
}

@Injectable()
export class MeetingProviders {
  private readonly providers = new Map<MeetingProviderKind, MeetingProvider>(
    Object.values(MeetingProviderKind).map((kind) => [kind, new ManualMeetingProvider(kind)]),
  );

  get(kind: MeetingProviderKind): MeetingProvider {
    return this.providers.get(kind)!;
  }
}
