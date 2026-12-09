import { computed, Injectable, signal } from '@angular/core';
import { Network } from '@capacitor/network';

/**
 * Estat de la connexió (ADR-045). El dispositiu diu si té xarxa (`@capacitor/network`, que a la web fa
 * servir `navigator.onLine`), i les peticions a l'API que fallen per la xarxa indiquen que, tot i tenir-ne,
 * el servidor no és accessible. La següent petició que funcioni ho torna a posar en línia.
 */
@Injectable({ providedIn: 'root' })
export class NetworkStatus {
  private readonly device = signal(typeof navigator === 'undefined' ? true : navigator.onLine);
  private readonly unreachable = signal(false);
  private readonly type = signal<string>('unknown');

  /** El dispositiu té xarxa (encara que el servidor potser no respon). */
  readonly deviceOnline = this.device.asReadonly();
  /** Hi ha connexió amb el servidor (fins on se sap). */
  readonly online = computed(() => this.device() && !this.unreachable());
  /** `wifi`, `cellular`, `none` o `unknown` (a la web, gairebé sempre `unknown`). */
  readonly connectionType = this.type.asReadonly();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.setDevice(true));
      window.addEventListener('offline', () => this.setDevice(false));
    }
    Network.getStatus()
      .then((status) => {
        this.type.set(status.connectionType);
        this.setDevice(status.connected);
      })
      .catch(() => undefined);
    Network.addListener('networkStatusChange', (status) => {
      this.type.set(status.connectionType);
      this.setDevice(status.connected);
    }).catch(() => undefined);
  }

  private setDevice(connected: boolean): void {
    // Només en recuperar la xarxa (abans no n'hi havia) es torna a provar el servidor: la lectura inicial
    // del plugin, que arriba tard, no ha d'esborrar un error de xarxa que ja s'ha vist.
    if (connected && !this.device()) this.unreachable.set(false);
    this.device.set(connected);
  }

  /** Una petició a l'API ha fallat per la xarxa. */
  reportFailure(): void {
    this.unreachable.set(true);
  }

  /** Una petició a l'API ha anat bé. */
  reportSuccess(): void {
    this.unreachable.set(false);
  }
}
