/** Bandeau de vol du bas d'écran : complet sur la carte, une ligne ailleurs en vol, rien ailleurs au sol. Fonctions pures (testées). */
export type BottomBar = "grid" | "line" | "none";

export const bottomBar = (mapActive: boolean, flying: boolean): BottomBar => (mapActive ? "grid" : flying ? "line" : "none");

export type LineField = "gs" | "trk" | "wpt" | "dist" | "alt";

/** Ligne de vol hors de la carte : où l'on va si un point est visé, sinon la marche de l'avion. Trois valeurs au plus. */
export const lineFields = (hasTarget: boolean): readonly LineField[] => (hasTarget ? ["wpt", "dist", "alt"] : ["gs", "trk", "alt"]);

/** Jeu de chiffres affiché sur la carte : 0 = navigation, 1 = heures et altitude prévue. */
export type BarSet = 0 | 1;

/** Glissement horizontal franc sur le bandeau (px) : assez long et nettement plus horizontal que vertical, pour ne pas confondre avec un toucher. */
export const isBarSwipe = (dx: number, dy: number): boolean => Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy);

/** Heure « 14:05 » (locale) ou UTC. */
export function clockText(ms: number, utc: boolean): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return utc ? `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * Heure d'arrivée (ms) à la vitesse sol du moment : temps jusqu'au point visé, puis longueur des branches suivantes.
 * null sous 20 kt (même seuil que « en vol ») : au roulage, l'heure calculée n'aurait aucun sens.
 */
export function arrivalMs(nowMs: number, timeToPoint: number | null, groundSpeed: number | null, remainingM: number): number | null {
  if (timeToPoint === null || groundSpeed === null || groundSpeed < 10.29) return null;
  return nowMs + (timeToPoint + remainingM / groundSpeed) * 1000;
}

/**
 * Mémoire « vol en cours ». Seul un GPS correct qui donne une vitesse faible met fin au vol : un signal perdu, périmé ou sans vitesse
 * garde l'état précédent, pour que la ligne de vol affiche « GPS PERDU » au lieu de disparaître.
 */
export function nextFlightLatch(prev: boolean, inFlight: boolean, status: string, groundSpeed: number | null): boolean {
  if (inFlight) return true;
  return status === "ok" && groundSpeed !== null ? false : prev;
}
