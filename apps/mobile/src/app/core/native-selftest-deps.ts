import { Capacitor } from '@capacitor/core';
import { openDB } from 'idb';
import { secureStorage } from '../offline/device-key';
import { DB_NAME, type LocalDb } from '../offline/local-db';
import { READY_MARK } from '../ui/splash.component';
import type { SelfTestDeps } from './native-selftest';
import { filesystem, purgeSavedFiles, SAVED_FILES_DIR } from './native';

/**
 * Les peces reals de l'app per a l'autodiagnòstic (ADR-080). Viuen aquí, al paquet inicial (són poques
 * línies), perquè `native-selftest.ts` no importi res de l'app i el puguem carregar a part.
 */
export function nativeSelfTestDeps(db: LocalDb): SelfTestDeps {
  return {
    db,
    platform: () => Capacitor.getPlatform(),
    async secureRoundTrip(key, value) {
      const { KeychainAccess, SecureStorage } = await secureStorage();
      await SecureStorage.set(key, value, false, false, KeychainAccess.whenUnlockedThisDeviceOnly);
      const read = await SecureStorage.get(key, false, false);
      await SecureStorage.remove(key, false);
      return read;
    },
    async readRaw(key, store = 'kv') {
      try {
        const connection = await openDB(DB_NAME);
        try {
          return await connection.get(store, key);
        } finally {
          connection.close();
        }
      } catch {
        return undefined;
      }
    },
    async savedFileSurvivesPurge(name, text) {
      const { Directory, Filesystem } = await filesystem();
      const path = `${SAVED_FILES_DIR}/${name}`;
      await Filesystem.writeFile({
        path,
        data: btoa(text),
        directory: Directory.Cache,
        recursive: true,
      });
      await purgeSavedFiles();
      try {
        await Filesystem.stat({ path, directory: Directory.Cache });
        return true;
      } catch {
        return false;
      }
    },
    isReady: () => performance.getEntriesByName(READY_MARK, 'mark').length > 0,
  };
}
