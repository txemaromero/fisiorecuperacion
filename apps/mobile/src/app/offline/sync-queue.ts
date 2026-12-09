import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import {
  type ApiErrorBody,
  type ApiErrorCode,
  errorText,
  type Locale,
  SYNC_MAX_OPERATIONS,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncResponse,
  UNEXPECTED_ERROR,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';
import { tr } from '../i18n/i18n.service';
import { LocalDb, type QueueEntry } from './local-db';
import { NetworkStatus } from './network-status';
import {
  isPermanentUploadError,
  OfflineAttachments,
  type PendingUpload,
} from './offline-attachments';

/** Resultat d'enviar una operació: aplicada ara mateix o desada per enviar-la més tard. */
export type SubmitOutcome<T> = { status: 'applied'; result: T } | { status: 'queued' };

/** Una operació que el servidor no ha acceptat (es treu de la cua i s'avisa el pacient). */
export interface RejectedOperation {
  operation: SyncOperationInput;
  /** Missatge del servidor, en l'idioma de la app (ADR-089). */
  message: string;
  /** Codi de l'error, per si el missatge és buit. */
  code?: ApiErrorCode;
}

/** El motiu d'un rebuig per mostrar-lo: el missatge del servidor o, si no n'hi ha, el text del codi. */
export function rejectionReason(
  rejected: Omit<RejectedOperation, 'operation'>,
  locale: Locale,
): string {
  const message = rejected.message.trim();
  if (message) return message;
  return rejected.code ? errorText(rejected.code, locale) : UNEXPECTED_ERROR[locale];
}

/**
 * Una operació tal com es desa a la cua: als adjunts de la valoració (ADR-087), també els fitxers que
 * encara s'han de pujar. Al servidor només li arriba quan ja no en queda cap (`wire`).
 */
export type QueuedOperation = SyncOperationInput & { uploads?: PendingUpload[] };

type AttachmentsOperation = Extract<SyncOperationInput, { type: 'FEEDBACK_ATTACHMENTS' }> & {
  uploads?: PendingUpload[];
};

const needsUpload = (op: QueuedOperation): op is AttachmentsOperation =>
  op.type === 'FEEDBACK_ATTACHMENTS' && (op.uploads?.length ?? 0) > 0;

/** El que s'envia al servidor: sense les dades dels fitxers del dispositiu. */
function wire(op: QueuedOperation): SyncOperationInput {
  const { uploads: _uploads, ...operation } = op;
  return operation;
}

/**
 * El motiu d'un fitxer descartat, per avisar-ne el pacient: el missatge de l'API o, si l'error no ve de
 * l'API (p. ex., l'emmagatzematge), el genèric de la pujada.
 */
function discardReason(error: unknown): { message: string; code?: ApiErrorCode } {
  const body = error instanceof HttpErrorResponse ? (error.error as Partial<ApiErrorBody>) : null;
  if (body && typeof body === 'object' && typeof body.code === 'string') {
    return { message: body.message ?? '', code: body.code };
  }
  return { message: tr('common.errors.upload') };
}

const MIN_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

const isNetworkError = (error: unknown) => error instanceof HttpErrorResponse && error.status === 0;

/** El rebuig del servidor com a error HTTP: les pàgines el mostren amb `errorMessage`. */
function rejection(result: SyncOperationResult): HttpErrorResponse {
  const body: ApiErrorBody = {
    statusCode: result.error?.statusCode ?? 409,
    code: result.error?.code ?? 'CONFLICT',
    message: result.error?.message ?? '',
  };
  return new HttpErrorResponse({ status: body.statusCode, error: body });
}

/**
 * Cua sense connexió (ADR-046): les sessions fetes, les valoracions, el qüestionari final (ADR-086) i els
 * adjunts de la valoració (ADR-087) sempre passen per aquí, amb xarxa o sense. Els fitxers es pugen a
 * part, abans d'enviar l'operació que els afegeix a la valoració, i no fan esperar ningú. Es desen a IndexedDB i s'envien en lots a `POST /sync` (un sol enviament alhora), en ordre, tan
 * aviat com hi ha connexió: en afegir-ne una, en recuperar la xarxa, en arrencar i en tornar a la app. L'id
 * de cada operació el genera el client: si una resposta es perd, reenviar-la no duplica res.
 */
@Injectable({ providedIn: 'root' })
export class SyncQueue {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly db = inject(LocalDb);
  private readonly network = inject(NetworkStatus);
  private readonly auth = inject(AuthStore);
  private readonly files = inject(OfflineAttachments);

  private readonly entries = signal<QueueEntry<QueuedOperation>[]>([]);
  /** Operacions pendents d'enviar, en ordre. */
  readonly pending = computed(() => this.entries().map((e) => e.value));
  readonly count = computed(() => this.entries().length);
  readonly syncing = signal(false);
  /** S'estan pujant fitxers dels adjunts (ADR-087). */
  readonly uploading = signal(false);
  /** Augmenta cada cop que el servidor aplica alguna operació (les pàgines es tornen a carregar). */
  readonly applied = signal(0);
  /** Operacions rebutjades en segon pla (sense ningú esperant-ne la resposta). */
  readonly rejected = signal<RejectedOperation[]>([]);

  private ready: Promise<void>;
  private running: Promise<Map<string, SyncOperationResult>> | null = null;
  private uploads: Promise<void> | null = null;
  private readonly awaiting = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 0;
  private sequence = 0;

  constructor() {
    this.ready = this.load();
    this.db.onReset(() => this.entries.set([]));
    inject(DestroyRef).onDestroy(() => {
      if (this.retryTimer) clearTimeout(this.retryTimer);
    });
    // En recuperar la connexió (o en iniciar la sessió), s'envia el que hi hagi pendent.
    effect(() => {
      const online = this.network.online();
      const patient = this.auth.user()?.role === 'PATIENT';
      if (online && patient) untracked(() => void this.flush());
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.flush();
      });
    }
  }

  private async load(): Promise<void> {
    const stored = await this.db.queue<QueuedOperation>('outbox');
    const known = new Set(this.entries().map((e) => e.id));
    this.entries.update((list) =>
      [...stored.filter((e) => !known.has(e.id)), ...list].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      ),
    );
  }

  /**
   * Afegeix l'operació a la cua i intenta enviar-la. Si el servidor la rebutja, es llança l'error (com
   * una petició normal); si no hi ha connexió, queda a la cua.
   */
  async submit<T>(operation: SyncOperationInput): Promise<SubmitOutcome<T>> {
    await this.ready;
    const entry = this.entryFor(operation);
    this.awaiting.add(operation.id);
    try {
      await this.db.put('outbox', entry.id, entry);
      this.entries.update((list) => [...list, entry]);
      let result = (await this.flush()).get(operation.id);
      // Si s'ha afegit mentre s'acabava un altre enviament, es torna a provar una vegada.
      if (!result && this.isPending(operation.id) && this.network.online()) {
        result = (await this.flush()).get(operation.id);
      }
      if (!result) return { status: 'queued' };
      if (result.status === 'REJECTED') throw rejection(result);
      return { status: 'applied', result: result.result as T };
    } finally {
      this.awaiting.delete(operation.id);
    }
  }

  /**
   * Afegeix l'operació sense esperar-ne l'enviament: els adjunts de la valoració (ADR-087) poden trigar a
   * pujar-se i la pantalla no els ha d'esperar. Els rebutjos arriben per `rejected`.
   */
  async enqueue(operation: QueuedOperation): Promise<void> {
    await this.ready;
    const entry = this.entryFor(operation);
    await this.db.put('outbox', entry.id, entry);
    this.entries.update((list) => [...list, entry]);
    void this.flush();
  }

  private entryFor(operation: QueuedOperation): QueueEntry<QueuedOperation> {
    return {
      id: operation.id,
      createdAt: `${new Date().toISOString()}#${String(this.sequence++).padStart(6, '0')}`,
      value: operation,
    };
  }

  isPending(id: string): boolean {
    return this.entries().some((e) => e.id === id);
  }

  /**
   * Envia la cua. Si ja s'està enviant, espera aquest enviament. Si l'últim intent ha fallat perquè el
   * servidor no responia, no es torna a provar fins que toca (`force`) o una altra petició funciona.
   */
  flush(force = false): Promise<Map<string, SyncOperationResult>> {
    if (!force && !this.network.online() && !this.running) return Promise.resolve(new Map());
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  /** Avís ja mostrat al pacient. */
  dismiss(rejected: RejectedOperation): void {
    this.rejected.update((list) => list.filter((r) => r !== rejected));
  }

  private async run(): Promise<Map<string, SyncOperationResult>> {
    const results = new Map<string, SyncOperationResult>();
    await this.ready;
    if (this.entries().length === 0 || !this.network.deviceOnline()) return results;
    this.syncing.set(true);
    try {
      while (this.entries().length > 0 && this.network.deviceOnline()) {
        if (!this.auth.user()) break;
        if (!this.auth.accessToken() && !(await this.auth.refresh())) break;
        // Fins a la primera operació amb fitxers per pujar, que es prepara a part (ADR-087).
        const upTo = this.entries().findIndex((e) => needsUpload(e.value));
        if (upTo === 0) {
          this.startUploads();
          break;
        }
        const batch = this.entries()
          .slice(0, upTo === -1 ? SYNC_MAX_OPERATIONS : Math.min(upTo, SYNC_MAX_OPERATIONS))
          .map((e) => wire(e.value));
        let response: SyncResponse;
        try {
          response = await firstValueFrom(
            this.http.post<SyncResponse>(`${this.api}/sync`, { operations: batch }),
          );
        } catch (error) {
          if (error instanceof HttpErrorResponse && error.status === 400) {
            // Una operació que el servidor no entén (p. ex., d'una versió antiga): no es pot enviar mai.
            await this.reject(
              batch[0]!,
              error.error?.message ?? tr('offline.sync.invalidOperation'),
              results,
            );
            continue;
          }
          this.scheduleRetry(isNetworkError(error));
          break;
        }
        this.retryDelay = 0;
        for (const result of response.results) {
          results.set(result.id, result);
          await this.remove(result.id);
          const operation = batch.find((op) => op.id === result.id);
          if (result.status === 'REJECTED' && operation && !this.awaiting.has(operation.id)) {
            this.rejected.update((list) => [
              ...list,
              { operation, message: result.error?.message ?? '', code: result.error?.code },
            ]);
          }
        }
        if (response.results.some((r) => r.status !== 'REJECTED')) {
          this.applied.update((v) => v + 1);
        }
        // Protecció: si el servidor no ha respost cap operació del lot, no es torna a enviar en bucle.
        if (!response.results.some((r) => batch.some((op) => op.id === r.id))) break;
      }
    } finally {
      this.syncing.set(false);
    }
    return results;
  }

  private async reject(
    operation: SyncOperationInput,
    message: string,
    results: Map<string, SyncOperationResult>,
  ): Promise<void> {
    const result: SyncOperationResult = {
      id: operation.id,
      status: 'REJECTED',
      error: { statusCode: 400, code: 'VALIDATION_FAILED', message },
    };
    results.set(operation.id, result);
    await this.remove(operation.id);
    if (!this.awaiting.has(operation.id)) {
      this.rejected.update((list) => [...list, { operation, message, code: 'VALIDATION_FAILED' }]);
    }
  }

  /**
   * Les pujades van a part (ADR-087): qui ha enviat una valoració no espera que es pugi un vídeo. Quan
   * acaben (o es descarten), la cua continua amb l'operació que afegeix els fitxers a la valoració.
   */
  private startUploads(): void {
    this.uploads ??= (async () => {
      this.uploading.set(true);
      let progressed: boolean;
      try {
        progressed = await this.prepareUploads();
      } finally {
        this.uploading.set(false);
        this.uploads = null;
      }
      if (progressed) void this.flush();
    })();
  }

  /**
   * Puja els fitxers de la primera operació, un a un, i deixa l'operació llesta per enviar (amb els ids
   * confirmats). Un error de xarxa o del servidor ho deixa per a més tard; un fitxer que el servidor no
   * accepta es descarta i s'avisa. Cert si ha acabat (llesta per enviar o treta de la cua).
   */
  private async prepareUploads(): Promise<boolean> {
    const entry = this.entries()[0];
    if (!entry || !needsUpload(entry.value)) return false;
    let op: AttachmentsOperation = entry.value;
    while (op.uploads?.length) {
      if (!this.network.deviceOnline()) return false;
      const [pending, ...rest] = op.uploads as [PendingUpload, ...PendingUpload[]];
      try {
        const assetId = await this.files.upload(op.sessionId, pending, async (requested) => {
          op = { ...op, uploads: [{ ...pending, assetId: requested }, ...rest] };
          await this.replace(entry, op);
        });
        op = {
          ...op,
          uploads: rest,
          attach: { ...op.attach, attachmentIds: [...op.attach.attachmentIds, assetId] },
        };
      } catch (error) {
        if (!isPermanentUploadError(error)) {
          this.scheduleRetry(isNetworkError(error) || error instanceof TypeError);
          return false;
        }
        op = { ...op, uploads: rest };
        this.rejected.update((list) => [...list, { operation: wire(op), ...discardReason(error) }]);
      }
      await this.files.remove(pending.localId);
      if (!(await this.replace(entry, op))) return false;
    }
    // Si no se n'ha pogut pujar cap, no hi ha res per afegir a la valoració.
    if (op.attach.attachmentIds.length === 0) await this.remove(entry.id);
    this.retryDelay = 0;
    return true;
  }

  /** Desa l'operació actualitzada. Fals si ja no és a la cua (p. ex., s'ha tancat la sessió). */
  private async replace(
    entry: QueueEntry<QueuedOperation>,
    value: QueuedOperation,
  ): Promise<boolean> {
    if (!this.isPending(entry.id)) return false;
    const updated = { ...entry, value };
    this.entries.update((list) => list.map((e) => (e.id === entry.id ? updated : e)));
    await this.db.put('outbox', entry.id, updated);
    return true;
  }

  private async remove(id: string): Promise<void> {
    this.entries.update((list) => list.filter((e) => e.id !== id));
    await this.db.delete('outbox', id);
  }

  /** Sense xarxa s'espera que torni; amb xarxa (servidor caigut), cada cop una mica més tard. */
  private scheduleRetry(network: boolean): void {
    if (this.retryTimer) return;
    if (network) this.network.reportFailure();
    this.retryDelay = Math.min(Math.max(this.retryDelay * 2, MIN_RETRY_MS), MAX_RETRY_MS);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flush(true);
    }, this.retryDelay);
  }
}
