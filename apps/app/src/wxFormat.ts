/** Textes lisibles pour la météo : fonctions pures (testées). Toutes les valeurs absentes donnent « — », jamais un zéro inventé. */
import { formatQuantity, unitLabel, type CloudLayer, type Conditions, type UnitPrefs } from "@lim/core";

const DASH = "—";
const pad3 = (n: number) => String(n).padStart(3, "0");

/** « 240° 12 kt G22 », « VRB 3 kt », « calme ». */
export function windText(c: Pick<Conditions, "windDirection" | "windSpeed" | "windGust">, prefs: UnitPrefs): string {
  if (c.windSpeed === null) return DASH;
  const unit = unitLabel("groundSpeed", prefs);
  const speed = formatQuantity("groundSpeed", prefs, c.windSpeed);
  if (c.windSpeed === 0) return "calme";
  const dir = c.windDirection === "VRB" ? "VRB" : c.windDirection === null ? DASH : `${pad3(Math.round(c.windDirection) % 360 || 360)}°`;
  const gust = c.windGust !== null ? ` G${formatQuantity("groundSpeed", prefs, c.windGust)}` : "";
  return `${dir} ${speed}${gust} ${unit}`;
}

/** Visibilité : « ≥ 10 km », « 5.0 km », « 800 m ». « ou plus » est une valeur plancher. */
export function visibilityText(v: Conditions["visibility"]): string {
  if (v === null) return DASH;
  if (v.orMore) return v.meters >= 9600 ? "≥ 10 km" : `≥ ${(v.meters / 1000).toFixed(1)} km`;
  if (v.meters >= 5000) return `${(v.meters / 1000).toFixed(1)} km`;
  return `${Math.round(v.meters / 100) * 100} m`;
}

/** « FEW 1600 ft · BKN 2700 ft » (hauteurs au-dessus du sol, arrondies à 100 ft). */
export function cloudsText(layers: readonly CloudLayer[]): string {
  if (layers.length === 0) return "aucun nuage significatif";
  return layers.map((l) => (l.base === null ? l.cover : `${l.cover} ${Math.round(l.base / 0.3048 / 100) * 100} ft`)).join(" · ");
}

export function ceilingText(c: Conditions): string {
  return c.ceiling === null ? "pas de plafond" : `${Math.round(c.ceiling / 0.3048 / 100) * 100} ft`;
}

export function temperatureText(t: number | null, d: number | null): string {
  if (t === null) return DASH;
  return d === null ? `${t}°C` : `${t}° / ${d}°C`;
}

/** Âge lisible : « 12 min », « 2 h 05 ». */
export function ageText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

/** Heure UTC « 14:30Z » et date-heure « 10/11 14:30Z ». */
export function utcTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}Z`;
}
export function utcDateTime(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${utcTime(ms)}`;
}

const HAZARDS: Record<string, string> = {
  TS: "Orages", TURB: "Turbulence", ICE: "Givrage", MTW: "Ondes de montagne", TC: "Cyclone tropical", VA: "Cendres volcaniques",
};
export const hazardLabel = (h: string): string => HAZARDS[h] ?? h;

/** Niveaux d'un SIGMET : « SOL → FL300 », « FL100 → FL250 ». Pieds arrondis aux 100 pieds. */
export function levelsText(base: number | null, top: number | null): string {
  const ft = (m: number) => `FL${String(Math.round(m / 0.3048 / 100)).padStart(3, "0")}`;
  return `${base === null ? "SOL" : ft(base)} → ${top === null ? "?" : ft(top)}`;
}

/** Plage horaire UTC « 06:00Z–04:00Z+1 » : « +1 » = jour suivant (une période de TAF dépasse souvent minuit). */
export function utcRange(fromMs: number, toMs: number): string {
  const day = (ms: number) => Math.floor(ms / 86_400_000);
  const diff = day(toMs) - day(fromMs);
  return `${utcTime(fromMs)}–${utcTime(toMs)}${diff > 0 ? `+${diff}` : ""}`;
}

/** Nom de station lisible : « Aurillac Arpt, AR, FR » → « Aurillac ». */
export function stationName(name: string): string {
  const short = name.replace(/(,\s*[A-Z0-9]{2})+$/, "").replace(/\s+(Arpt|Airport|Airfield|Afld)\.?$/i, "").trim();
  return short === "" ? name : short;
}

export interface CategoryEntry { readonly station: string; readonly category: "VFR" | "MVFR" | "IFR" | "LIFR" | null; readonly stale: boolean }
const RANK = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3 } as const;

/**
 * Pire condition d'une liste de messages. `ok` n'est vrai que si tout est VFR, récent et lisible :
 * un message périmé ou sans catégorie ne permet jamais d'afficher du vert.
 */
export function worstCategory(entries: readonly CategoryEntry[]): { station: string; category: keyof typeof RANK; stale: number; unknown: number; ok: boolean } | null {
  let best: { station: string; category: keyof typeof RANK } | null = null;
  for (const e of entries) if (e.category !== null && (best === null || RANK[e.category] > RANK[best.category])) best = { station: e.station, category: e.category };
  if (best === null) return null;
  const stale = entries.filter((e) => e.stale).length;
  const unknown = entries.filter((e) => e.category === null).length;
  return { ...best, stale, unknown, ok: best.category === "VFR" && stale === 0 && unknown === 0 };
}

type L = "fr" | "en";
const PHENOMENA: Record<string, readonly [string, string]> = {
  RA: ["pluie", "rain"], DZ: ["bruine", "drizzle"], SN: ["neige", "snow"], BR: ["brume", "mist"], FG: ["brouillard", "fog"], HZ: ["brume sèche", "haze"],
  SHRA: ["averses de pluie", "rain showers"], SHSN: ["averses de neige", "snow showers"], SHGR: ["averses de grêle", "hail showers"], VCSH: ["averses à proximité", "showers nearby"],
  TS: ["orage", "thunderstorm"], TSRA: ["orage avec pluie", "thunderstorm with rain"], TSGR: ["orage avec grêle", "thunderstorm with hail"], TSGS: ["orage avec grésil", "thunderstorm with small hail"], TSRAGS: ["orage, pluie et grésil", "thunderstorm, rain and small hail"], TSRAGR: ["orage, pluie et grêle", "thunderstorm, rain and hail"], VCTS: ["orage à proximité", "thunderstorm nearby"],
  FZRA: ["pluie verglaçante", "freezing rain"], FZDZ: ["bruine verglaçante", "freezing drizzle"], FZFG: ["brouillard givrant", "freezing fog"],
  BCFG: ["bancs de brouillard", "fog patches"], MIFG: ["brouillard mince", "shallow fog"], PRFG: ["brouillard partiel", "partial fog"], VCFG: ["brouillard à proximité", "fog nearby"], GR: ["grêle", "hail"],
};
/** « -RA BR » → « pluie faible, brume ». Un code inconnu reste tel quel : on ne devine pas. « NSW » (fin des phénomènes) ne dit rien. */
export function phenomenaText(weather: string | null, lang: L): string {
  return (weather ?? "").split(/\s+/).filter((w) => w !== "" && w !== "NSW").map((w) => {
    const sign = /^[+-]/.test(w) ? w[0] : "";
    const known = PHENOMENA[sign ? w.slice(1) : w];
    if (!known) return w;
    const text = known[lang === "fr" ? 0 : 1];
    if (!sign) return text;
    return lang === "fr" ? `${text} (${sign === "+" ? "fort" : "faible"})` : `${sign === "+" ? "heavy" : "light"} ${text}`;
  }).join(", ");
}

/** Plafond seul : « 4500 ft », « aucun » ; inconnu si le message ne donne ni visibilité ni nuages. */
export function ceilingShort(c: Conditions, lang: L): string {
  if (c.ceiling !== null) return `${Math.round(c.ceiling / 0.3048 / 100) * 100} ft`;
  return c.category === null && c.clouds.length === 0 ? DASH : lang === "fr" ? "aucun" : "none";
}

/** Une période en une phrase, avec seulement ce qui est donné : « plafond 400 ft, 1500 m, brouillard ». `wind` ajoute le vent. */
export function conditionsText(c: Conditions, prefs: UnitPrefs, lang: L, wind: boolean): string {
  const ph = phenomenaText(c.weather, lang);
  const cb = c.clouds.some((l) => l.type === "CB") ? (lang === "fr" ? "cumulonimbus" : "cumulonimbus") : "";
  return [
    c.ceiling !== null ? `${lang === "fr" ? "plafond" : "ceiling"} ${ceilingShort(c, lang)}` : "",
    c.visibility !== null ? visibilityText(c.visibility) : "",
    ph, cb,
    wind && c.windSpeed !== null ? windText(c, prefs) : "",
  ].filter(Boolean).join(", ");
}

/** Heure locale « 14:05 », précédée du jour si ce n'est pas aujourd'hui : « lun. 08:00 ». */
export function localTime(ms: number, nowMs: number, lang: L): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === new Date(nowMs).toDateString() ? hm : `${d.toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { weekday: "short" })} ${hm}`;
}
