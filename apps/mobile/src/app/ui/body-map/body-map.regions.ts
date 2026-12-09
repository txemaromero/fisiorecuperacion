import type { BodyRegionId } from '@e-rehab/shared';

/**
 * Regions clicables del mapa corporal (viewBox 200 × 420). Els identificadors són els de
 * `BODY_REGION_IDS` (@e-rehab/shared), els únics que l'API accepta als `svgRegionIds` de les zones.
 * Dibuix propi i estilitzat (RF-04).
 *
 * `-r`/`-l` són el costat dret/esquerre de la persona: a la vista anterior, el dret queda a l'esquerra.
 */
export interface BodyRegion {
  id: BodyRegionId;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

const circle = (id: BodyRegionId, cx: number, cy: number, r = 17): BodyRegion => ({
  id,
  cx,
  cy,
  rx: r,
  ry: r,
});

const LIMBS: BodyRegion[] = [
  circle('shoulder-r', 62, 86),
  circle('shoulder-l', 138, 86),
  circle('elbow-r', 46, 152),
  circle('elbow-l', 154, 152),
  circle('ankle-r', 82, 374),
  circle('ankle-l', 118, 374),
];

export const FRONT_REGIONS: BodyRegion[] = [
  ...LIMBS,
  circle('wrist-r', 38, 222),
  circle('wrist-l', 162, 222),
  circle('hip-r', 80, 206),
  circle('hip-l', 120, 206),
  circle('knee-r', 80, 296),
  circle('knee-l', 120, 296),
  { id: 'foot-r', cx: 74, cy: 402, rx: 18, ry: 12 },
  { id: 'foot-l', cx: 126, cy: 402, rx: 18, ry: 12 },
];

/** A la vista posterior, la dreta de la persona queda a la dreta: s'intercanvien els costats. */
const mirror = (region: BodyRegion): BodyRegion => ({ ...region, cx: 200 - region.cx });

export const BACK_REGIONS: BodyRegion[] = [
  ...LIMBS.map(mirror),
  circle('neck', 100, 66, 15),
  { id: 'lower-back', cx: 100, cy: 182, rx: 30, ry: 20 },
];

/** Silueta (comuna a les dues vistes): cap, coll, tronc i extremitats com a traços arrodonits. */
export const SILHOUETTE = {
  head: { cx: 100, cy: 34, r: 24 },
  torso:
    'M64 74 Q100 64 136 74 Q148 80 146 98 L134 200 Q132 214 118 218 L82 218 Q68 214 66 200 L54 98 Q52 80 64 74 Z',
  limbs: [
    // braços (espatlla → colze → canell)
    'M60 88 L46 152 L38 220',
    'M140 88 L154 152 L162 220',
    // cames (maluc → genoll → turmell)
    'M82 212 L80 296 L82 372',
    'M118 212 L120 296 L118 372',
  ],
  neck: { x: 92, y: 54, width: 16, height: 16 },
  hands: [
    { cx: 36, cy: 236, rx: 9, ry: 13 },
    { cx: 164, cy: 236, rx: 9, ry: 13 },
  ],
  feet: [
    { cx: 76, cy: 400, rx: 15, ry: 8 },
    { cx: 124, cy: 400, rx: 15, ry: 8 },
  ],
} as const;
