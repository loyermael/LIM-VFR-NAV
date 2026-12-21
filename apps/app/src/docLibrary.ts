import type { Airfield } from "@lim/core";
import type { DocKind } from "./docStore";
import { icaoAt } from "./notam";

/** Ce qu'il faut d'un document pour ranger la bibliothèque. */
export interface DocLite {
  readonly id: string;
  readonly name: string;
  readonly kind: DocKind;
  readonly icao: string;
  readonly addedAt: number;
}

/** Nom ramené à l'essentiel (minuscules, lettres seulement) : deux éditions d'un même document ont la même clé. */
export const docKey = (d: Pick<DocLite, "name" | "kind" | "icao">): string =>
  `${d.icao.toUpperCase()}|${d.kind}|${d.name.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")}`;

/**
 * Anciennes éditions : documents liés à un terrain qui ont le même terrain, le même type et le même nom (aux chiffres près) qu'un document
 * importé plus tard. Seul le plus récent de chaque groupe est gardé ; les autres sont rendus (identifiants).
 */
export function replacedIds(docs: readonly DocLite[]): Set<string> {
  const groups = new Map<string, DocLite[]>();
  for (const d of docs) {
    if (!d.icao) continue;
    const k = docKey(d);
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const out = new Set<string>();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const newest = g.reduce((a, b) => (b.addedAt > a.addedAt ? b : a));
    for (const d of g) if (d.id !== newest.id) out.add(d.id);
  }
  return out;
}

export type RouteRole = "dep" | "arr" | "via";

/** Terrains posés sur la route (départ, étapes, arrivée), dans l'ordre, sans doublon. */
export function routeAirfields(points: readonly { position: { lat: number; lon: number } }[], airfields: readonly Airfield[]): { icao: string; role: RouteRole }[] {
  const out: { icao: string; role: RouteRole }[] = [];
  points.forEach((p, i) => {
    const icao = icaoAt(p.position, airfields);
    if (!icao || out.some((x) => x.icao === icao)) return;
    out.push({ icao, role: i === 0 ? "dep" : i === points.length - 1 ? "arr" : "via" });
  });
  // L'arrivée reste en dernier même si elle est aussi une étape ; un aller-retour garde son départ.
  return out;
}

const RECENT_KEY = "lim.docs.recent";
/** Derniers documents ouverts (identifiants, le plus récent d'abord). */
export function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
  } catch {
    return [];
  }
}
export function pushRecent(list: readonly string[], id: string): string[] {
  const next = [id, ...list.filter((x) => x !== id)].slice(0, 3);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* stockage plein : sans effet */ }
  return next;
}
