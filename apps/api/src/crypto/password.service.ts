import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/**
 * Hash de contrasenyes amb argon2id (algoritme per defecte de @node-rs/argon2; ADR-017).
 * Paràmetres mínims recomanats per l'OWASP: 19 MiB de memòria, 2 iteracions, 1 fil.
 */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** Hash vàlid amb què es compara quan l'usuari no existeix, perquè el temps de resposta sigui el mateix. */
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  async verify(passwordHash: string | null | undefined, password: string): Promise<boolean> {
    if (!passwordHash) {
      this.dummyHash ??= this.hash('timing-equalization-password');
      await verify(await this.dummyHash, password, OPTIONS);
      return false;
    }
    try {
      return await verify(passwordHash, password, OPTIONS);
    } catch {
      return false;
    }
  }
}
