import { DATA_CHANGED_EVENT, dataEventsQuiet, setDataEventsQuiet, tx } from "./db";
import { emptyDoc, SETTING_KEYS, SYNC_FORMAT, SYNC_STORES, type LocalChanges, type SettingKey, type StampedValue, type SyncDoc, type SyncRecord, type SyncStore } from "./syncCore";

/**
 * Lecture et écriture des données locales pour la synchronisation. Les clés propres à la synchronisation (suppressions, dates de réglages, jeton)
 * n'ont PAS le préfixe « lim. » : elles ne partent jamais dans une sauvegarde exportée.
 */
const SETTING_STORAGE: Record<SettingKey, string> = { loads: "lim.aircraft.loads.v1", plan: "lim.fuelplan.v1" };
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

const readStore = (s: SyncStore) => tx(s, "readonly", (st) => st.getAll() as IDBRequest<SyncRecord[]>);

/** Document décrivant l'état de cet appareil. */
export async function readLocalDoc(now = Date.now()): Promise<SyncDoc> {
  const tomb = readObj(TOMB_KEY) as Partial<Record<SyncStore, Record<string, number>>>;
  const settings: Partial<Record<SettingKey, StampedValue>> = {};
  for (const k of SETTING_KEYS) {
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
    for (const k of SETTING_KEYS) {
      const v = changes.settings[k];
      if (!v || Number(localStorage.getItem(stampKey(k)) ?? 0) >= v.ts) continue;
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
