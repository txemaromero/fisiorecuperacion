import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { type ConsentType, requiresGuardian } from '@e-rehab/shared';
import { IonButton, IonContent, IonNote } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { AuthStore } from '../core/auth/auth.store';
import { ScreenHeaderComponent } from '../ui/screen-header.component';
import { ConsentChecklistComponent, requiredAccepted } from './consent-checklist.component';
import { LegalService } from './legal.service';

/**
 * Hi ha una versió nova d'algun text legal obligatori (o s'ha revocat un consentiment): cal tornar-lo
 * a acceptar per continuar (RF-02). Els menors depenen del tutor.
 */
@Component({
  selector: 'er-consents-review',
  imports: [
    IonContent,
    IonButton,
    IonNote,
    ScreenHeaderComponent,
    ConsentChecklistComponent,
    TranslatePipe,
  ],
  template: `
    <er-screen-header [title]="'legal.review.title' | translate" backHref="/tabs/inici" />
    <ion-content class="ion-padding">
      <div class="er-form">
        @if (minor()) {
          <p role="status">{{ 'legal.review.minor' | translate }}</p>
        } @else if (pending().length === 0) {
          <p role="status">{{ 'legal.review.nothing' | translate }}</p>
          <ion-button expand="block" (click)="continue()">{{
            'legal.review.continue' | translate
          }}</ion-button>
        } @else {
          <p>{{ 'legal.review.intro' | translate }}</p>
          <er-consent-checklist [types]="pending()" [(value)]="accepted" />
          @if (error()) {
            <ion-note color="danger" role="alert">{{ error() }}</ion-note>
          }
          <ion-button expand="block" [disabled]="busy() || !canSubmit()" (click)="submit()">{{
            'legal.review.accept' | translate
          }}</ion-button>
        }
      </div>
    </ion-content>
  `,
})
export class ConsentsReviewPage {
  readonly redirect = input<string>('');

  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly legal = inject(LegalService);
  private readonly store = inject(AuthStore);
  private readonly router = inject(Router);

  protected readonly pending = computed<readonly ConsentType[]>(() => this.store.pendingConsents());
  protected readonly minor = computed(() => {
    const birthDate = this.store.me()?.patient?.birthDate;
    return birthDate ? requiresGuardian(new Date(`${birthDate}T00:00:00Z`)) : false;
  });
  readonly accepted = signal<Partial<Record<ConsentType, boolean>>>({});
  protected readonly canSubmit = computed(() => requiredAccepted(this.pending(), this.accepted()));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const consents = this.legal.decisions(this.accepted(), await this.legal.current());
      await firstValueFrom(this.http.post(`${this.api}/me/consents`, { consents }));
      await this.store.loadMe();
      await this.continue();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async continue(): Promise<void> {
    await this.router.navigateByUrl(this.redirect() || '/tabs/inici', { replaceUrl: true });
  }
}
