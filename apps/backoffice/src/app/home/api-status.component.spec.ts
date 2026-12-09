import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { HealthResponse } from '@e-rehab/shared';
import { provideI18nTesting } from '../i18n/testing';
import { ApiStatusComponent } from './api-status.component';

describe('ApiStatusComponent', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ApiStatusComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideI18nTesting()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(respond: (url: string) => void): Promise<string> {
    const fixture = TestBed.createComponent(ApiStatusComponent);
    fixture.detectChanges();
    TestBed.tick();
    respond('/api/health');
    await fixture.whenStable();
    fixture.detectChanges();
    const status = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="api-status"]',
    );
    return status?.textContent?.trim() ?? '';
  }

  it('shows OK and the version when the API is healthy', async () => {
    const body: HealthResponse = {
      status: 'ok',
      service: 'e-rehab-api',
      version: '1.0.0',
      uptimeSeconds: 1,
      timestamp: new Date().toISOString(),
    };
    const text = await render((url) => http.expectOne(url).flush(body));
    expect(text).toBe('OK · versió 1.0.0');
  });

  it('shows "No disponible" when the API fails', async () => {
    const text = await render((url) =>
      http.expectOne(url).flush('down', { status: 503, statusText: 'Service Unavailable' }),
    );
    expect(text).toBe('No disponible');
  });
});
