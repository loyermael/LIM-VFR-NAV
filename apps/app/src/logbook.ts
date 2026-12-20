import { LANDING_SPEED_MPS, TAKEOFF_CONFIRM_S, TAKEOFF_SPEED_MPS, distance, nearestAirfields, trackStats, type Airfield, type LatLon, type TrackPoint } from "@lim/core";
import type { FlightPlanSnapshot, TrackRecord } from "./trackStore";

/** Carnet de vol : calculs purs à partir des traces. Le temps de vol va du décollage à l'atterrissage, jamais du roulage. */

/** Un terrain est reconnu à moins de 3 km du point de décollage ou d'atterrissage (JUGÉ, même valeur que les NOTAM). */
export const FIELD_RADIUS_M = 3000;
/** Départ et arrivée réels à moins de 5 km de ceux de la route : c'est bien ce vol qui était prévu (JUGÉ). */
export const PLAN_MATCH_M = 5000;

export interface FlightTimes {
  /** null = aucun décollage trouvé (essai au sol) : le vol ne compte pas. */
  readonly takeoffMs: number | null;
  readonly endMs: number | null;
  /** Faux si la trace s'arrête en l'air : `endMs` est alors l'heure du dernier point. */
  readonly landed: boolean;
}

/**
 * Décollage et atterrissage : ceux de l'enregistreur s'il les a vus, sinon retrouvés dans les points avec les mêmes seuils
 * (enregistrement lancé ou arrêté à la main, appli coupée).
 */
export function flightTimes(tr: Pick<TrackRecord, "points" | "takeoffMs" | "landingMs">): FlightTimes {
  const pts = tr.points;
  let takeoff = tr.takeoffMs;
  if (takeoff === null) {
    let since: number | null = null;
    for (const p of pts) {
      if (p.gs === null || p.gs < TAKEOFF_SPEED_MPS) { since = null; continue; }
      since ??= p.t;
      if (p.t - since >= TAKEOFF_CONFIRM_S * 1000) { takeoff = since; break; }
    }
  }
  if (takeoff === null) return { takeoffMs: null, endMs: null, landed: false };
  if (tr.landingMs !== null) return { takeoffMs: takeoff, endMs: tr.landingMs, landed: true };
  let i = pts.length - 1;
  let slow: number | null = null;
  // Une vitesse inconnue ne prouve pas l'atterrissage : on s'arrête dessus.
  while (i >= 0 && (pts[i] as TrackPoint).t > takeoff) {
    const p = pts[i] as TrackPoint;
    if (p.gs === null || p.gs >= LANDING_SPEED_MPS) break;
    slow = p.t;
    i--;
  }
  const last = pts[pts.length - 1];
  return slow !== null ? { takeoffMs: takeoff, endMs: slow, landed: true } : { takeoffMs: takeoff, endMs: last ? Math.max(last.t, takeoff) : takeoff, landed: false };
}

/** Minutes entières depuis 1970 : les heures affichées et les durées partent du même arrondi, donc tombent toujours juste. */
export const minuteOf = (ms: number): number => Math.round(ms / 60000);
/** « 13:04 » UTC, arrondi à la minute comme la durée. */
export const utcHm = (ms: number): string => new Date(minuteOf(ms) * 60000).toISOString().slice(11, 16);
/** « 1 h 06 ». */
export const hoursMinutes = (min: number): string => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
/** Centièmes d'heure : « 1,10 h » (fr), « 1.10 h » (en). */
export const hundredths = (min: number, lang: "fr" | "en"): string => `${lang === "fr" ? (min / 60).toFixed(2).replace(".", ",") : (min / 60).toFixed(2)} h`;

export interface Flight extends FlightTimes {
  readonly track: TrackRecord;
  /** Temps de vol en minutes entières, ou null sans décollage. */
  readonly minutes: number | null;
  /** Distance du décollage à l'atterrissage (m) ; de toute la trace sans décollage. */
  readonly distance: number;
  /** Durée de la trace (s). */
  readonly traceSeconds: number;
  readonly from: TrackPoint | null;
  readonly to: TrackPoint | null;
}

const cache = new WeakMap<TrackRecord, Flight>();
/** Résumé d'un vol, calculé une seule fois par version de la trace (une trace peut avoir des milliers de points). */
export function flightOf(tr: TrackRecord): Flight {
  const hit = cache.get(tr);
  if (hit) return hit;
  const tm = flightTimes(tr);
  const flown = tm.takeoffMs === null || tm.endMs === null ? tr.points : tr.points.filter((p) => p.t >= (tm.takeoffMs as number) && p.t <= (tm.endMs as number));
  const f: Flight = {
    ...tm, track: tr,
    minutes: tm.takeoffMs === null || tm.endMs === null ? null : minuteOf(tm.endMs) - minuteOf(tm.takeoffMs),
    distance: trackStats(flown).distance,
    traceSeconds: trackStats(tr.points).duration,
    from: tm.takeoffMs === null ? null : (flown[0] ?? null),
    to: tm.landed ? (flown[flown.length - 1] ?? null) : null,
  };
  cache.set(tr, f);
  return f;
}

const pos = (p: { lat: number; lon: number }): LatLon => ({ lat: p.lat, lon: p.lon });

export function fieldAt(p: TrackPoint | null, airfields: readonly Airfield[]): Airfield | null {
  if (!p) return null;
  const n = nearestAirfields(pos(p), airfields, 1)[0];
  return n && n.distance <= FIELD_RADIUS_M ? n.airfield : null;
}

/** La route prévue correspond-elle au vol fait ? Sinon comparer les temps n'a pas de sens (route d'un autre vol restée active). */
export function planMatches(plan: FlightPlanSnapshot, f: Flight): boolean {
  const a = plan.points[0], b = plan.points[plan.points.length - 1];
  if (!a || !b || !f.from || !f.to) return false;
  return distance(pos(a), pos(f.from)) <= PLAN_MATCH_M && distance(pos(b), pos(f.to)) <= PLAN_MATCH_M;
}

/** « VILLEFRANCHE TARARE » (écriture du SIA) → « Villefranche Tarare » ; un nom déjà en minuscules reste tel quel. */
export const readableName = (name: string): string =>
  /\p{Ll}/u.test(name) ? name : name.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

export interface Sum { readonly flights: number; readonly minutes: number }
/** Totaux du mois et de l'année de `nowMs` (UTC) : additionnés en minutes. Simulations et essais au sol exclus. */
export function totals(flights: readonly Flight[], nowMs: number): { month: Sum; year: Sum } {
  const now = new Date(nowMs);
  const sum = (keep: (d: Date) => boolean): Sum => {
    const l = flights.filter((f) => f.minutes !== null && !f.track.simulated && keep(new Date(f.takeoffMs as number)));
    return { flights: l.length, minutes: l.reduce((a, f) => a + (f.minutes as number), 0) };
  };
  const sameYear = (d: Date) => d.getUTCFullYear() === now.getUTCFullYear();
  return { month: sum((d) => sameYear(d) && d.getUTCMonth() === now.getUTCMonth()), year: sum(sameYear) };
}

/** Le nom a-t-il été choisi par l'utilisateur ? (le nom automatique est « Vol 2026-12-20 13:04 UTC ») */
export const isCustomName = (name: string): boolean => !/^Vol \d{4}-\d\d-\d\d \d\d:\d\d UTC$/.test(name);
