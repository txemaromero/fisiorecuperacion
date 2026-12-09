import { MODULE_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import {
  HEALTH_RECORD_CONNECTOR,
  type HealthRecordConnector,
  IntegrationsModule,
  NoopHealthRecordConnector,
} from './health-record-connector';

describe('HealthRecordConnector (extension point)', () => {
  it('is disabled until an integration is configured', async () => {
    const connector: HealthRecordConnector = new NoopHealthRecordConnector();
    expect(connector.enabled).toBe(false);
    expect(await connector.findPatientByCip('ABCD1234567890')).toBeNull();
    expect(await connector.conditions('Patient/1')).toEqual([]);
    await expect(connector.publish('Patient/1', [{ resourceType: 'CarePlan' }])).resolves.toBe(
      undefined,
    );
  });

  it('is provided (and exported) with the Noop implementation', () => {
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      IntegrationsModule,
    ) as unknown[];
    expect(providers).toEqual([
      { provide: HEALTH_RECORD_CONNECTOR, useClass: NoopHealthRecordConnector },
    ]);
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, IntegrationsModule)).toEqual([
      HEALTH_RECORD_CONNECTOR,
    ]);
  });
});
