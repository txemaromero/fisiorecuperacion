import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import type {
  AppLinks,
  BoAppSettings,
  BoAppSettingsInput,
  SponsorView,
  UploadLimits,
} from '@e-rehab/shared';
import { TranslatePipe } from '@ngx-translate/core';
import { API_BASE_URL } from '../core/api';
import { errorMessage } from '../core/api-error';
import { mediaKindOf, uploadMedia } from '../core/upload';
import { I18n } from '../i18n/i18n.service';
import { limitsInput, linksFormValue, linksInput, moveItem, sponsorsInput } from './admin-helpers';
import { BoAdminApi } from './bo-admin.api';

const URL_PATTERN = /^https?:\/\/\S+$/i;
const IMAGE_TYPES = 'image/png,image/jpeg,image/webp';
const LIMIT_KEYS = ['catalogVideoMb', 'catalogImageMb', 'chatVideoMb', 'chatImageMb'] as const;

type Block = 'links' | 'sponsors' | 'limits';

interface SocialRow {
  key: number;
  form: FormGroup<{ network: FormControl<string>; url: FormControl<string> }>;
}

interface SponsorRow {
  id: string;
  logoAssetId: string;
  /** URL signada o, si s'acaba de pujar, una URL local del fitxer. */
  logoUrl: string | null;
  form: FormGroup<{
    name: FormControl<string>;
    url: FormControl<string>;
    visible: FormControl<boolean>;
  }>;
}

const urlControl = (value = '', required = false) =>
  new FormControl(value, {
    nonNullable: true,
    validators: [
      ...(required ? [Validators.required] : []),
      Validators.pattern(URL_PATTERN),
      Validators.maxLength(500),
    ],
  });

const limitControl = (max: number, min: number) =>
  new FormControl<number>(1, {
    nonNullable: true,
    validators: [Validators.required, Validators.min(min), Validators.max(max)],
  });

/**
 * Ajustos de la app (RF-BO-7, ADR-062), en tres blocs que es desen per separat: enllaços (xarxes,
 * botigues, suport), patrocinadors de la pantalla d'inici i límits dels fitxers.
 */
@Component({
  selector: 'er-settings-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    TranslatePipe,
  ],
  template: `
    <h1>{{ 'admin.settings.title' | translate }}</h1>
    @if (!loaded()) {
      @if (loadError(); as text) {
        <p class="er-error" role="alert">{{ text }}</p>
      } @else {
        <mat-spinner diameter="32" [attr.aria-label]="'admin.settings.loading' | translate" />
      }
    } @else {
      <mat-card appearance="outlined">
        <mat-card-content>
          <h2>{{ 'admin.settings.links.title' | translate }}</h2>
          <p class="muted">{{ 'admin.settings.links.intro' | translate }}</p>
          <form [formGroup]="linksForm" (ngSubmit)="saveLinks()" novalidate>
            <h3>{{ 'admin.settings.links.social' | translate }}</h3>
            <ul class="rows" [attr.aria-label]="'admin.settings.links.social' | translate">
              @for (row of social(); track row.key; let i = $index) {
                <li [formGroup]="row.form">
                  <mat-form-field appearance="outline">
                    <mat-label>{{ 'admin.settings.links.network' | translate }}</mat-label>
                    <input matInput formControlName="network" maxlength="40" />
                  </mat-form-field>
                  <mat-form-field appearance="outline" class="grow">
                    <mat-label>{{ 'admin.settings.links.url' | translate }}</mat-label>
                    <input matInput type="url" formControlName="url" />
                    @if (row.form.controls.url.invalid) {
                      <mat-error>{{ 'admin.settings.urlError' | translate }}</mat-error>
                    }
                  </mat-form-field>
                  <button mat-button type="button" (click)="removeSocial(i)">
                    {{ 'common.actions.remove' | translate }}
                  </button>
                </li>
              } @empty {
                <li class="muted">{{ 'admin.settings.links.noSocial' | translate }}</li>
              }
            </ul>
            <button mat-stroked-button type="button" (click)="addSocial()">
              {{ 'admin.settings.links.addSocial' | translate }}
            </button>
            <h3>{{ 'admin.settings.links.other' | translate }}</h3>
            <div class="fields">
              @for (field of linkFields; track field) {
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'admin.settings.links.' + field | translate }}</mat-label>
                  <input
                    matInput
                    [type]="field === 'supportEmail' ? 'email' : 'url'"
                    [formControlName]="field"
                  />
                  @if (linksForm.controls[field].invalid) {
                    <mat-error>{{
                      (field === 'supportEmail'
                        ? 'admin.settings.emailError'
                        : 'admin.settings.urlError'
                      ) | translate
                    }}</mat-error>
                  }
                </mat-form-field>
              }
            </div>
            <button mat-flat-button type="submit" [disabled]="busy() === 'links'">
              {{ 'admin.settings.links.save' | translate }}
            </button>
          </form>
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined">
        <mat-card-content>
          <h2>{{ 'admin.settings.sponsors.title' | translate }}</h2>
          <p class="muted">{{ 'admin.settings.sponsors.intro' | translate }}</p>
          <ol class="rows" [attr.aria-label]="'admin.settings.sponsors.title' | translate">
            @for (row of sponsors(); track row.id; let i = $index, first = $first, last = $last) {
              <li class="sponsor" [formGroup]="row.form" [attr.data-sponsor]="row.id">
                <span class="logo">
                  @if (row.logoUrl) {
                    <img [src]="row.logoUrl" [alt]="row.form.controls.name.value" />
                  }
                </span>
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'admin.settings.sponsors.name' | translate }}</mat-label>
                  <input matInput formControlName="name" maxlength="80" />
                </mat-form-field>
                <mat-form-field appearance="outline" class="grow">
                  <mat-label>{{ 'admin.settings.sponsors.url' | translate }}</mat-label>
                  <input matInput type="url" formControlName="url" />
                  @if (row.form.controls.url.invalid) {
                    <mat-error>{{ 'admin.settings.urlError' | translate }}</mat-error>
                  }
                </mat-form-field>
                <mat-checkbox formControlName="visible">
                  {{ 'admin.settings.sponsors.visible' | translate }}
                </mat-checkbox>
                <span class="row-actions">
                  <button mat-button type="button" [disabled]="first" (click)="moveSponsor(i, -1)">
                    <span aria-hidden="true">▲ </span>{{ 'admin.settings.sponsors.up' | translate }}
                  </button>
                  <button mat-button type="button" [disabled]="last" (click)="moveSponsor(i, 1)">
                    <span aria-hidden="true">▼ </span
                    >{{ 'admin.settings.sponsors.down' | translate }}
                  </button>
                  <button mat-button type="button" (click)="rowLogo.click()">
                    {{ 'admin.settings.sponsors.changeLogo' | translate }}
                  </button>
                  <input
                    #rowLogo
                    type="file"
                    hidden
                    [accept]="imageTypes"
                    (change)="changeLogo(row, $event)"
                  />
                  <button mat-button type="button" (click)="removeSponsor(i)">
                    {{ 'common.actions.remove' | translate }}
                  </button>
                </span>
              </li>
            } @empty {
              <li class="muted">{{ 'admin.settings.sponsors.empty' | translate }}</li>
            }
          </ol>

          <h3>{{ 'admin.settings.sponsors.addTitle' | translate }}</h3>
          <div class="sponsor" [formGroup]="newSponsor">
            <span class="logo">
              @if (newLogo(); as logo) {
                <img [src]="logo.preview" [alt]="newSponsor.controls.name.value" />
              }
            </span>
            <mat-form-field appearance="outline">
              <mat-label>{{ 'admin.settings.sponsors.name' | translate }}</mat-label>
              <input matInput formControlName="name" maxlength="80" />
            </mat-form-field>
            <mat-form-field appearance="outline" class="grow">
              <mat-label>{{ 'admin.settings.sponsors.url' | translate }}</mat-label>
              <input matInput type="url" formControlName="url" />
              <mat-hint>{{ 'admin.settings.optional' | translate }}</mat-hint>
              @if (newSponsor.controls.url.invalid) {
                <mat-error>{{ 'admin.settings.urlError' | translate }}</mat-error>
              }
            </mat-form-field>
            <span class="row-actions">
              <button
                mat-stroked-button
                type="button"
                [disabled]="uploading()"
                (click)="newLogoInput.click()"
              >
                {{
                  (newLogo()
                    ? 'admin.settings.sponsors.changeLogo'
                    : 'admin.settings.sponsors.chooseLogo'
                  ) | translate
                }}
              </button>
              <input
                #newLogoInput
                type="file"
                hidden
                data-testid="sponsor-logo-input"
                [accept]="imageTypes"
                (change)="pickNewLogo($event)"
              />
              <button mat-stroked-button type="button" (click)="addSponsor()">
                {{ 'admin.settings.sponsors.add' | translate }}
              </button>
            </span>
          </div>
          <p class="muted" role="status">
            @if (uploading()) {
              {{ 'admin.settings.sponsors.uploading' | translate }}
            } @else if (newLogo()) {
              {{ 'admin.settings.sponsors.logoReady' | translate }}
            }
          </p>
          <button
            mat-flat-button
            type="button"
            [disabled]="busy() === 'sponsors' || uploading()"
            (click)="saveSponsors()"
          >
            {{ 'admin.settings.sponsors.save' | translate }}
          </button>
        </mat-card-content>
      </mat-card>

      <mat-card appearance="outlined">
        <mat-card-content>
          <h2>{{ 'admin.settings.limits.title' | translate }}</h2>
          <p class="muted">
            {{
              (limitsFromEnv() ? 'admin.settings.limits.fromEnv' : 'admin.settings.limits.custom')
                | translate
            }}
          </p>
          <form [formGroup]="limitsForm" (ngSubmit)="saveLimits()" novalidate>
            <div class="fields">
              @for (key of limitKeys; track key) {
                <mat-form-field appearance="outline">
                  <mat-label>{{ 'admin.settings.limits.' + key | translate }}</mat-label>
                  <input matInput type="number" step="0.1" [formControlName]="key" />
                  <mat-hint>{{
                    'admin.settings.limits.envValue' | translate: { value: defaultText(key) }
                  }}</mat-hint>
                  @if (limitsForm.controls[key].invalid) {
                    <mat-error>{{ 'admin.settings.limits.rangeError' | translate }}</mat-error>
                  }
                </mat-form-field>
              }
            </div>
            <div class="row-actions">
              <button mat-flat-button type="submit" [disabled]="busy() === 'limits'">
                {{ 'admin.settings.limits.save' | translate }}
              </button>
              <button
                mat-stroked-button
                type="button"
                [disabled]="busy() === 'limits' || limitsFromEnv()"
                (click)="resetLimits()"
              >
                {{ 'admin.settings.limits.reset' | translate }}
              </button>
            </div>
          </form>
        </mat-card-content>
      </mat-card>
    }
  `,
  styles: `
    h1 {
      font: var(--mat-sys-headline-small);
    }
    h2 {
      margin: 0 0 0.25rem;
      font: var(--mat-sys-title-large);
    }
    h3 {
      margin: 1rem 0 0.5rem;
      font: var(--mat-sys-title-small);
    }
    mat-card {
      max-width: 64rem;
      margin-bottom: 1.25rem;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .rows {
      display: grid;
      gap: 0.25rem;
      margin: 0 0 0.5rem;
      padding: 0;
      list-style: none;
    }
    .rows > li,
    .sponsor {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0 0.75rem;
    }
    .grow {
      flex: 1;
      min-width: 14rem;
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
      gap: 0.25rem 1rem;
    }
    .logo {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 6rem;
      height: 3rem;
      align-self: center;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: 8px;
    }
    .logo img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .row-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem 0.5rem;
    }
  `,
})
export class SettingsPage {
  private readonly api = inject(BoAdminApi);
  private readonly http = inject(HttpClient);
  private readonly apiBase = inject(API_BASE_URL);
  private readonly snackBar = inject(MatSnackBar);
  private readonly i18n = inject(I18n);

  protected readonly imageTypes = IMAGE_TYPES;
  protected readonly linkFields = ['appStore', 'googlePlay', 'supportEmail', 'website'] as const;
  protected readonly limitKeys = LIMIT_KEYS;

  protected readonly loaded = signal(false);
  private readonly error = signal<unknown>(null);
  protected readonly loadError = computed(() => {
    this.i18n.lang();
    return this.error() ? errorMessage(this.error()) : null;
  });
  protected readonly busy = signal<Block | null>(null);
  protected readonly uploading = signal(false);

  // Enllaços.
  private socialKey = 0;
  protected readonly social = signal<SocialRow[]>([]);
  readonly linksForm = new FormGroup({
    appStore: urlControl(),
    googlePlay: urlControl(),
    supportEmail: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email, Validators.maxLength(254)],
    }),
    website: urlControl(),
  });

  // Patrocinadors.
  protected readonly sponsors = signal<SponsorRow[]>([]);
  protected readonly newLogo = signal<{ assetId: string; preview: string } | null>(null);
  readonly newSponsor = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    url: urlControl(),
  });
  private readonly objectUrls: string[] = [];

  // Límits.
  protected readonly limitsFromEnv = signal(true);
  private readonly limitDefaults = signal<UploadLimits | null>(null);
  readonly limitsForm = new FormGroup({
    catalogVideoMb: limitControl(2000, 1),
    catalogImageMb: limitControl(100, 0.1),
    chatVideoMb: limitControl(2000, 1),
    chatImageMb: limitControl(100, 0.1),
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.objectUrls.forEach((url) => URL.revokeObjectURL(url)));
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const settings = await this.api.settings();
      this.applyLinks(settings.links);
      this.applySponsors(settings.sponsors);
      this.applyLimits(settings);
      this.loaded.set(true);
    } catch (error) {
      this.error.set(error);
    }
  }

  // ---- Enllaços -----------------------------------------------------------

  private socialRow(network = '', url = ''): SocialRow {
    return {
      key: this.socialKey++,
      form: new FormGroup({
        network: new FormControl(network, {
          nonNullable: true,
          validators: [Validators.required, Validators.maxLength(40)],
        }),
        url: urlControl(url, true),
      }),
    };
  }

  private applyLinks(links: AppLinks): void {
    const value = linksFormValue(links);
    this.social.set(value.social.map((s) => this.socialRow(s.network, s.url)));
    this.linksForm.setValue({
      appStore: value.appStore,
      googlePlay: value.googlePlay,
      supportEmail: value.supportEmail,
      website: value.website,
    });
  }

  protected addSocial(): void {
    this.social.update((rows) => [...rows, this.socialRow()]);
  }

  protected removeSocial(index: number): void {
    this.social.update((rows) => rows.filter((_, i) => i !== index));
  }

  async saveLinks(): Promise<void> {
    const rows = this.social().map((r) => r.form);
    if (this.linksForm.invalid || rows.some((f) => f.invalid)) {
      this.linksForm.markAllAsTouched();
      rows.forEach((f) => f.markAllAsTouched());
      return;
    }
    const input = linksInput({
      ...this.linksForm.getRawValue(),
      social: rows.map((f) => f.getRawValue()),
    });
    const saved = await this.save('links', input);
    if (saved) this.applyLinks(saved.links);
  }

  // ---- Patrocinadors ------------------------------------------------------

  private sponsorRow(sponsor: SponsorView): SponsorRow {
    return {
      id: sponsor.id,
      logoAssetId: sponsor.logoAssetId,
      logoUrl: sponsor.logoUrl,
      form: new FormGroup({
        name: new FormControl(sponsor.name, {
          nonNullable: true,
          validators: [Validators.required, Validators.maxLength(80)],
        }),
        url: urlControl(sponsor.url ?? ''),
        visible: new FormControl(sponsor.visible, { nonNullable: true }),
      }),
    };
  }

  private applySponsors(sponsors: readonly SponsorView[]): void {
    this.sponsors.set(sponsors.map((s) => this.sponsorRow(s)));
  }

  protected moveSponsor(index: number, delta: -1 | 1): void {
    this.sponsors.update((rows) => moveItem(rows, index, delta));
  }

  protected removeSponsor(index: number): void {
    this.sponsors.update((rows) => rows.filter((_, i) => i !== index));
  }

  /** Puja un logotip (àmbit `BRANDING`) i en retorna l'id i una URL local per a la vista prèvia. */
  private async uploadLogo(event: Event): Promise<{ assetId: string; preview: string } | null> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return null;
    if (mediaKindOf(file.type) !== 'IMAGE') {
      this.snackBar.open(this.i18n.t('common.errors.fileType'), undefined, { duration: 5000 });
      return null;
    }
    this.uploading.set(true);
    try {
      const asset = await uploadMedia(this.http, this.apiBase, file, 'BRANDING');
      const preview = URL.createObjectURL(file);
      this.objectUrls.push(preview);
      return { assetId: asset.id, preview };
    } catch (error) {
      // Els errors de la pujada mateixa ja arriben traduïts; els de l'API, per codi.
      const message =
        error instanceof Error && !(error instanceof HttpErrorResponse)
          ? error.message
          : errorMessage(error);
      this.snackBar.open(message, this.i18n.t('common.actions.close'), { duration: 6000 });
      return null;
    } finally {
      this.uploading.set(false);
    }
  }

  protected async pickNewLogo(event: Event): Promise<void> {
    const logo = await this.uploadLogo(event);
    if (logo) this.newLogo.set(logo);
  }

  protected async changeLogo(row: SponsorRow, event: Event): Promise<void> {
    const logo = await this.uploadLogo(event);
    if (!logo) return;
    this.sponsors.update((rows) =>
      rows.map((r) => (r === row ? { ...r, logoAssetId: logo.assetId, logoUrl: logo.preview } : r)),
    );
  }

  protected addSponsor(): void {
    const logo = this.newLogo();
    if (this.newSponsor.invalid || !logo) {
      this.newSponsor.markAllAsTouched();
      if (!logo) {
        this.snackBar.open(this.i18n.t('admin.settings.sponsors.logoRequired'), undefined, {
          duration: 4000,
        });
      }
      return;
    }
    const { name, url } = this.newSponsor.getRawValue();
    const row = this.sponsorRow({
      id: crypto.randomUUID(),
      name: name.trim(),
      url: url.trim() || null,
      logoAssetId: logo.assetId,
      logoUrl: logo.preview,
      visible: true,
    });
    this.sponsors.update((rows) => [...rows, row]);
    this.newSponsor.reset();
    this.newLogo.set(null);
    this.snackBar.open(this.i18n.t('admin.settings.sponsors.added'), undefined, { duration: 4000 });
  }

  async saveSponsors(): Promise<void> {
    const rows = this.sponsors();
    if (rows.some((r) => r.form.invalid)) {
      rows.forEach((r) => r.form.markAllAsTouched());
      return;
    }
    const input = sponsorsInput(
      rows.map((r) => ({ id: r.id, logoAssetId: r.logoAssetId, ...r.form.getRawValue() })),
    );
    const saved = await this.save('sponsors', input);
    if (saved) this.applySponsors(saved.sponsors);
  }

  // ---- Límits -------------------------------------------------------------

  private applyLimits(settings: BoAppSettings): void {
    this.limitsForm.setValue({ ...settings.limits });
    this.limitDefaults.set(settings.limitDefaults);
    this.limitsFromEnv.set(settings.limitsFromEnv);
  }

  protected defaultText(key: keyof UploadLimits): string {
    const value = this.limitDefaults()?.[key];
    return value === undefined ? '—' : new Intl.NumberFormat(this.i18n.intl()).format(value);
  }

  async saveLimits(): Promise<void> {
    if (this.limitsForm.invalid) {
      this.limitsForm.markAllAsTouched();
      return;
    }
    const saved = await this.save('limits', limitsInput(this.limitsForm.getRawValue()));
    if (saved) this.applyLimits(saved);
  }

  async resetLimits(): Promise<void> {
    const saved = await this.save('limits', limitsInput(null));
    if (saved) this.applyLimits(saved);
  }

  // ---- Comú ---------------------------------------------------------------

  private async save(block: Block, input: BoAppSettingsInput): Promise<BoAppSettings | null> {
    this.busy.set(block);
    try {
      const saved = await this.api.saveSettings(input);
      this.snackBar.open(this.i18n.t(`admin.settings.${block}.saved`), undefined, {
        duration: 4000,
      });
      return saved;
    } catch (error) {
      this.snackBar.open(errorMessage(error), this.i18n.t('common.actions.close'), {
        duration: 6000,
      });
      return null;
    } finally {
      this.busy.set(null);
    }
  }
}
