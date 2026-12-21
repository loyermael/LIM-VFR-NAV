/**
 * Réunit les jeux de données de plusieurs pays pour l'affichage et les calculs. Un seul pays : son jeu est rendu tel quel.
 */
import type { FeatureCollection } from "geojson";
import type { ActivityDataset } from "./activities";
import { navToGeoJSON } from "./aeroGeo";
import { BASE_COUNTRY, type CountryPart } from "./countrySlots";
import type { AirfieldDataset, AirspaceDataset, Dataset, DatasetMeta } from "./datasets";
import type { NavDataset } from "./navData";
import type { SpotDataset } from "./spots";

export type AeroParts = readonly CountryPart<Dataset>[];
export const pickParts = <K extends Dataset["id"]>(parts: AeroParts, id: K): Extract<Dataset, { id: K }>[] =>
  parts.map((p) => p.data).filter((d): d is Extract<Dataset, { id: K }> => d.id === id);

/** Date affichée = celle du jeu le plus ancien : elle ne flatte jamais l'ensemble. */
const mergeMeta = (all: readonly DatasetMeta[]): DatasetMeta => ({
  ...(all[0] as DatasetMeta),
  exportedAtMs: Math.min(...all.map((m) => m.exportedAtMs)),
  exactDate: all.every((m) => m.exactDate),
  importedAtMs: Math.max(...all.map((m) => m.importedAtMs)),
  count: all.reduce((s, m) => s + m.count, 0),
  skipped: all.reduce((s, m) => s + m.skipped, 0),
});
function unique<T>(items: readonly T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

export const mergeAirspaces = (all: readonly AirspaceDataset[]): AirspaceDataset | null =>
  all.length < 2 ? all[0] ?? null : { id: "airspaces", meta: mergeMeta(all.map((d) => d.meta)), items: unique(all.flatMap((d) => d.items), (a) => a.id) };
export const mergeAirfields = (all: readonly AirfieldDataset[]): AirfieldDataset | null =>
  all.length < 2 ? all[0] ?? null : { id: "airfields", meta: mergeMeta(all.map((d) => d.meta)), items: unique(all.flatMap((d) => d.items), (a) => a.id) };
export const mergeNav = (all: readonly NavDataset[]): NavDataset | null =>
  all.length < 2 ? all[0] ?? null : {
    id: "navdata", meta: { ...(all[0] as NavDataset).meta, exportedAtMs: Math.min(...all.map((d) => d.meta.exportedAtMs)) },
    navaids: all.flatMap((d) => d.navaids), reporting: all.flatMap((d) => d.reporting), obstacles: all.flatMap((d) => d.obstacles), hang: all.flatMap((d) => d.hang), hotspots: all.flatMap((d) => d.hotspots),
  };
export const mergeActivities = (all: readonly ActivityDataset[]): ActivityDataset | null =>
  all.length < 2 ? all[0] ?? null : { id: "activities", meta: (all[0] as ActivityDataset).meta, items: all.flatMap((d) => d.items) };
/** Les zones de calcul des deux pays se recouvrent : un même sommet y a exactement la même position. */
export const mergeSpots = (all: readonly SpotDataset[]): SpotDataset | null =>
  all.length < 2 ? all[0] ?? null : { id: "spots", meta: (all[0] as SpotDataset).meta, items: unique(all.flatMap((d) => d.items), (s) => `${s[0]},${s[1]}`) };

/**
 * Balises, reports et obstacles, pays par pays : les obstacles officiels d'un pays ne remplacent que les obstacles indicatifs de CE pays.
 * Les centrales nucléaires (liste EDF) ne concernent que la France.
 */
export function navPartsToGeoJSON(parts: AeroParts): FeatureCollection | null {
  const navs = parts.filter((p) => p.data.id === "navdata");
  if (navs.length === 0) return null;
  return {
    type: "FeatureCollection",
    features: navs.flatMap(({ country, data }) => {
      const ona = parts.find((p) => p.country === country && p.data.id === "obstacles")?.data;
      return navToGeoJSON(data as NavDataset, ona?.id === "obstacles" ? ona : null, country === BASE_COUNTRY).features;
    }),
  };
}
