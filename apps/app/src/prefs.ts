import { DEFAULT_ALTITUDE_SETTINGS, DEFAULT_UNIT_PREFS, parseStoredAltitude, parseUnitPrefs, type AltitudeSettings, type StoredAltitude, type UnitPrefs } from "@lim/core";

const KEY = "lim.unitPrefs.v1";

/** Lit les unités choisies. Stockage absent ou corrompu → défauts (l'app marche sans). */
export function loadUnitPrefs(): UnitPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseUnitPrefs(JSON.parse(raw)) : { ...DEFAULT_UNIT_PREFS };
  } catch {
    return { ...DEFAULT_UNIT_PREFS };
  }
}

export type GpsAltitudeRef = "msl" | "ellipsoid";
const ALT_KEY = "lim.gpsAltitudeRef.v1";

/** Référence de l'altitude renvoyée par le GPS de l'appareil (varie selon le modèle ; réglable). Défaut : niveau de la mer. */
export function loadGpsAltitudeRef(): GpsAltitudeRef {
  try {
    return localStorage.getItem(ALT_KEY) === "ellipsoid" ? "ellipsoid" : "msl";
  } catch {
    return "msl";
  }
}

export function saveGpsAltitudeRef(v: GpsAltitudeRef): void {
  try {
    localStorage.setItem(ALT_KEY, v);
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

export function saveUnitPrefs(prefs: UnitPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* navigation privée ou stockage bloqué : le choix vaut pour la session seulement */
  }
}

const ALTITUDE_KEY = "lim.altitude.v1";

export interface AltitudeMemory extends StoredAltitude {
  /** Instants auxquels le QNH et le calage ont été réglés (pour les faire expirer). */
  readonly qnhSetAtMs: number;
  readonly offsetSetAtMs: number;
}

/** Relit mode, QNH et calage. Un QNH ou un calage de plus de 6 h est abandonné (voir core/altitude.ts). */
export function loadAltitude(nowMs: number): AltitudeMemory {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(ALTITUDE_KEY) ?? "null");
    const parsed = parseStoredAltitude(raw, nowMs);
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    return {
      ...parsed,
      qnhSetAtMs: typeof o["qnhSetAtMs"] === "number" ? o["qnhSetAtMs"] : nowMs,
      offsetSetAtMs: typeof o["offsetSetAtMs"] === "number" ? o["offsetSetAtMs"] : nowMs,
    };
  } catch {
    return { settings: DEFAULT_ALTITUDE_SETTINGS, qnhExpired: false, qnhSetAtMs: nowMs, offsetSetAtMs: nowMs };
  }
}

export function saveAltitude(s: AltitudeSettings, qnhSetAtMs: number, offsetSetAtMs: number): void {
  try {
    localStorage.setItem(
      ALTITUDE_KEY,
      JSON.stringify({ mode: s.mode, source: s.source, qnhHpa: s.qnh / 100, qnhSetAtMs, offsetM: s.offset, offsetSetAtMs }),
    );
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

const FIGURES_KEY = "lim.figuresColor.v1";

/** Chiffres de vol en couleur (défaut) ou tout en noir. */
export function loadFiguresColor(): boolean {
  try {
    return localStorage.getItem(FIGURES_KEY) !== "mono";
  } catch {
    return true;
  }
}

export function saveFiguresColor(color: boolean): void {
  try {
    localStorage.setItem(FIGURES_KEY, color ? "color" : "mono");
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

const THEME_KEY = "lim.theme.v1";

/** Mode jour (défaut) ou nuit, gardé sur cet appareil. Jamais activé de lui-même : seul le pilote choisit. */
export function loadTheme(): "day" | "night" {
  try {
    return localStorage.getItem(THEME_KEY) === "night" ? "night" : "day";
  } catch {
    return "day";
  }
}

export function saveTheme(theme: "day" | "night"): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

const PERF_KEY = "lim.perf.v1";

/** Performances de croisière saisies par l'utilisateur. Aucune valeur par défaut : ce sont des données d'avion, pas des constantes. */
export interface StoredPerf {
  /** Vitesse propre, m/s. */
  readonly tasMps: number | null;
  /** Consommation, litres par heure. */
  readonly fuelFlowLph: number | null;
}

export function loadPerf(): StoredPerf {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PERF_KEY) ?? "null");
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const pos = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
    return { tasMps: pos(o["tasMps"]), fuelFlowLph: pos(o["fuelFlowLph"]) };
  } catch {
    return { tasMps: null, fuelFlowLph: null };
  }
}

export function savePerf(p: StoredPerf): void {
  try {
    localStorage.setItem(PERF_KEY, JSON.stringify(p));
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

const GROUPS_KEY = "lim.airspaceGroups.v1";
const ALL_GROUPS = ["controlled", "restricted", "radio", "activity", "glider", "other"];

/** Groupes d'espaces affichés (défaut : tout sauf « autres » : FIR, SIV, parcs…). */
export function loadVisibleGroups(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "null");
    if (Array.isArray(raw)) return raw.filter((g): g is string => typeof g === "string" && ALL_GROUPS.includes(g));
  } catch {
    /* repli sur le défaut */
  }
  return ["controlled", "restricted", "radio", "activity", "glider"];
}

export function saveVisibleGroups(groups: readonly string[]): void {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}

const FLIGHT_PROFILE_KEY = "lim.flightProfile.v1";

/** Profil des espaces en vol : activé, fenêtre devant l'avion (0 à 2 = petite, moyenne, grande) et affichage des espaces hors limites verticales. */
export interface FlightProfilePrefs { readonly on: boolean; readonly windowIdx: 0 | 1 | 2; readonly showOutside: boolean }
export const DEFAULT_FLIGHT_PROFILE: FlightProfilePrefs = { on: false, windowIdx: 1, showOutside: false };

export function parseFlightProfile(raw: unknown): FlightProfilePrefs {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const w = o["windowIdx"];
  return {
    on: o["on"] === true,
    windowIdx: w === 0 || w === 1 || w === 2 ? w : DEFAULT_FLIGHT_PROFILE.windowIdx,
    showOutside: o["showOutside"] === true,
  };
}
export function loadFlightProfile(): FlightProfilePrefs {
  try { return parseFlightProfile(JSON.parse(localStorage.getItem(FLIGHT_PROFILE_KEY) ?? "null")); } catch { return DEFAULT_FLIGHT_PROFILE; }
}
export function saveFlightProfile(v: FlightProfilePrefs): void {
  try { localStorage.setItem(FLIGHT_PROFILE_KEY, JSON.stringify(v)); } catch { /* stockage bloqué : valable pour la session */ }
}

const BAR_SET_KEY = "lim.barSet.v1";

/** Jeu de chiffres affiché sur la carte, gardé sur cet appareil. */
export function loadBarSet(): 0 | 1 {
  try {
    return localStorage.getItem(BAR_SET_KEY) === "1" ? 1 : 0;
  } catch {
    return 0;
  }
}

export function saveBarSet(v: 0 | 1): void {
  try {
    localStorage.setItem(BAR_SET_KEY, String(v));
  } catch {
    /* stockage bloqué : valable pour la session */
  }
}
