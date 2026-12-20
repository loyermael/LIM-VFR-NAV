/**
 * Carte allégée vue de loin : 0 = loin (pays), 1 = région, 2 = échelle du vol, où rien n'est jamais retiré.
 * Chaque espace et chaque terrain porte le premier niveau où il s'affiche. Les espaces traversés par la route restent à toutes les échelles.
 * Seul le dessin change : les alertes et la fiche du double appui travaillent toujours sur tous les espaces.
 */
import { flightLevelToMeters, type Airfield, type Airspace } from "@lim/core";
import { airspaceStyle, floorMeters } from "./aeroGeo";

export type DetailLevel = 0 | 1 | 2;
export const REGION_ZOOM = 6.4;
export const FLIGHT_ZOOM = 7.6;
export const detailLevel = (zoom: number): DetailLevel => (zoom >= FLIGHT_ZOOM ? 2 : zoom >= REGION_ZOOM ? 1 : 0);

const RED = new Set(["pro", "res", "rtba"]);
const CTL = new Set(["ca", "cbd", "ce", "rmz"]);

export function airspaceLevel(a: Pick<Airspace, "type" | "icaoClass" | "name" | "lower" | "bbox">): DetailLevel {
  const sty = airspaceStyle(a);
  /** Plus grande dimension, en degrés de latitude (un degré de longitude en vaut environ 0,7 en France). */
  const size = Math.max((a.bbox.east - a.bbox.west) * 0.7, a.bbox.north - a.bbox.south);
  if (sty === "ca") return 0;
  if (sty === "cbd" && (a.type === 4 || a.type === 7) && size >= 0.55) return 0;
  if ((sty === "pro" || sty === "res") && size >= 1.1) return 0;
  if (CTL.has(sty)) return sty === "ce" && size <= 0.35 ? 2 : 1;
  if (RED.has(sty)) return size >= 0.2 ? 1 : 2;
  return 2;
}

export function airfieldLevel(a: Pick<Airfield, "icao" | "runways">): DetailLevel {
  if (!a.icao || !a.runways.some((r) => r.paved === true)) return 2;
  return Math.max(0, ...a.runways.map((r) => r.lengthM ?? 0)) >= 2300 ? 0 : 1;
}

export interface MapArea { readonly west: number; readonly south: number; readonly east: number; readonly north: number }

/** Nombre d'espaces non dessinés dans la partie visible de la carte, parmi ceux que l'utilisateur a demandé à voir. */
export function hiddenCount(spaces: readonly Airspace[], level: DetailLevel, keep: ReadonlySet<string>, view: MapArea, ceilingFL: number): number {
  if (level === 2) return 0;
  const top = flightLevelToMeters(ceilingFL);
  let n = 0;
  for (const a of spaces) {
    if (a.bbox.east < view.west || a.bbox.west > view.east || a.bbox.north < view.south || a.bbox.south > view.north) continue;
    if (keep.has(a.id) || floorMeters(a) >= top || airspaceLevel(a) <= level) continue;
    n++;
  }
  return n;
}

const LIGHT_KEY = "lim.mapLight.v1";
const HINT_KEY = "lim.mapHint.v1";
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* stockage bloqué : valable pour la session */ } };
export const loadMapLight = (): boolean => read(LIGHT_KEY) !== "0";
export const saveMapLight = (on: boolean): void => write(LIGHT_KEY, on ? "1" : "0");
export const loadHintSeen = (): boolean => read(HINT_KEY) === "1";
export const saveHintSeen = (): void => write(HINT_KEY, "1");
