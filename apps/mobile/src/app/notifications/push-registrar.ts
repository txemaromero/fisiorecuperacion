import { HttpClient } from '@angular/common/http';
import { inject, Injectable, InjectionToken } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import type { DevicePlatform, RegisterDeviceInput } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { BUILD_PUSH_ENABLED } from '../core/build-env';
import { deviceId } from '../core/device-id';

/**
 * Push activat (ADR-049, ADR-072): el decideix el build natiu (`ER_PUSH_ENABLED=true`, quan els projectes
 * tenen Firebase i APNs configurats). A la web i per defecte és fals i el registre no fa res.
 */
export const PUSH_ENABLED = new InjectionToken<boolean>('PUSH_ENABLED', {
  factory: () => BUILD_PUSH_ENABLED,
});

/**
 * Registre del dispositiu per a les notificacions push (ADR-049): només en natiu i amb el push activat.
 * El servidor hi envia avisos genèrics (missatge nou, tele-consulta…) quan la app no és oberta.
 */
@Injectable({ providedIn: 'root' })
export class PushRegistrar {
  private readonly enabled = inject(PUSH_ENABLED);
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly router = inject(Router);
  private listening = false;

  private get available(): boolean {
    return this.enabled && Capacitor.isNativePlatform();
  }

  async register(): Promise<void> {
    if (!this.available) return;
    try {
      const { PushNotifications } = await import('@capacitor/push-notifications');
      let permission = await PushNotifications.checkPermissions();
      if (permission.receive !== 'granted')
        permission = await PushNotifications.requestPermissions();
      if (permission.receive !== 'granted') return;
      if (!this.listening) {
        this.listening = true;
        await PushNotifications.addListener('registration', ({ value }) => void this.send(value));
        await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
          const route = (action.notification.data as { route?: string } | undefined)?.route;
          if (route) void this.router.navigateByUrl(route);
        });
      }
      await PushNotifications.register();
    } catch {
      // Sense push: els recordatoris locals i el correu continuen funcionant.
    }
  }

  async unregister(): Promise<void> {
    if (!this.available) return;
    try {
      await firstValueFrom(this.http.delete(`${this.api}/me/devices/${deviceId()}`));
      const { PushNotifications } = await import('@capacitor/push-notifications');
      await PushNotifications.unregister();
    } catch {
      // Es tornarà a provar el proper cop.
    }
  }

  private async send(token: string): Promise<void> {
    const platform = Capacitor.getPlatform().toUpperCase() as DevicePlatform;
    const body: RegisterDeviceInput = { platform, token };
    await firstValueFrom(this.http.put(`${this.api}/me/devices/${deviceId()}`, body)).catch(
      () => undefined,
    );
  }
}
