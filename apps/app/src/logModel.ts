import {
  airspacesAt, formatAngle, formatQuantity, nearestAirfields, unitLabel, windAt,
  type Aircraft, type Airfield, type Airspace, type Loads, type NavLog, type UnitPrefs, type WindForecast,
} from "@lim/core";
import { formatFuel, type FuelSheet } from "./fuel";
import type { RouteRecord } from "./routeEdit";

/**
 * Modèle du log de navigation (feuille de type « ACP » : REPORTS, Rm/Cm, D, Tsv/Tav, He, Hr, RNav / Info NAV / Com / Z, vents FL20/50/100,
 * carburant, aérodrome d'arrivée, performances du jour). Une seule source pour l'écran et pour le PDF : tout est déjà mis en texte.
 */

export interface LogPoint { readonly name: string; readonly freq: string; readonly alt: string }
export interface LogLeg {
  /** Clé de la Z min de la branche (voir `zminKey`). */
  readonly zKey: string;
  readonly rm: string; readonly cm: string; readonly d: string; readonly tsv: string; readonly tav: string; readonly he: string;
  /** Altitude du point d'arrivée de la branche, tendance (montée / palier / descente), distance depuis le départ (au début de la branche) et distance restante. */
  readonly z: string; readonly trend: "climb" | "level" | "descent" | null; readonly dsd: string; readonly dta: string;
}
export interface LogModel {
  readonly route: string;
  readonly aircraft: string;
  readonly vp: string; readonly vpUnit: string;
  readonly fb: string; readonly fbUnit: string;
  readonly conso: string; readonly consoUnit: string;
  readonly winds: { readonly fl20: string; readonly fl50: string; readonly fl100: string };
  readonly departure: string;
  readonly points: readonly LogPoint[];
  readonly legs: readonly LogLeg[];
  readonly totals: { readonly d: string; readonly dUnit: string; readonly tsv: string; readonly tav: string; readonly fuel: string };
}

/** Durée en minutes arrondies avec apostrophe (« 11' »), ou « 1h05 » à partir d'une heure. */
export function minutesText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "---";
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m}'` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/**
 * Facteur de base Fb = minutes par unité de distance affichée (60 / vitesse en unités de distance par heure) :
 * à 130 km/h, Fb = 0,46 min/km ; à 85 kt, Fb = 0,71 min/NM. Multiplié par une distance, il donne le temps de vol sans vent.
 */
export function baseFactor(tasMps: number, prefs: UnitPrefs): number | null {
  if (!(tasMps > 0)) return null;
  const perHour = Number(formatQuantity("distance", prefs, tasMps * 3600).replace(",", "."));
  return perHour > 0 ? 60 / perHour : null;
}

/** Fréquence à afficher pour un point : terrain voisin (moins de 2 km), sinon SIV / information de vol qui couvre le point. */
export function pointFrequency(
  pt: { position: { lat: number; lon: number }; altitude: number | null },
  airfields: readonly Airfield[],
  airspaces: readonly Airspace[],
): string {
  const near = nearestAirfields(pt.position as never, airfields, 1)[0];
  if (near && (near.distance as number) <= 2000) {
    const f = near.airfield.frequencies.find((x) => x.primary) ?? near.airfield.frequencies[0];
    if (f) return `${f.mhz} ${near.airfield.icao ?? ""}`.trim();
  }
  const here = airspacesAt(pt.position as never, pt.altitude === null ? null : (pt.altitude as never), airspaces);
  for (const h of here) {
    if (!/SIV|INFO/i.test(h.airspace.name)) continue;
    const f = h.airspace.frequencies.find((x) => x.primary) ?? h.airspace.frequencies[0];
    if (f) return `${f.mhz} ${h.airspace.name}`.trim();
  }
  return "";
}

const FT = 0.3048;
/** Vent prévu à un niveau (pieds AMSL) au point de départ, en « 270°/15 », ou « --- ». */
export function windAtLevel(f: WindForecast | null, feet: number, timeMs: number, prefs: UnitPrefs): string {
  if (!f) return "---";
  const w = windAt(f, (feet * FT) as never, timeMs);
  if (!w) return "---";
  return `${formatAngle(w.direction as number)}°/${formatQuantity("groundSpeed", prefs, w.speed as number)}`;
}

export interface LogModelInput {
  readonly prefs: UnitPrefs;
  readonly route: RouteRecord;
  readonly log: NavLog;
  readonly aircraftName: string;
  readonly tasMps: number;
  readonly fuelFlowLph: number | null;
  readonly airfields: readonly Airfield[];
  readonly airspaces: readonly Airspace[];
  /** Prévision de vent au point de départ (si elle a été chargée) et instant de décollage (ms). */
  readonly departureForecast: WindForecast | null;
  readonly nowMs: number;
}

export function buildLogModel(i: LogModelInput): LogModel {
  const { prefs, log, route } = i;
  const showTrue = prefs.track === "true";
  const dist = (m: number) => formatQuantity("distance", prefs, m);
  const alt = (m: number | null) => (m === null ? "" : formatQuantity("altitude", prefs, m));
  const fb = baseFactor(i.tasMps, prefs);
  const first = log.legs[0];
  const points: LogPoint[] = [];
  if (first) points.push({ name: first.from.name, freq: pointFrequency(first.from, i.airfields, i.airspaces), alt: alt(first.from.altitude as number | null) });
  for (const l of log.legs) points.push({ name: l.to.name, freq: pointFrequency(l.to, i.airfields, i.airspaces), alt: alt(l.to.altitude as number | null) });
  const t0 = route.departureMs ?? i.nowMs;
  return {
    route: route.name,
    aircraft: i.aircraftName,
    vp: formatQuantity("groundSpeed", prefs, i.tasMps), vpUnit: unitLabel("groundSpeed", prefs),
    fb: fb === null ? "---" : fb.toFixed(2), fbUnit: `min/${unitLabel("distance", prefs)}`,
    conso: i.fuelFlowLph === null ? "---" : formatQuantity("fuel", prefs, i.fuelFlowLph), consoUnit: `${unitLabel("fuel", prefs)}/h`,
    winds: {
      fl20: windAtLevel(i.departureForecast, 2000, t0, prefs),
      fl50: windAtLevel(i.departureForecast, 5000, t0, prefs),
      fl100: windAtLevel(i.departureForecast, 10000, t0, prefs),
    },
    departure: route.departureMs === null ? "" : hhmm(route.departureMs),
    points,
    legs: log.legs.map((l) => ({
      zKey: zminKey(l.from.id, l.to.id),
      rm: formatAngle((showTrue ? l.trueCourse : l.magneticCourse) as number),
      cm: formatAngle(l.trueHeading === null ? null : ((showTrue ? l.trueHeading : l.magneticHeading) as number)),
      d: dist(l.distance as number),
      tsv: minutesText(l.timeNoWind as number),
      tav: minutesText(l.timeWithWind as number | null),
      he: route.departureMs !== null && l.eta !== null ? hhmm(l.eta) : "",
      z: alt(l.to.altitude as number | null),
      trend: l.trend,
      dsd: dist((l.distanceFromStart as number) - (l.distance as number)),
      dta: dist(l.distanceRemaining as number),
    })),
    totals: {
      d: dist(log.totals.distance as number), dUnit: unitLabel("distance", prefs),
      tsv: minutesText(log.totals.timeNoWind as number), tav: minutesText(log.totals.timeWithWind as number | null),
      fuel: i.fuelFlowLph === null ? "" : formatQuantity("fuel", prefs, log.totals.fuel as number),
    },
  };
}

/** Champs de saisie libre de la feuille, gardés par route (clé de stockage). */
export const logFormKey = (routeId: string) => `lim.logForm.${routeId}`;
export const loadLogForm = (routeId: string): Record<string, string> => {
  try {
    const o = JSON.parse(localStorage.getItem(logFormKey(routeId)) ?? "{}") as unknown;
    return o && typeof o === "object" ? (o as Record<string, string>) : {};
  } catch { return {}; }
};
export const saveLogForm = (routeId: string, form: Record<string, string>) => {
  try { localStorage.setItem(logFormKey(routeId), JSON.stringify(form)); } catch { /* stockage bloqué */ }
};
/** Vp modifié sur le log (unité d'affichage), par route. */
export const vpKey = (routeId: string) => `lim.logVp.${routeId}`;

const nearAirfield = (pos: { lat: number; lon: number }, airfields: readonly Airfield[]): Airfield | null => {
  const n = nearestAirfields(pos as never, airfields, 1)[0];
  return n && (n.distance as number) <= 2000 ? n.airfield : null;
};
const longestRunway = (a: Airfield | null): string => {
  const len = Math.max(0, ...(a?.runways ?? []).map((r) => r.lengthM ?? 0));
  return len > 0 ? `~${Math.round(len)} m` : "";
};

export interface AutoFieldsInput {
  readonly prefs: UnitPrefs;
  readonly route: RouteRecord;
  readonly log: NavLog;
  /** Fiche carburant unique (`fuel.ts`) : le log n'en recalcule rien. */
  readonly fuel: FuelSheet | null;
  readonly airfields: readonly Airfield[];
}

/**
 * Valeurs préremplies de la feuille (carburant, aérodrome d'arrivée, perfo du jour), toutes tirées des données de l'app :
 * fiche carburant, terrains (pistes, fréquences, altitude) et log. L'utilisateur peut corriger tout sauf le carburant (partagé avec les autres écrans).
 * TODA / LDA : la base de données ne donne que la longueur de piste, d'où le « ~ » (distances déclarées à vérifier).
 */
export function buildAutoFields(i: AutoFieldsInput): Record<string, string> {
  const out: Record<string, string> = {};
  const { prefs, log, route } = i;
  if (i.fuel) {
    const fv = formatFuel(i.fuel, prefs);
    if (i.fuel.onboard > 0) {
      out["fStart"] = fv.onboard;
      out["fAuto"] = fv.enduranceTotal;
      if (i.fuel.arrival !== null) out["fStop"] = fv.arrival;
    } else if (i.fuel.required !== null) {
      out["fStart"] = `mini ${fv.required}`;
    }
  }
  const dep = log.legs[0]?.from;
  const arr = log.legs[log.legs.length - 1]?.to;
  const depAd = dep ? nearAirfield(dep.position, i.airfields) : null;
  const arrAd = arr ? nearAirfield(arr.position, i.airfields) : null;
  if (arrAd) {
    const lines: string[] = [];
    const elev = arrAd.elevation === null ? null : `${formatQuantity("altitude", prefs, arrAd.elevation as number)} ${unitLabel("altitude", prefs)}`;
    lines.push([arrAd.icao, elev ? `alt. ${elev}` : ""].filter(Boolean).join(" - "));
    if (arrAd.runways.length > 0) lines.push(`Pistes : ${arrAd.runways.map((r) => `${r.designator}${r.lengthM ? ` ${Math.round(r.lengthM)} m` : ""}${r.paved === true ? " dur" : r.paved === false ? " non revetu" : ""}`).join(" / ")}`);
    if (arrAd.frequencies.length > 0) lines.push(`VHF : ${arrAd.frequencies.slice(0, 4).map((f) => `${f.mhz}${f.name ? ` (${f.name})` : ""}`).join(", ")}`);
    out["arrival"] = lines.filter(Boolean).join("\n");
  }
  if (route.departureMs !== null) {
    out["deco"] = hhmm(route.departureMs);
    const tav = log.totals.timeWithWind as number | null;
    if (tav !== null) out["att"] = hhmm(route.departureMs + tav * 1000);
  }
  if (dep) out["dep"] = depAd?.icao ?? dep.name;
  if (arr) out["arr"] = arrAd?.icao ?? arr.name;
  const t1 = longestRunway(depAd), t2 = longestRunway(arrAd);
  if (t1) { out["toda1"] = t1; out["lda1"] = t1; }
  if (t2) { out["toda2"] = t2; out["lda2"] = t2; }
  return out;
}


/** Écart Hr − He en minutes (« 15:12 » − « 15:10 » = 2), ramené à ±12 h ; null si l'une des heures n'est pas lisible. */
export function hrDeviation(he: string, hr: string): number | null {
  const parse = (v: string) => {
    const m = /^\s*(\d{1,2})\s*[:h.]?\s*(\d{2})\s*$/.exec(v);
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    return h < 24 && mi < 60 ? h * 60 + mi : null;
  };
  const a = parse(he), b = parse(hr);
  if (a === null || b === null) return null;
  let d = b - a;
  if (d > 720) d -= 1440;
  if (d < -720) d += 1440;
  return d;
}

export interface ArrivalSheet {
  readonly icao: string;
  readonly name: string;
  /** Altitude du terrain, déjà mise en texte (« 1030 ft »), ou "". */
  readonly elevation: string;
  readonly frequencies: readonly { readonly mhz: string; readonly name: string }[];
  readonly runways: readonly { readonly designator: string; readonly length: string; readonly surface: "paved" | "unpaved" | "unknown" }[];
}

/** Fiche structurée du terrain d'arrivée (mêmes données que le texte préinscrit du log) ; null si aucun terrain à moins de 2 km. */
export function arrivalSheet(i: Pick<AutoFieldsInput, "prefs" | "log" | "airfields">): ArrivalSheet | null {
  const arr = i.log.legs[i.log.legs.length - 1]?.to;
  const ad = arr ? nearAirfield(arr.position, i.airfields) : null;
  if (!ad) return null;
  return {
    icao: ad.icao ?? ad.name,
    name: ad.name,
    elevation: ad.elevation === null ? "" : `${formatQuantity("altitude", i.prefs, ad.elevation as number)} ${unitLabel("altitude", i.prefs)}`,
    frequencies: ad.frequencies.slice(0, 4).map((f) => ({ mhz: String(f.mhz), name: f.name ?? "" })),
    runways: ad.runways.map((r) => ({ designator: r.designator, length: r.lengthM ? `${Math.round(r.lengthM)} m` : "", surface: r.paved === true ? "paved" : r.paved === false ? "unpaved" : "unknown" })),
  };
}

/** Marge au-dessus de Z min en dessous de laquelle la branche passe en orange (pieds). JUGÉ, validé sur maquette. */
export const Z_MARGIN_FT = 300;

/**
 * Z min d'une branche, dans la feuille de la route : rangée par les identifiants de ses deux points, pas par son numéro. Elle suit donc la branche
 * quand on ajoute, retire ou réordonne des points, et reste valable dans les deux sens (route inversée).
 */
export const zminKey = (a: string, b: string): string => `zm:${[a, b].sort().join("|")}`;
/** Texte saisi gardé avec l'unité d'affichage du moment (« ft:2400 ») ; vide = pas de Z min. */
export const encodeZmin = (text: string, unit: string): string => (text.trim() === "" ? "" : `${unit}:${text}`);
/** Texte à afficher dans l'unité actuelle : tel que saisi si elle n'a pas changé, sinon converti et arrondi au-dessus (jamais une mini plus basse). */
export function decodeZmin(stored: string | undefined, unit: string): string {
  const m = /^(ft|m):([\s\S]*)$/.exec(stored ?? "");
  if (!m) return "";
  const [, from = "", text = ""] = m;
  if (from === unit) return text;
  const v = parseZmin(text, from);
  return v === null || Number.isNaN(v) ? text : String(Math.ceil((from === "ft" ? v * FT : v / FT) - 1e-6));
}

/** Passe les anciennes Z min rangées par numéro de branche (« z0 », « z1 »…) à la clé par points ; `null` = rien à changer. */
export function migrateZmin(form: Record<string, string>, pointIds: readonly string[], unit: string): Record<string, string> | null {
  const old = Object.keys(form).filter((k) => /^z\d+$/.test(k));
  if (old.length === 0) return null;
  const out = { ...form };
  for (const k of old) {
    const i = Number(k.slice(1));
    const a = pointIds[i], b = pointIds[i + 1];
    if (a !== undefined && b !== undefined && out[zminKey(a, b)] === undefined) {
      const v = encodeZmin(form[k] ?? "", unit);
      if (v !== "") out[zminKey(a, b)] = v;
    }
    delete out[k];
  }
  return out;
}

/** Branches sans Z min alors que la route en a déjà reçu une (point ajouté ou retiré) : à ressaisir. La descente finale n'en demande pas. */
export function missingZmin(legs: readonly Pick<LogLeg, "zKey" | "trend">[], form: Record<string, string>): number[] {
  if (!Object.entries(form).some(([k, v]) => k.startsWith("zm:") && v !== "")) return [];
  return legs.flatMap((l, i) => (form[l.zKey] || (i === legs.length - 1 && l.trend === "descent") ? [] : [i]));
}

/**
 * Altitude saisie à la main, rendue dans l'unité `unit` : « 2400 », « 2 400 ft », « 2,400 » ; une unité écrite l'emporte sur l'unité d'affichage.
 * null si vide, NaN si illisible (un niveau de vol n'est pas une altitude).
 */
export function parseZmin(text: string, unit: string): number | null {
  const t = text.replace(/\s/g, "").toLowerCase();
  const own = /(ft|m)$/.exec(t)?.[1];
  const s = own ? t.slice(0, -own.length) : t;
  if (s === "") return own ? NaN : null;
  const v = /^\d{1,2}[.,]\d{3}$/.test(s) ? Number(s.replace(/[.,]/, "")) : /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(",", ".")) : NaN;
  return !own || own === unit ? v : own === "m" ? v / FT : v * FT;
}

export interface ZCheck { readonly level: "bad" | "near" | "unreadable"; /** Altitude prévue − Z min (unité d'affichage) ; 0 si illisible. */ readonly diff: number }

/**
 * Altitude prévue de la branche comparée à la Z min saisie, dans l'unité d'affichage ; null = rien à signaler (ou rien de saisi).
 * La descente finale vers le terrain d'arrivée passe forcément sous la Z min de la branche : elle n'est pas signalée.
 */
export function checkZmin(leg: Pick<LogLeg, "z" | "trend">, zmin: string, isLast: boolean, unit: string): ZCheck | null {
  const min = parseZmin(zmin, unit);
  if (min === null) return null;
  if (Number.isNaN(min)) return { level: "unreadable", diff: 0 };
  const z = parseZmin(leg.z, unit);
  if (z === null || Number.isNaN(z) || (isLast && leg.trend === "descent")) return null;
  const diff = Math.round(z - min);
  if (diff < 0) return { level: "bad", diff };
  return diff < (unit === "m" ? Z_MARGIN_FT * FT : Z_MARGIN_FT) ? { level: "near", diff } : null;
}
