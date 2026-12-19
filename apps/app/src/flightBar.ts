/** Bandeau de vol du bas d'écran : complet sur la carte, une ligne ailleurs en vol, rien ailleurs au sol. Fonctions pures (testées). */
export type BottomBar = "grid" | "line" | "none";

export const bottomBar = (mapActive: boolean, flying: boolean): BottomBar => (mapActive ? "grid" : flying ? "line" : "none");

/**
 * Mémoire « vol en cours ». Seul un GPS correct qui donne une vitesse faible met fin au vol : un signal perdu, périmé ou sans vitesse
 * garde l'état précédent, pour que la ligne de vol affiche « GPS PERDU » au lieu de disparaître.
 */
export function nextFlightLatch(prev: boolean, inFlight: boolean, status: string, groundSpeed: number | null): boolean {
  if (inFlight) return true;
  return status === "ok" && groundSpeed !== null ? false : prev;
}
