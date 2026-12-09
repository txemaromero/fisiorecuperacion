import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { type CatalogExercise, type ExerciseLoad, MEDICAL_DISCLAIMER } from '@e-rehab/shared';
import { IonButton } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { I18n, tr } from '../i18n/i18n.service';
import { ErButtonDirective } from '../ui/er-button.directive';
import { VideoPlayerComponent } from '../ui/video-player.component';
import { ExerciseThumbComponent } from './exercise-thumb.component';

/** Línies de la càrrega d'un exercici, en l'ordre en què es mostren (RF-07), en l'idioma de la app. */
export function loadLines(load: ExerciseLoad): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  if (load.sets) lines.push({ label: tr('catalog.load.sets'), value: String(load.sets) });
  if (load.reps) lines.push({ label: tr('catalog.load.reps'), value: String(load.reps) });
  if (load.durationSec) {
    lines.push({ label: tr('catalog.load.duration'), value: formatSeconds(load.durationSec) });
  }
  if (load.restSec) {
    lines.push({ label: tr('catalog.load.rest'), value: formatSeconds(load.restSec) });
  }
  if (load.perWeek) {
    const count = load.perWeek;
    lines.push({
      label: tr('catalog.load.frequency'),
      value:
        count === 7
          ? tr('catalog.load.everyDay')
          : tr(`catalog.load.perWeek.${count === 1 ? 'one' : 'other'}`, { count }),
    });
  }
  return lines;
}

function formatSeconds(total: number): string {
  if (total < 60) return tr('catalog.load.seconds', { seconds: total });
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds
    ? tr('catalog.load.minutesSeconds', { minutes, seconds })
    : tr('catalog.load.minutes', { minutes });
}

/**
 * Reproductor dels exercicis d'una sessió (RF-07): vídeo, Anterior/Següent, "Veure descripció" amb la
 * càrrega i les precaucions, miniatures en ordre i "Fet" per a cada exercici. El fan servir la sessió
 * lliure del catàleg i la sessió del pla.
 */
@Component({
  selector: 'er-exercise-player',
  imports: [
    IonButton,
    VideoPlayerComponent,
    ExerciseThumbComponent,
    ErButtonDirective,
    TranslatePipe,
  ],
  template: `
    @if (current(); as exercise) {
      <p class="treatment">{{ heading() }}</p>

      <er-video-player
        [video]="exercise.video"
        [poster]="exercise.thumbnailUrl"
        [posterMedia]="exercise.thumbnail"
        [subtitles]="exercise.subtitles ?? []"
        [title]="exercise.title"
      />

      <div class="nav">
        <ion-button erButton (click)="go(-1)" [disabled]="index() === 0">{{
          'catalog.player.previous' | translate
        }}</ion-button>
        <span class="position" aria-hidden="true">{{ index() + 1 }} / {{ total() }}</span>
        <ion-button erButton (click)="go(1)" [disabled]="index() === total() - 1">{{
          'catalog.player.next' | translate
        }}</ion-button>
      </div>

      <h1 class="title" aria-live="polite" data-testid="exercise-title">
        {{ exercise.title }}
      </h1>

      <div class="actions">
        <ion-button
          erButton
          [pressed]="true"
          [selected]="done().has(exercise.id)"
          [disabled]="readonly()"
          (click)="toggleDone(exercise.id)"
        >
          {{
            (done().has(exercise.id) ? 'catalog.player.done' : 'catalog.player.markDone')
              | translate
          }}
        </ion-button>
        <ion-button
          erButton
          (click)="showDescription.set(!showDescription())"
          [attr.aria-expanded]="showDescription()"
        >
          {{
            (showDescription()
              ? 'catalog.player.hideDescription'
              : 'catalog.player.showDescription'
            ) | translate
          }}
        </ion-button>
      </div>

      @if (showDescription()) {
        <!-- Sense aria-controls: Ionic el passaria al botó del shadow DOM, des d'on aquest id no existeix. -->
        <section class="description" [attr.aria-label]="'catalog.player.description' | translate">
          @for (paragraph of paragraphs(); track $index) {
            <p>{{ paragraph }}</p>
          }
          @if (load().length) {
            <h2 class="er-section-title">{{ 'catalog.player.load' | translate }}</h2>
            <dl class="load">
              @for (line of load(); track line.label) {
                <div>
                  <dt>{{ line.label }}</dt>
                  <dd>{{ line.value }}</dd>
                </div>
              }
            </dl>
          }
          @if (exercise.precautions) {
            <h2 class="er-section-title">{{ 'catalog.player.precautions' | translate }}</h2>
            <p>{{ exercise.precautions }}</p>
          }
          @if (exercise.videoLicense) {
            <p class="license">
              {{ 'catalog.player.license' | translate: { license: exercise.videoLicense } }}
            </p>
          }
          <p class="disclaimer">{{ disclaimer() }}</p>
        </section>
      }

      <h2 class="er-section-title">{{ 'catalog.player.exercises' | translate }}</h2>
      <ol class="grid" [attr.aria-label]="'catalog.player.exercises' | translate">
        @for (item of exercises(); track item.id; let i = $index) {
          <li>
            <button
              type="button"
              class="thumb"
              [class.current]="i === index()"
              [attr.aria-current]="i === index() ? 'step' : null"
              (click)="index.set(i)"
            >
              <!-- El nom accessible surt del contingut (sense aria-label): així coincideix amb el text
                   visible (WCAG 2.5.3). El número de la miniatura és decoratiu. -->
              <er-exercise-thumb
                [number]="i + 1"
                [url]="item.thumbnailUrl"
                [media]="item.thumbnail"
                [done]="done().has(item.id)"
              />
              <span class="thumb-title"
                ><span class="er-visually-hidden">{{ i + 1 }}. </span>{{ item.title }}
                @if (done().has(item.id)) {
                  <span class="er-visually-hidden">
                    {{ 'catalog.player.doneMark' | translate }}</span
                  >
                }
              </span>
            </button>
          </li>
        }
      </ol>

      @if (!readonly()) {
        <ion-button
          erButton
          expand="block"
          [selected]="allDone()"
          [disabled]="busy()"
          (click)="finished.emit()"
          >{{ finishLabel() ?? ('catalog.player.finish' | translate) }}</ion-button
        >
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .treatment {
      margin: 0;
      text-align: center;
      font-weight: 700;
      font-size: 1.1rem;
    }
    .nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .position {
      font-weight: 700;
    }
    .title {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 800;
      text-align: center;
      overflow-wrap: anywhere;
    }
    /* Amb el text gran (rem), els botons i les miniatures passen a menys columnes (WCAG 1.4.10). */
    .actions {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      gap: 0.5rem;
    }
    .actions ion-button {
      font-size: 1.2rem;
    }
    .description {
      background: rgb(11 18 32 / 35%);
      border-radius: 14px;
      padding: 0.25rem 1rem 1rem;
      line-height: 1.55;
    }
    .load {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
      gap: 0.5rem;
      margin: 0;
    }
    .load div {
      background: rgb(255 255 255 / 12%);
      border-radius: 10px;
      padding: 0.5rem 0.75rem;
    }
    dt {
      font-size: 0.875rem;
    }
    dd {
      margin: 0;
      font-weight: 800;
      font-size: 1.15rem;
    }
    .disclaimer {
      font-style: italic;
      font-size: 0.95rem;
    }
    .license {
      font-size: 0.9rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 6.5rem), 1fr));
      gap: 0.5rem;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .thumb {
      display: grid;
      gap: 0.25rem;
      width: 100%;
      min-height: 44px;
      padding: 0.25rem;
      border: 2px solid transparent;
      border-radius: 14px;
      background: none;
      color: #ffffff;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .thumb.current {
      border-color: #ffffff;
      background: rgb(255 255 255 / 15%);
    }
    .thumb:focus-visible {
      outline: 3px solid #ffffff;
      outline-offset: 2px;
    }
    .thumb-title {
      overflow-wrap: anywhere;
      font-size: 0.8rem;
      line-height: 1.25;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
  `,
})
export class ExercisePlayerComponent {
  readonly exercises = input.required<readonly CatalogExercise[]>();
  /** Nom del tractament (a dalt del vídeo). */
  readonly heading = input('');
  /** Exercici on començar (p. ex., des de la cerca). */
  readonly startAt = input('');
  /** Text del botó final (per defecte, «Finalitzar sessió» en l'idioma de la app). */
  readonly finishLabel = input<string | null>(null);
  /** Sessió ja feta o que encara no toca: només es pot mirar. */
  readonly readonly = input(false);
  readonly busy = input(false);
  readonly done = model<ReadonlySet<string>>(new Set());
  readonly finished = output();

  private readonly i18n = inject(I18n);
  readonly index = signal(0);
  protected readonly showDescription = signal(false);
  protected readonly disclaimer = computed(() => MEDICAL_DISCLAIMER[this.i18n.lang()]);

  protected readonly total = computed(() => this.exercises().length);
  protected readonly current = computed(() => this.exercises()[this.index()] ?? null);
  protected readonly paragraphs = computed(() =>
    (this.current()?.description ?? '').split(/\n{2,}/).filter(Boolean),
  );
  protected readonly load = computed(() => loadLines(this.current()?.load ?? {}));
  readonly allDone = computed(
    () => this.total() > 0 && this.exercises().every((e) => this.done().has(e.id)),
  );

  constructor() {
    effect(() => {
      const start = this.exercises().findIndex((e) => e.id === this.startAt());
      if (start > 0) this.index.set(start);
    });
  }

  go(step: number): void {
    this.index.update((i) => Math.min(Math.max(i + step, 0), this.total() - 1));
  }

  toggleDone(id: string): void {
    this.done.update((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }
}
