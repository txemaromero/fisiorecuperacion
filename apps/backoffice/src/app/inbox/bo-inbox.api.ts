import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { BoInbox } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';

/** Safata de treball (RF-BO-1, ADR-060): el que espera una acció del professional. */
@Injectable({ providedIn: 'root' })
export class BoInboxApi {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  get(): Promise<BoInbox> {
    return firstValueFrom(this.http.get<BoInbox>(`${this.api}/bo/inbox`));
  }
}
