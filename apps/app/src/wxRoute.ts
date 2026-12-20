/** Météo à l'heure de passage : jugement de chaque terrain et de la route. Fonctions pures (testées). */
import {
  ageMinutes, distance, initialBearing, METAR_STALE_MINUTES, tafOutlook, windComponents, windTriangle,
  type Conditions, type LatLon, type LegWindEstimate, type Metar, type MetersPerSecond, type Taf, type TafPossible,
} from "@lim/core";

/** Données au-delà de cet âge : trop vieilles pour décider. JUGÉ. */
export const DATASET_STALE_MIN = 180;

/** ok = Correct, mid = Limite, bad = Mauvais, na = pas de prévision lisible, old = trop ancien. */
export type WxLevel = "ok" | "mid" | "bad" | "na" | "old";
const RANK: Record<WxLevel, number> = { ok: 0, old: 1, na: 1, mid: 2, bad: 3 };
export const worseLevel = (a: WxLevel, b: WxLevel): WxLevel => (RANK[b] > RANK[a] ? b : a);

/**
 * Niveau d'un temps donné. Plafond et visibilité : repères américains (VFR / MVFR / IFR et moins).
 * En plus (JUGÉ) : orage, grêle ou précipitation verglaçante = Mauvais ; cumulonimbus ou texte non décodé = au moins Limite.
 */
export function levelOf(c: Conditions, notDecoded: string | null = null): WxLevel {
  const wx = c.weather ?? "";
  if (/TS|GR|FZRA|FZDZ|\+FC|SQ/.test(wx)) return "bad";
  if (c.category === "IFR" || c.category === "LIFR") return "bad";
  if (c.category === "MVFR" || c.clouds.some((l) => l.type === "CB") || notDecoded !== null) return "mid";
  return c.category === null ? "na" : "ok";
}

export interface StationWx {
  readonly level: WxLevel;
  /** Temps affiché en grand, et d'où il vient. */
  readonly shown: Conditions | null;
  readonly source: "taf" | "metar" | null;
  /** Dégradations possibles autour du passage, la plus grave d'abord. */
  readonly worse: readonly (TafPossible & { readonly level: WxLevel })[];
  /** Le temps observé maintenant est plus mauvais que la prévision, et le passage est proche. */
  readonly observedWorse: boolean;
  /** Un TAF existe mais ne couvre pas l'heure demandée. */
  readonly outOfRange: boolean;
}

export function assessStation(metar: Metar | null, taf: Taf | null, atMs: number, nowMs: number): StationWx {
  const fresh = metar !== null && ageMinutes(metar.observedAt, nowMs) <= METAR_STALE_MINUTES;
  const seen = metar !== null && fresh ? levelOf(metar.conditions) : null;
  const o = taf ? tafOutlook(taf, atMs) : null;
  if (!o) {
    const level: WxLevel = metar === null ? "na" : seen === null ? "old" : seen === "bad" || seen === "mid" ? seen : "na";
    return { level, shown: metar?.conditions ?? null, source: metar ? "metar" : null, worse: [], observedWorse: false, outOfRange: taf !== null };
  }
  const base = levelOf(o.base.conditions, o.base.notDecoded);
  const worse = o.others.map((x) => ({ ...x, level: levelOf(x.conditions, x.notDecoded) })).filter((x) => x.level !== "ok" && RANK[x.level] >= RANK[base] && x.conditions !== o.base.conditions)
    .sort((a, b) => RANK[b.level] - RANK[a.level] || a.from - b.from);
  let level = worse.reduce<WxLevel>((l, x) => worseLevel(l, x.level), base);
  const soon = metar !== null && atMs - metar.observedAt <= METAR_STALE_MINUTES * 60_000;
  const observedWorse = seen !== null && soon && RANK[seen] > RANK[level];
  if (observedWorse && seen !== null) level = seen;
  return { level, shown: o.base.conditions, source: "taf", worse, observedWorse, outOfRange: false };
}

/** Heure de passage (ms) à une distance du départ : vitesse de chaque branche. Au-delà de la dernière branche : heure d'arrivée. */
export function passageMs(startMs: number, along: number, legs: readonly { readonly distance: number; readonly seconds: number }[]): number {
  let left = along, t = 0;
  for (const l of legs) {
    if (left <= l.distance) return startMs + (t + (l.distance > 0 ? (l.seconds * left) / l.distance : 0)) * 1000;
    left -= l.distance;
    t += l.seconds;
  }
  return startMs + t * 1000;
}

/** Départ retenu pour la météo : une heure de décollage dépassée ne sert plus, on calcule pour maintenant. */
export const wxStart = (departureMs: number | null, nowMs: number): { startMs: number; kind: "planned" | "now" | "past" } =>
  departureMs === null ? { startMs: nowMs, kind: "now" } : departureMs < nowMs ? { startMs: nowMs, kind: "past" } : { startMs: departureMs, kind: "planned" };

/** Extrémités de la route sans aucune station à portée : la météo ne dit rien de cet endroit. */
export function uncoveredEnds(points: readonly { readonly position: LatLon }[], stations: readonly { lat: number; lon: number }[], radiusM: number): ("start" | "end")[] {
  const far = (q: LatLon) => !stations.some((s) => distance(q, { lat: s.lat, lon: s.lon }) <= radiusM);
  const first = points[0], last = points[points.length - 1];
  return [...(first && far(first.position) ? ["start" as const] : []), ...(last && points.length > 1 && far(last.position) ? ["end" as const] : [])];
}

/** Effet du vent sur toute la route : composante de face moyenne (m/s, négative = arrière) et secondes en plus. null si une branche n'a pas de vent ou est impossible. */
export function windEffect(points: readonly { readonly position: LatLon }[], estimates: readonly LegWindEstimate[], tas: number): { headwind: number; totalSeconds: number; extraSeconds: number } | null {
  if (points.length < 2 || estimates.length !== points.length - 1) return null;
  let dist = 0, head = 0, total = 0;
  for (const e of estimates) {
    const a = points[e.leg], b = points[e.leg + 1];
    if (!a || !b || !e.wind) return null;
    const d = distance(a.position, b.position) as number;
    const course = initialBearing(a.position, b.position);
    const tri = windTriangle(course, tas as MetersPerSecond, e.wind);
    if (!tri) return null;
    dist += d;
    head += windComponents(course, e.wind).headwind * d;
    total += d / tri.groundSpeed;
  }
  return dist === 0 ? null : { headwind: head / dist, totalSeconds: total, extraSeconds: total - dist / tas };
}
