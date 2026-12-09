import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { NotificationSound } from '@e-rehab/shared';
import { activeLocale, tr } from '../i18n/i18n.service';
import type { PlannedReminder } from './reminders';

export type NotificationPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface ReminderSound {
  enabled: boolean;
  name: NotificationSound;
}

const SOURCE = 'e-rehab';

/**
 * Notificacions locals (ADR-048): un adaptador perquè els tests no depenguin del plugin. La implementació
 * per defecte fa servir `@capacitor/local-notifications` (a la web, la API Notification del navegador).
 */
@Injectable({ providedIn: 'root', useFactory: () => new CapacitorLocalNotifier() })
export abstract class LocalNotifier {
  abstract permission(): Promise<NotificationPermission>;
  abstract requestPermission(): Promise<NotificationPermission>;
  /** Substitueix els recordatoris programats per la app per aquests. */
  abstract replace(reminders: readonly PlannedReminder[], sound: ReminderSound): Promise<void>;
  abstract cancelAll(): Promise<void>;
  /** En tocar una notificació: la ruta que cal obrir. */
  abstract onOpen(handler: (route: string) => void): void;
}

const toPermission = (state: string): NotificationPermission =>
  state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'prompt';

export class CapacitorLocalNotifier extends LocalNotifier {
  private readonly channels = new Set<string>();

  async permission(): Promise<NotificationPermission> {
    try {
      return toPermission((await LocalNotifications.checkPermissions()).display);
    } catch {
      return 'unsupported';
    }
  }

  async requestPermission(): Promise<NotificationPermission> {
    try {
      return toPermission((await LocalNotifications.requestPermissions()).display);
    } catch {
      return 'unsupported';
    }
  }

  async replace(reminders: readonly PlannedReminder[], sound: ReminderSound): Promise<void> {
    await this.cancelAll();
    if (reminders.length === 0) return;
    const channelId = await this.channel(sound);
    // iOS: fitxer del to dins de l'app (Fase 9); sense, sona el to per defecte.
    const file = sound.enabled && sound.name !== 'default' ? `${sound.name}.wav` : undefined;
    await LocalNotifications.schedule({
      notifications: reminders.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        schedule: { at: r.at, allowWhileIdle: true },
        ...(channelId && { channelId }),
        ...(file && { sound: file }),
        extra: { source: SOURCE, route: r.route },
      })),
    });
  }

  async cancelAll(): Promise<void> {
    try {
      const { notifications } = await LocalNotifications.getPending();
      const ours = notifications.filter(
        (n) => (n.extra as { source?: string } | undefined)?.source === SOURCE,
      );
      if (ours.length) {
        await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
      }
    } catch {
      // Sense suport de notificacions: no hi ha res a cancel·lar.
    }
  }

  onOpen(handler: (route: string) => void): void {
    LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const route = (action.notification.extra as { route?: string } | undefined)?.route;
      if (route) handler(route);
    }).catch(() => undefined);
  }

  /**
   * A Android, el so va pel canal: un per to i un de silenciós. El nom es veu a la configuració del
   * sistema: en canviar d'idioma, es torna a crear el canal (Android n'actualitza el nom).
   */
  private async channel(sound: ReminderSound): Promise<string | undefined> {
    if (Capacitor.getPlatform() !== 'android') return undefined;
    const id = sound.enabled ? `er-reminders-${sound.name}` : 'er-reminders-silent';
    const known = `${id}:${activeLocale()}`;
    if (!this.channels.has(known)) {
      await LocalNotifications.createChannel({
        id,
        name: tr(sound.enabled ? 'notifications.channel.name' : 'notifications.channel.silentName'),
        description: tr('notifications.channel.description'),
        importance: sound.enabled ? 4 : 2,
        ...(sound.enabled && sound.name !== 'default' && { sound: `${sound.name}.wav` }),
        vibration: sound.enabled,
      });
      this.channels.add(known);
    }
    return id;
  }
}
