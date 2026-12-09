import { Global, Injectable, Module } from '@nestjs/common';

/**
 * Punt d'extensió per a la història clínica pública (ADR-075): La Meva Salut, la
 * identificació amb el CIP i la interoperabilitat HL7 FHIR amb els sistemes del CatSalut.
 *
 * **No hi ha cap implementació.** Aquesta interfície fixa el contracte que n'hauria de complir una:
 * - S'injecta amb el token `HEALTH_RECORD_CONNECTOR` i, mentre no n'hi hagi cap, és
 *   `NoopHealthRecordConnector` (`enabled: false`).
 * - Treballa amb recursos FHIR R4 (`Patient`, `Condition`, `CarePlan`, `Observation`) com a JSON pla;
 *   l'API no en depèn de cap llibreria.
 * - Cada intercanvi s'hauria d'auditar com qualsevol accés a dades de salut (ADR-021) i demanar el
 *   consentiment explícit de la persona.
 */
export interface HealthRecordConnector {
  /** Cert si hi ha una integració configurada. */
  readonly enabled: boolean;
  /** Nom del sistema extern (p. ex., `la-meva-salut`). */
  readonly system: string;
  /** Busca la persona pel CIP (codi d'identificació personal del CatSalut). */
  findPatientByCip(cip: string): Promise<FhirResource | null>;
  /** Diagnòstics actius (recursos `Condition`) per completar l'historial de lesions. */
  conditions(patientRef: string): Promise<FhirResource[]>;
  /** Publica el pla de tractament (`CarePlan`) i les valoracions (`Observation`) al sistema extern. */
  publish(patientRef: string, resources: readonly FhirResource[]): Promise<void>;
}

/** Recurs FHIR R4 com a JSON pla (`resourceType` i la resta de camps). */
export interface FhirResource {
  resourceType: string;
  id?: string;
  [field: string]: unknown;
}

export const HEALTH_RECORD_CONNECTOR = Symbol('HEALTH_RECORD_CONNECTOR');

/** Sense integració: no troba res i no publica res. */
@Injectable()
export class NoopHealthRecordConnector implements HealthRecordConnector {
  readonly enabled = false;
  readonly system = 'none';

  findPatientByCip(): Promise<FhirResource | null> {
    return Promise.resolve(null);
  }

  conditions(): Promise<FhirResource[]> {
    return Promise.resolve([]);
  }

  publish(): Promise<void> {
    return Promise.resolve();
  }
}

/** Mòdul global perquè qualsevol servei pugui injectar el connector quan n'hi hagi un. */
@Global()
@Module({
  providers: [{ provide: HEALTH_RECORD_CONNECTOR, useClass: NoopHealthRecordConnector }],
  exports: [HEALTH_RECORD_CONNECTOR],
})
export class IntegrationsModule {}
