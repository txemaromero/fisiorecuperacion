import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import type { TeleconsultationView } from '@e-rehab/shared';
import { AuthStore } from '../core/auth/auth.store';
import { PreferencesStore } from '../core/preferences.store';
import { I18n } from '../i18n/i18n.service';
import { withPending } from '../offline/offline-resolvers';
import { OfflineStore } from '../offline/offline-store';
import { SyncQueue } from '../offline/sync-queue';
import { TeleApi } from '../tele/tele.api';
import { LocalNotifier, type NotificationPermission } from './local-notifier';
import { PushRegistrar } from './push-registrar';
import { plannedReminders } from './reminders';

/** Resultat d'activar les notificacions (campaneta del calendari). */
export type EnableResult = 'enabled' | 'denied' | 'unsupported';

/**
 * Recordatoris al dispositiu (RF-10, ADR-048): es programen a partir de les dades desades (el paquet
 * sense connexió i les tele-consultes), de manera que funcionen sense connexió. Es reprogramen quan
 * canvien les sessions, les tele-consultes, les preferències o l'idioma, i en tornar a la app.
 */
@Injectable({ providedIn: 'root' })
export class ReminderScheduler {
  private readonly notifier = inject(LocalNotifier);
  private readonly preferences = inject(PreferencesStore);
  private readonly auth = inject(AuthStore);
  private readonly offline = inject(OfflineStore);
  private readonly queue = inject(SyncQueue);
  private readonly tele = inject(TeleApi);
  private readonly push = inject(PushRegistrar);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);

  readonly permission = signal<NotificationPermission>('prompt');
  /** Les notificacions estan activades i el dispositiu les permet. */
  readonly active = computed(
    () => this.preferences.prefs().notificationsEnabled && this.permission() === 'granted',
  );
  /** Recordatoris programats ara mateix. */
  readonly scheduled = signal(0);

  private teleconsultations: TeleconsultationView[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    void this.notifier.permission().then((p) => this.permission.set(p));
    this.notifier.onOpen((route) => void this.router.navigateByUrl(route));
    this.auth.onLogout(() => this.clear());

    effect(() => {
      const patient = this.auth.user()?.role === 'PATIENT';
      // Dependències: es reprograma quan canvia qualsevol d'aquestes dades.
      this.preferences.prefs();
      this.preferences.loaded();
      this.permission();
      this.offline.bundle();
      this.queue.pending();
      this.tele.changes();
      // Els textos dels recordatoris són en l'idioma de la app.
      this.i18n.lang();
      untracked(() => this.schedule(patient));
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        void this.notifier.permission().then((p) => this.permission.set(p));
        this.schedule(this.auth.user()?.role === 'PATIENT');
      });
    }
  }

  /** Campaneta «Activa les notificacions»: demana el permís i desa la preferència. */
  async enable(): Promise<EnableResult> {
    const permission = await this.notifier.requestPermission();
    this.permission.set(permission);
    if (permission === 'denied') return 'denied';
    if (permission !== 'granted') return 'unsupported';
    await this.preferences.save({ notificationsEnabled: true });
    void this.push.register();
    return 'enabled';
  }

  async disable(): Promise<void> {
    await this.preferences.save({ notificationsEnabled: false });
    void this.push.unregister();
  }

  /** En tancar la sessió: fora els recordatoris del dispositiu. */
  async clear(): Promise<void> {
    await this.push.unregister();
    await this.notifier.cancelAll();
    this.scheduled.set(0);
  }

  /** Agrupa els canvis seguits en una sola reprogramació. */
  private schedule(patient: boolean): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.reschedule(patient);
    }, 300);
  }

  private async reschedule(patient: boolean): Promise<void> {
    if (!patient || !this.preferences.loaded()) return;
    if (!this.active()) {
      await this.notifier.cancelAll();
      this.scheduled.set(0);
      return;
    }
    try {
      this.teleconsultations = await this.tele.list();
    } catch {
      // Sense connexió i sense còpia: es fan servir les que ja es coneixien.
    }
    const pending = this.queue.pending();
    const prefs = this.preferences.prefs();
    const reminders = plannedReminders({
      sessions: (this.offline.bundle()?.sessions ?? []).map((s) => withPending(s, pending)),
      teleconsultations: this.teleconsultations,
      advanceMinutes: prefs.advanceMinutes,
      now: new Date(),
    });
    try {
      await this.notifier.replace(reminders, {
        enabled: prefs.soundEnabled,
        name: prefs.soundName,
      });
      this.scheduled.set(reminders.length);
    } catch {
      this.scheduled.set(0);
    }
  }
}
