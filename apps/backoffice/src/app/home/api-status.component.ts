import { httpResource } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { HealthResponse } from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { API_BASE_URL } from '../core/api';

/** Estat de l'API (a través del proxy `/api`). */
@Component({
  selector: 'er-api-status',
  imports: [MatProgressSpinnerModule, TranslatePipe],
  template: `
    <p class="status" role="status" aria-live="polite">
      {{ 'home.apiStatus.label' | translate }}
      <span data-testid="api-status">
        @if (health.isLoading()) {
          <mat-spinner diameter="16" [attr.aria-label]="'home.apiStatus.checking' | translate" />
        } @else if (health.error() || health.value()?.status !== 'ok') {
          {{ 'home.apiStatus.unavailable' | translate }}
        } @else {
          {{ 'home.apiStatus.ok' | translate: { version: health.value()?.version ?? '' } }}
        }
      </span>
    </p>
  `,
  styles: `
    .status {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      justify-content: center;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ApiStatusComponent {
  private readonly apiBaseUrl = inject(API_BASE_URL);
  protected readonly health = httpResource<HealthResponse>(() => `${this.apiBaseUrl}/health`);
}
