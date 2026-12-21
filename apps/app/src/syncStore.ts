import { DATA_CHANGED_EVENT, dataEventsQuiet, setDataEventsQuiet, tx } from "./db";
import { emptyDoc, PREF_KEYS, SYNC_FORMAT, SYNC_STORES, type LocalChanges, type PrefKey, type SettingKey, type StampedValue, type SyncDoc, type SyncRecord, type SyncStore } from "./syncCore";

/**
 * Lecture et écriture des données locales pour la synchronisation. Les clés propres à la synchronisation (suppressions, dates de réglages, jeton)
 * n'ont PAS le préfixe « lim. » : elles ne partent jamais dans une sauvegarde exportée.
 */
type JsonKey = Exclude<SettingKey, PrefKey>;
const JSON_KEYS = ["loads", "plan"] as const satisfies readonly JsonKey[];
const SETTING_STORAGE: Record<JsonKey, string> = { loads: "lim.aircraft.loads.v1", plan: "lim.fuelplan.v1" };
const PREF_STORAGE: Record<PrefKey, string> = {
  units: "lim.unitPrefs.v1", theme: "lim.theme.v1", figures: "lim.figuresColor.v1", barSet: "lim.barSet.v1", mapLight: "lim.mapLight.v1", baseMap: "lim.basemap.v1",
  airspaces: "lim.airspaceGroups.v1", flightProfile: "lim.flightProfile.v1", perf: "lim.perf.v1", cruiseAlt: "lim.cruiseAltM", aircraftSort: "lim.aircraftSort",
};
const PREFS_KEY = "syncMeta.prefs";
const MAX_PREF = 10_000;
const TOMB_KEY = "syncMeta.tombstones";
const stampKey = (k: SettingKey) => `syncMeta.stamp.${k}`;

export { DATA_CHANGED_EVENT };
const notifyDataChanged = (): void => {
  if (!dataEventsQuiet() && typeof window !== "undefined") window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
};

const readObj = (key: string): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  } catch { return {}; }
};

/** Mémorise qu'un enregistrement vient d'être supprimé (sinon un autre appareil le ferait revenir). */
export function recordTombstone(store: SyncStore, id: string, now = Date.now()): void {
  if (dataEventsQuiet()) return;
  try {
    const all = readObj(TOMB_KEY) as Partial<Record<SyncStore, Record<string, number>>>;
    all[store] = { ...(all[store] ?? {}), [id]: now };
    localStorage.setItem(TOMB_KEY, JSON.stringify(all));
  } catch { /* stockage bloqué */ }
}

/** Mémorise la date de dernière modification locale d'un réglage synchronisé. */
export function markSettingChanged(key: SettingKey, now = Date.now()): void {
  if (dataEventsQuiet()) return;
  try { localStorage.setItem(stampKey(key), String(now)); } catch { /* stockage bloqué */ }
  notifyDataChanged();
}

type SeenPrefs = Partial<Record<PrefKey, { readonly ts: number; readonly raw: string | null }>>;
const readSeen = (): SeenPrefs => readObj(PREFS_KEY) as SeenPrefs;

/**
 * Compare les réglages d'affichage à leur dernier état connu et date ceux qui ont changé (chaque écran les enregistre lui-même, sans date).
 * La première fois, ils reçoivent la date la plus ancienne : un appareil qui rejoint un compte prend les réglages du compte. Rend vrai si un réglage a changé.
 */
export function observePrefs(now = Date.now()): boolean {
  const seen = readSeen(), next: SeenPrefs = { ...seen };
  let changed = false, dirty = false;
  for (const k of PREF_KEYS) {
    let raw: string | null;
    try { raw = localStorage.getItem(PREF_STORAGE[k]); } catch { return false; }
    const s = seen[k];
    if (s && s.raw === raw) continue;
    next[k] = { ts: s ? now : 1, raw };
    dirty = true;
    if (s) changed = true;
  }
  if (dirty) try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* stockage bloqué */ }
  return changed;
}

/** Avant de rejoindre un AUTRE compte : ses réglages doivent l'emporter ; si `erase`, routes, avions et saisies de l'appareil sont d'abord retirés. */
export async function prepareForOtherAccount(erase: boolean): Promise<void> {
  setDataEventsQuiet(true);
  try {
    if (erase) {
      for (const s of SYNC_STORES) await tx(s, "readwrite", (st) => st.clear());
      for (const k of JSON_KEYS) localStorage.removeItem(SETTING_STORAGE[k]);
    }
    for (const k of JSON_KEYS) localStorage.removeItem(stampKey(k));
    localStorage.removeItem(PREFS_KEY);
    localStorage.removeItem(TOMB_KEY);
  } finally { setDataEventsQuiet(false); }
}
export const hasLocalData = async (): Promise<boolean> => (await Promise.all(SYNC_STORES.map((s) => tx(s, "readonly", (st) => st.count())))).some((n) => n > 0);

const readStore = (s: SyncStore) => tx(s, "readonly", (st) => st.getAll() as IDBRequest<SyncRecord[]>);

/** Document décrivant l'état de cet appareil. */
export async function readLocalDoc(now = Date.now()): Promise<SyncDoc> {
  const tomb = readObj(TOMB_KEY) as Partial<Record<SyncStore, Record<string, number>>>;
  const settings: Partial<Record<SettingKey, StampedValue>> = {};
  observePrefs(now);
  const seen = readSeen();
  for (const k of PREF_KEYS) { const s = seen[k]; if (s && s.raw !== null) settings[k] = { ts: s.ts, value: s.raw }; }
  for (const k of JSON_KEYS) {
    const raw = localStorage.getItem(SETTING_STORAGE[k]);
    if (raw === null) continue;
    try {
      const ts = Number(localStorage.getItem(stampKey(k)));
      settings[k] = { ts: Number.isFinite(ts) && ts > 0 ? ts : 1, value: JSON.parse(raw) };
    } catch { /* réglage illisible : ignoré */ }
  }
  return {
    ...emptyDoc(now), format: SYNC_FORMAT,
    routes: await readStore("routes"), aircraft: await readStore("aircraft"),
    tombstones: { routes: tomb.routes ?? {}, aircraft: tomb.aircraft ?? {} },
    settings,
  };
}

/** Applique sur l'appareil les changements issus de la fusion (enregistrements complets pris dans `merged`). */
export async function applyLocalChanges(changes: LocalChanges, merged: SyncDoc): Promise<void> {
  setDataEventsQuiet(true);
  try {
    for (const s of SYNC_STORES) {
      // relu juste avant d'écrire : une retouche faite ici pendant l'échange réseau est plus récente et doit rester
      const current = new Map((await readStore(s)).map((r) => [r.id, r.updatedAt]));
      for (const rec of changes.put[s]) if ((current.get(rec.id) ?? -1) < rec.updatedAt) await tx(s, "readwrite", (st) => st.put(rec));
      for (const id of changes.remove[s]) if ((current.get(id) ?? Infinity) <= (merged.tombstones[s][id] ?? -1)) await tx(s, "readwrite", (st) => st.delete(id));
    }
    observePrefs(); // un réglage changé ici pendant l'échange est daté de maintenant et reste
    const seen = { ...readSeen() };
    for (const k of PREF_KEYS) {
      const v = changes.settings[k];
      if (!v || typeof v.value !== "string" || v.value.length > MAX_PREF || (seen[k]?.ts ?? 0) > v.ts) continue;
      localStorage.setItem(PREF_STORAGE[k], v.value);
      seen[k] = { ts: v.ts, raw: v.value };
    }
    localStorage.setItem(PREFS_KEY, JSON.stringify(seen));
    for (const k of JSON_KEYS) {
      const v = changes.settings[k];
      if (!v || Number(localStorage.getItem(stampKey(k)) ?? 0) > v.ts) continue;
      localStorage.setItem(SETTING_STORAGE[k], JSON.stringify(v.value));
      localStorage.setItem(stampKey(k), String(v.ts));
    }
    // suppressions connues : réunion de celles de l'appareil (dont une toute récente) et du document fusionné
    const mine = readObj(TOMB_KEY) as Partial<Record<SyncStore, Record<string, number>>>;
    localStorage.setItem(TOMB_KEY, JSON.stringify({ routes: { ...merged.tombstones.routes, ...mine.routes }, aircraft: { ...merged.tombstones.aircraft, ...mine.aircraft } }));
  } finally {
    setDataEventsQuiet(false);
  }
}
