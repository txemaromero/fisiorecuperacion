import { Component, input } from '@angular/core';

interface Ball {
  cx: number;
  cy: number;
  r: number;
}

const SAMPLES = 48;
const BALLS = 7;

/** Corba en S (la columna) de dalt a baix del viewBox 100 × 160. */
function point(t: number): { x: number; y: number } {
  return { x: 50 + 22 * Math.sin(2 * Math.PI * t), y: 12 + 136 * t };
}

const PATH = Array.from({ length: SAMPLES + 1 }, (_, i) => {
  const { x, y } = point(i / SAMPLES);
  return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
}).join(' ');

/** Boles al llarg de la corba, més grans com més a prop del centre (RF-01). */
const BALL_LIST: Ball[] = Array.from({ length: BALLS }, (_, i) => {
  const t = (i + 0.5) / BALLS;
  const { x, y } = point(t);
  return { cx: +x.toFixed(2), cy: +y.toFixed(2), r: +(3 + 6 * Math.sin(Math.PI * t)).toFixed(2) };
});

/**
 * Motiu gràfic de Fisiorecuperación (RF-01): una corba en forma de S amb boles blanques de mida
 * creixent cap al centre, que representa la columna vertebral. Dibuix propi en SVG.
 */
@Component({
  selector: 'er-logo',
  template: `
    <svg
      viewBox="0 0 100 160"
      [attr.width]="size() * 0.625"
      [attr.height]="size()"
      [attr.role]="label() ? 'img' : null"
      [attr.aria-label]="label() || null"
      [attr.aria-hidden]="label() ? null : 'true'"
      focusable="false"
    >
      <path
        [attr.d]="path"
        fill="none"
        stroke="currentColor"
        stroke-opacity="0.55"
        stroke-width="3"
        stroke-linecap="round"
      />
      @for (ball of balls; track $index) {
        <circle [attr.cx]="ball.cx" [attr.cy]="ball.cy" [attr.r]="ball.r" fill="currentColor" />
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      color: #ffffff;
      line-height: 0;
    }
  `,
})
export class LogoComponent {
  /** Alçada en píxels. */
  readonly size = input(96);
  /** Text alternatiu; sense etiqueta, el logo és decoratiu. */
  readonly label = input('');

  protected readonly path = PATH;
  protected readonly balls = BALL_LIST;
}
