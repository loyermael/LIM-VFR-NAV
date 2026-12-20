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
