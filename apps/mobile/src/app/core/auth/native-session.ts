import { Injectable } from '@angular/core';
import { isNative } from '../native';

/** Capçalera amb què l'app nativa demana el refresh token al cos de la resposta (ADR-072). */
export const NATIVE_CLIENT_HEADER = 'X-Client';
export const NATIVE_CLIENT_VALUE = 'native';

/** Clau del refresh token a l'emmagatzematge segur del dispositiu. */
export const REFRESH_TOKEN_KEY = 'er.refresh';

const secureStorage = () => import('@aparajita/capacitor-secure-storage');

/**
 * Refresh token de l'app nativa (ADR-016, ADR-072). Al WebView no hi ha cookie httpOnly que el protegeixi:
 * l'API el dona al cos de la resposta (`X-Client: native`) i es desa al Keychain (iOS, només aquest
 * dispositiu i amb el dispositiu desbloquejat, sense iCloud) o al Keystore (Android). Mai no es guarda a
 * la memòria de l'app ni al `localStorage`. A la web no fa res.
 */
@Injectable({ providedIn: 'root' })
export class NativeSession {
  readonly enabled = isNative();

  async read(): Promise<string | null> {
    if (!this.enabled) return null;
    try {
      const { SecureStorage } = await secureStorage();
      const value = await SecureStorage.get(REFRESH_TOKEN_KEY, false, false);
      return typeof value === 'string' && value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }

  async store(token: string): Promise<void> {
    if (!this.enabled) return;
    try {
      const { KeychainAccess, SecureStorage } = await secureStorage();
      await SecureStorage.set(
        REFRESH_TOKEN_KEY,
        token,
        false,
        false,
        KeychainAccess.whenUnlockedThisDeviceOnly,
      );
    } catch {
      // Sense emmagatzematge segur: la sessió dura mentre l'app és oberta.
    }
  }

  async remove(): Promise<void> {
    if (!this.enabled) return;
    try {
      const { SecureStorage } = await secureStorage();
      await SecureStorage.remove(REFRESH_TOKEN_KEY, false);
    } catch {
      // Ja no hi era.
    }
  }
}
