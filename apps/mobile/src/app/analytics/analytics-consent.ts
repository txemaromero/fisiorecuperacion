import { Injectable } from '@angular/core';
import { ConsentType, type ConsentsResponse } from '@e-rehab/shared';
import { Subject } from 'rxjs';

/** El consentiment opcional `ANALYTICS` és vigent (si no hi és, no s'ha donat mai). */
export function analyticsGranted(response: ConsentsResponse): boolean {
  return response.consents.some((c) => c.type === ConsentType.ANALYTICS && c.granted);
}

/**
 * Pont entre les crides a `/me/consents` (que fa `AccountApi`) i l'analítica (ADR-073): cada resposta
 * informa de l'estat vigent del consentiment `ANALYTICS` de la persona que té la sessió. No depèn de res,
 * perquè `AccountApi` el pugui fer servir sense arrencar el comptador.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsConsent {
  private readonly subject = new Subject<boolean>();
  /** Estat del consentiment `ANALYTICS` cada cop que es llegeix o es canvia. */
  readonly changes = this.subject.asObservable();

  report(response: ConsentsResponse): void {
    this.subject.next(analyticsGranted(response));
  }
}
