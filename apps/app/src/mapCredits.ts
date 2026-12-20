import type { BaseMapPrefs } from "./baseMaps";
import { AERO_ATTRIBUTION, IGN_ATTRIBUTION } from "./baseMaps";

/** Durée du crédit sur la carte : OpenStreetMap demande au moins 5 s avant de le masquer. */
export const CREDIT_MS = 6000;
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

/** Crédits des cartes affichées en ce moment (vide si aucun fond). Le crédit complet reste dans Calques. */
export function mapCredits(p: BaseMapPrefs, radar: boolean): string[] {
  const out: string[] = [];
  if (p.base === "aero") out.push(AERO_ATTRIBUTION);
  if (p.base === "plan" || p.base === "ortho" || p.relief) out.push(IGN_ATTRIBUTION);
  if (radar) out.push("© RainViewer");
  return out;
}
