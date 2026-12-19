/** Bandeau de vol du bas d'écran : complet sur la carte, une ligne ailleurs en vol, rien ailleurs au sol. Fonctions pures (testées). */
export type BottomBar = "grid" | "line" | "none";

export const bottomBar = (mapActive: boolean, flying: boolean): BottomBar => (mapActive ? "grid" : flying ? "line" : "none");

export type LineField = "gs" | "trk" | "wpt" | "dist" | "alt";

/** Ligne de vol hors de la carte : où l'on va si un point est visé, sinon la marche de l'avion. Trois valeurs au plus. */
export const lineFields = (hasTarget: boolean): readonly LineField[] => (hasTarget ? ["wpt", "dist", "alt"] : ["gs", "trk", "alt"]);

/**
 * Mémoire « vol en cours ». Seul un GPS correct qui donne une vitesse faible met fin au vol : un signal perdu, périmé ou sans vitesse
 * garde l'état précédent, pour que la ligne de vol affiche « GPS PERDU » au lieu de disparaître.
 */
export function nextFlightLatch(prev: boolean, inFlight: boolean, status: string, groundSpeed: number | null): boolean {
  if (inFlight) return true;
  return status === "ok" && groundSpeed !== null ? false : prev;
}
