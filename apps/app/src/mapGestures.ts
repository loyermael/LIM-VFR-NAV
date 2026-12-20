/**
 * Gestes d'un doigt quand la carte suit l'avion (idée reprise de XCSoar, sans son code) :
 * haut / bas = zoom, gauche / droite = autre jeu de chiffres. Carte déplacée : le doigt la déplace, comme d'habitude.
 * Deux doigts : zoom centré sur l'avion, puis carte libre si la main se déplace. Fonctions pures (testées).
 */
export type GestureAxis = "v" | "h" | null;

/** En dessous, c'est un appui et non un geste. */
export const GESTURE_SLOP = 14;
/** Un cran de zoom tous les 70 px (le premier dès 40 px), d'un demi-niveau : environ 1,4 fois. */
export const NOTCH_PX = 70;
export const NOTCH_ZOOM = 0.5;
export const SWIPE_PX = 45;
/** Déplacement du milieu des deux doigts à partir duquel la carte quitte l'avion. */
export const RELEASE_PX = 40;

/** Sens du geste, décidé une seule fois ; en diagonale on attend d'en savoir plus. */
export function gestureAxis(dx: number, dy: number): GestureAxis {
  if (Math.hypot(dx, dy) < GESTURE_SLOP) return null;
  if (Math.abs(dy) > 1.2 * Math.abs(dx)) return "v";
  if (Math.abs(dx) > 1.2 * Math.abs(dy)) return "h";
  return null;
}

/** Crans de zoom pour un glissement vertical (vers le haut = positif = zoom avant). */
export function zoomNotches(dy: number): number {
  const n = Math.floor((Math.abs(dy) + NOTCH_PX - 40) / NOTCH_PX);
  return n === 0 ? 0 : dy < 0 ? n : -n;
}

export const isPageSwipe = (dx: number): boolean => Math.abs(dx) >= SWIPE_PX;

/** Niveau de zoom d'un pincement, borné comme les autres zooms. */
export const pinchZoom = (start: number, d0: number, d: number): number =>
  Math.max(2, Math.min(18, start + Math.log2(Math.max(20, d) / Math.max(20, d0))));
