import { Component, computed, type ElementRef, inject, signal, viewChild } from '@angular/core';
import {
  advanceLabel,
  NOTIFICATION_ADVANCES,
  NOTIFICATION_SOUND_LABELS,
  NOTIFICATION_SOUNDS,
  type UserPreferences,
} from '@e-rehab/shared';
import { ToastController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { errorMessage } from '../core/api-error';
import { PreferencesStore } from '../core/preferences.store';
import { activeLocale, I18n, tr } from '../i18n/i18n.service';
import { type EnableResult, ReminderScheduler } from './reminder-scheduler';

/** Missatge per a cada resultat d'activar les notificacions. */
export function enableMessage(result: EnableResult, advanceMinutes: number): string {
  switch (result) {
    case 'enabled':
      return tr('notifications.enable.enabled', {
        advance: advanceLabel(advanceMinutes, activeLocale()),
      });
    case 'denied':
      return tr('notifications.enable.denied');
    default:
      return tr('notifications.enable.unsupported');
  }
}

let nextId = 0;

/**
 * Preferències dels recordatoris (RF-10, RF-13, ADR-048): notificacions, so, to i antelació. Es fa servir
 * al Calendari i a la Configuració: cada instància té el seu id de títol, i `focusTitle()` hi porta.
 */
@Component({
  selector: 'er-notification-settings',
  imports: [TranslatePipe],
  template: `
    <section [attr.aria-labelledby]="titleId" class="settings">
      <h2 #title class="er-section-title er-notifications-title" [id]="titleId" tabindex="-1">
        {{ 'notifications.settings.title' | translate }}
      </h2>
      <label class="switch">
        <input
          type="checkbox"
          role="switch"
          [checked]="scheduler.active()"
          [disabled]="busy()"
          (change)="toggle($event)"
        />
        {{ 'notifications.settings.reminders' | translate }}
      </label>
      @if (scheduler.permission() === 'denied') {
        <p class="note" role="note">{{ 'notifications.settings.blocked' | translate }}</p>
      }
      @if (prefs().notificationsEnabled) {
        <fieldset>
          <legend>{{ 'notifications.settings.advance' | translate }}</legend>
          <div class="options">
            @for (minutes of advances; track minutes) {
              <label class="option">
                <input
                  type="radio"
                  [name]="titleId + '-advance'"
                  [value]="minutes"
                  [checked]="prefs().advanceMinutes === minutes"
                  (change)="save({ advanceMinutes: minutes })"
                />
                {{ advanceText(minutes) }}
              </label>
            }
          </div>
        </fieldset>
        <label class="switch">
          <input
            type="checkbox"
            role="switch"
            [checked]="prefs().soundEnabled"
            (change)="save({ soundEnabled: checked($event) })"
          />
          {{ 'notifications.settings.sound' | translate }}
        </label>
        @if (prefs().soundEnabled) {
          <fieldset>
            <legend>{{ 'notifications.settings.tone' | translate }}</legend>
            <div class="options">
              @for (sound of sounds; track sound) {
                <label class="option">
                  <input
                    type="radio"
                    [name]="titleId + '-sound'"
                    [value]="sound"
                    [checked]="prefs().soundName === sound"
                    (change)="save({ soundName: sound })"
                  />
                  {{ soundLabels()[sound] }}
                </label>
              }
            </div>
          </fieldset>
        }
      }
    </section>
  `,
  styles: `
    .settings {
      display: grid;
      gap: 0.75rem;
    }
    .er-section-title:focus {
      outline: none;
    }
    .switch,
    .option {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 44px;
      font-weight: 600;
    }
    input {
      width: 1.25rem;
      height: 1.25rem;
      accent-color: #ffffff;
      flex-shrink: 0;
    }
    input:focus-visible {
      outline: 3px solid #ffd54f;
      outline-offset: 2px;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      margin-bottom: 0.25rem;
      font-weight: 700;
    }
    .options {
      display: flex;
      flex-wrap: wrap;
      gap: 0 1rem;
    }
    .note {
      margin: 0;
    }
  `,
})
export class NotificationSettingsComponent {
  protected readonly scheduler = inject(ReminderScheduler);
  private readonly preferences = inject(PreferencesStore);
  private readonly toasts = inject(ToastController);
  private readonly i18n = inject(I18n);
  protected readonly prefs = this.preferences.prefs;
  protected readonly advances = NOTIFICATION_ADVANCES;
  protected readonly sounds = NOTIFICATION_SOUNDS;
  protected readonly soundLabels = computed(() => NOTIFICATION_SOUND_LABELS[this.i18n.lang()]);
  protected readonly busy = signal(false);
  /**
   * Id del títol (i nom dels grups d'opcions), únic per instància: el component pot ser a més d'una
   * pàgina alhora (Ionic les manté al DOM).
   */
  protected readonly titleId = `er-notifications-title-${nextId++}`;
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  /** Porta el focus (i la vista) al títol de la secció, p. ex., des de la campaneta del calendari. */
  focusTitle(): void {
    const title = this.title().nativeElement;
    title.scrollIntoView({ behavior: 'smooth', block: 'start' });
    title.focus({ preventScroll: true });
  }

  protected advanceText(minutes: number): string {
    return advanceLabel(minutes, this.i18n.lang());
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected async toggle(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    this.busy.set(true);
    try {
      if (input.checked) {
        const result = await this.scheduler.enable();
        if (result !== 'enabled') input.checked = false;
        await this.notify(enableMessage(result, this.prefs().advanceMinutes));
      } else {
        await this.scheduler.disable();
        await this.notify(this.i18n.t('notifications.settings.disabled'));
      }
    } catch (error) {
      input.checked = this.scheduler.active();
      await this.notify(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected async save(change: Partial<UserPreferences>): Promise<void> {
    try {
      await this.preferences.save(change);
    } catch (error) {
      await this.notify(errorMessage(error));
    }
  }

  private async notify(message: string): Promise<void> {
    const toast = await this.toasts.create({
      message,
      duration: 3500,
      position: 'top',
      color: 'dark',
    });
    await toast.present();
  }
}
