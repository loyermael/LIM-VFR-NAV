/** Place des boutons de carte au-dessus d'un panneau ouvert en bas. Fonctions pures (testées). */
export type MapControls = "all" | "center" | "none";

const BTN = 56;
const GAP = 8;
/** Rangée du haut (pastille GPS, nom de la route) + marges au-dessus et au-dessous de la colonne. */
const RESERVED = 12 + 36 + 12 + 12;
const column = (n: number) => n * BTN + (n - 1) * GAP;

/**
 * Boutons montrés dans la hauteur de carte restée libre : jamais un bouton coupé.
 * - all : tous ; center : centrer, orientation ; none : plus de place.
 */
export function mapControls(freeHeight: number | null): MapControls {
  if (freeHeight === null) return "all";
  if (freeHeight >= RESERVED + column(5)) return "all";
  if (freeHeight >= RESERVED + column(2)) return "center";
  return "none";
}

/** Le panneau passe-t-il sous la colonne de boutons, à gauche de la carte ? (Sur grand écran il est rangé à droite.) */
export const sheetCoversControls = (sheetLeft: number, stageLeft: number): boolean => sheetLeft - stageLeft < 12 + BTN;

/** Écart minimal (px) entre deux étiquettes du même côté de la ligne de vitesse, et entre l'avion et la première. */
const LABEL_GAP = 44, PLANE_GAP = 26;

/**
 * Étiquettes « 1 min, 2 min, 5 min » à montrer, d'après leur distance à l'avion (px, croissante). Elles alternent de côté ;
 * en partant de la plus lointaine, celle qui toucherait sa voisine ou l'avion est retirée (son trait reste).
 */
export function vectorLabels(dist: readonly number[]): boolean[] {
  const last: [number, number] = [Infinity, Infinity];
  const out = dist.map(() => false);
  for (let i = dist.length - 1; i >= 0; i--) {
    const d = dist[i]!, side = i % 2 === 0 ? 0 : 1;
    if (d < PLANE_GAP || last[side] - d < LABEL_GAP) continue;
    out[i] = true;
    last[side] = d;
  }
  return out;
}

/** Décalage (px, y vers le bas) qui pose une étiquette d'environ 44 × 18 px à côté de la ligne ; angle à l'écran, 0 = vers le haut. */
export function vectorLabelOffset(screenDeg: number, side: 1 | -1): [number, number] {
  const a = (screenDeg * Math.PI) / 180, nx = Math.cos(a) * side, ny = Math.sin(a) * side;
  const d = 12 + Math.abs(nx) * 22 + Math.abs(ny) * 9;
  return [Math.round(nx * d), Math.round(ny * d)];
}
