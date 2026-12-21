/**
 * Météo de plusieurs pays. La base (France, rafraîchie par le relais) l'emporte pour les stations qu'elle contient ; les autres pays
 * complètent. L'âge affiché est celui de la base : un complément plus vieux ne doit donc jamais passer pour récent.
 *  - METAR : chaque observation porte son heure, l'app la juge « trop ancienne » d'elle-même ;
 *  - TAF : un TAF d'une liste trop vieille a pu être remplacé depuis, il n'est pas repris.
 */
import { BASE_COUNTRY, type CountryPart } from "./countrySlots";
import type { MetarSet, SigmetSet, TafSet, WxSet } from "./wxData";
import { DATASET_STALE_MIN } from "./wxRoute";

export type WxParts = readonly CountryPart<WxSet>[];
const pick = <K extends WxSet["id"]>(parts: WxParts, id: K): Extract<WxSet, { id: K }>[] =>
  [...parts].sort((a, b) => Number(b.country === BASE_COUNTRY) - Number(a.country === BASE_COUNTRY)).map((p) => p.data).filter((d): d is Extract<WxSet, { id: K }> => d.id === id);

export function mergeMetars(parts: WxParts): MetarSet | null {
  const [base, ...rest] = pick(parts, "metar");
  if (!base || rest.length === 0) return base ?? null;
  const newest = new Map<string, MetarSet["items"][number]>();
  for (const m of [base, ...rest].flatMap((s) => s.items)) {
    const cur = newest.get(m.station);
    if (!cur || m.observedAt > cur.observedAt) newest.set(m.station, m);
  }
  return { ...base, items: [...newest.values()] };
}

export function mergeTafs(parts: WxParts, nowMs: number): TafSet | null {
  const [base, ...rest] = pick(parts, "taf");
  if (!base || rest.length === 0) return base ?? null;
  const items = [...base.items];
  const known = new Set(items.map((x) => x.station));
  for (const s of rest) {
    if (nowMs - s.meta.fetchedAtMs > DATASET_STALE_MIN * 60_000) continue;
    items.push(...s.items.filter((x) => !known.has(x.station)));
    for (const x of s.items) known.add(x.station);
  }
  return { ...base, items };
}

/** Les SIGMET sont mondiaux dans chaque pays : la liste la plus récente suffit (les réunir ferait revivre un SIGMET annulé). */
export const newestSigmets = (parts: WxParts): SigmetSet | null =>
  pick(parts, "sigmet").reduce<SigmetSet | null>((a, b) => (a && a.meta.fetchedAtMs >= b.meta.fetchedAtMs ? a : b), null);
