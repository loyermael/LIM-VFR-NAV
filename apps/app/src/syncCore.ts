/**
 * Synchronisation entre appareils : un document JSON unique (routes, avions, suppressions, quelques réglages) fusionné enregistrement par enregistrement.
 * Fonctions pures (testées). Règle : pour un même identifiant, la version la plus récente (`updatedAt`) gagne ; une suppression gagne sur une version
 * plus ancienne qu'elle, une modification postérieure à la suppression redonne vie à l'enregistrement.
 * À dates égales, un réglage du service distant (`b`) l'emporte : un appareil neuf prend les réglages du compte.
 * Hors périmètre : traces GPS et documents (volumineux), clés d'accès (NOTAM…), QNH, calage et source d'altitude (propres à chaque appareil).
 */
export const SYNC_FORMAT = "lim-vfr-nav-sync";
export const TOMBSTONE_TTL_MS = 90 * 86_400_000;

export interface SyncRecord { readonly id: string; readonly updatedAt: number }
export type SyncStore = "routes" | "aircraft";
export const SYNC_STORES = ["routes", "aircraft"] as const satisfies readonly SyncStore[];
export type Tombstones = Readonly<Record<SyncStore, Readonly<Record<string, number>>>>;
/** Réglage horodaté : `value` est copié tel quel (charges par avion, plan de carburant, texte brut des réglages d'affichage). */
export interface StampedValue { readonly ts: number; readonly value: unknown }
/** Réglages d'affichage et de saisie : gardés comme le texte brut de leur clé de stockage. */
export const PREF_KEYS = ["units", "theme", "figures", "barSet", "mapLight", "baseMap", "airspaces", "flightProfile", "perf", "cruiseAlt", "aircraftSort"] as const;
export type PrefKey = (typeof PREF_KEYS)[number];
export type SettingKey = "loads" | "plan" | PrefKey;
export const SETTING_KEYS = ["loads", "plan", ...PREF_KEYS] as const satisfies readonly SettingKey[];

export interface SyncDoc {
  readonly format: typeof SYNC_FORMAT;
  readonly version: 1;
  readonly updatedAt: number;
  readonly routes: readonly SyncRecord[];
  readonly aircraft: readonly SyncRecord[];
  readonly tombstones: Tombstones;
  readonly settings: Readonly<Partial<Record<SettingKey, StampedValue>>>;
}

export const emptyDoc = (now: number): SyncDoc => ({ format: SYNC_FORMAT, version: 1, updatedAt: now, routes: [], aircraft: [], tombstones: { routes: {}, aircraft: {} }, settings: {} });

export class SyncFormatError extends Error {}

/** Valide un document reçu : format, listes d'enregistrements munis d'un identifiant et d'une date. */
export function parseSyncDoc(text: string): SyncDoc {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SyncFormatError("fichier de synchronisation illisible (JSON invalide)"); }
  const o = raw as Partial<SyncDoc> | null;
  if (typeof o !== "object" || o === null || o.format !== SYNC_FORMAT) throw new SyncFormatError("ce fichier n'est pas une synchronisation L!M VFR Nav");
  if (o.version !== 1) throw new SyncFormatError(`version de synchronisation non prise en charge : ${String(o.version)}`);
  const recs = (v: unknown, name: string): SyncRecord[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw new SyncFormatError(`section « ${name} » invalide`);
    return v.map((r) => {
      const x = r as Partial<SyncRecord> | null;
      if (!x || typeof x.id !== "string" || typeof x.updatedAt !== "number") throw new SyncFormatError(`enregistrement invalide dans « ${name} »`);
      return r as SyncRecord;
    });
  };
  const tomb = (v: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (typeof v === "object" && v !== null) for (const [k, t] of Object.entries(v)) if (typeof t === "number" && Number.isFinite(t)) out[k] = t;
    return out;
  };
  const tb = (o.tombstones ?? {}) as Partial<Record<SyncStore, unknown>>;
  const settings: Partial<Record<SettingKey, StampedValue>> = {};
  for (const k of SETTING_KEYS) {
    const s = (o.settings as Record<string, unknown> | undefined)?.[k] as Partial<StampedValue> | undefined;
    if (s && typeof s.ts === "number" && "value" in s) settings[k] = { ts: s.ts, value: s.value };
  }
  return {
    format: SYNC_FORMAT, version: 1,
    updatedAt: typeof o.updatedAt === "number" ? o.updatedAt : 0,
    routes: recs(o.routes, "routes"), aircraft: recs(o.aircraft, "aircraft"),
    tombstones: { routes: tomb(tb.routes), aircraft: tomb(tb.aircraft) },
    settings,
  };
}

function mergeStore(a: readonly SyncRecord[], b: readonly SyncRecord[], tombs: Readonly<Record<string, number>>): { records: SyncRecord[]; tombs: Record<string, number> } {
  const best = new Map<string, SyncRecord>();
  for (const r of [...a, ...b]) {
    const cur = best.get(r.id);
    if (!cur || r.updatedAt > cur.updatedAt) best.set(r.id, r);
  }
  const outTombs = { ...tombs };
  const records: SyncRecord[] = [];
  for (const r of best.values()) {
    const t = tombs[r.id];
    if (t !== undefined && t >= r.updatedAt) continue; // supprimé après sa dernière modification
    if (t !== undefined) delete outTombs[r.id]; // modifié après la suppression : l'enregistrement revit
    records.push(r);
  }
  return { records: records.sort((x, y) => x.id.localeCompare(y.id)), tombs: outTombs };
}

/** Fusionne deux documents (commutatif sauf égalité exacte de dates : `a` l'emporte pour un enregistrement, `b` pour un réglage) et purge les suppressions de plus de 90 jours. */
export function mergeSync(a: SyncDoc, b: SyncDoc, now: number): SyncDoc {
  const union = (s: SyncStore): Record<string, number> => {
    const out: Record<string, number> = { ...b.tombstones[s] };
    for (const [id, t] of Object.entries(a.tombstones[s])) out[id] = Math.max(t, out[id] ?? 0);
    for (const [id, t] of Object.entries(out)) if (now - t > TOMBSTONE_TTL_MS) delete out[id];
    return out;
  };
  const r = mergeStore(a.routes, b.routes, union("routes"));
  const ac = mergeStore(a.aircraft, b.aircraft, union("aircraft"));
  const settings: Partial<Record<SettingKey, StampedValue>> = {};
  for (const k of SETTING_KEYS) {
    const x = a.settings[k], y = b.settings[k];
    const pick = x && y ? (y.ts >= x.ts ? y : x) : (x ?? y);
    if (pick) settings[k] = pick;
  }
  return { format: SYNC_FORMAT, version: 1, updatedAt: Math.max(a.updatedAt, b.updatedAt), routes: r.records, aircraft: ac.records, tombstones: { routes: r.tombs, aircraft: ac.tombs }, settings };
}

/** Vrai si deux documents portent le même contenu (la date du document ne compte pas) : évite d'envoyer une version identique. */
export function sameContent(a: SyncDoc, b: SyncDoc): boolean {
  const strip = (d: SyncDoc) => JSON.stringify({ ...d, updatedAt: 0, routes: [...d.routes].sort((x, y) => x.id.localeCompare(y.id)), aircraft: [...d.aircraft].sort((x, y) => x.id.localeCompare(y.id)) });
  return strip(a) === strip(b);
}

export interface LocalChanges {
  readonly put: Readonly<Record<SyncStore, readonly SyncRecord[]>>;
  readonly remove: Readonly<Record<SyncStore, readonly string[]>>;
  readonly settings: Readonly<Partial<Record<SettingKey, StampedValue>>>;
}

/** Ce qu'il faut changer sur l'appareil pour qu'il rejoigne le document fusionné. */
export function changesToApply(local: SyncDoc, merged: SyncDoc): LocalChanges {
  const put: Record<SyncStore, SyncRecord[]> = { routes: [], aircraft: [] };
  const remove: Record<SyncStore, string[]> = { routes: [], aircraft: [] };
  for (const s of SYNC_STORES) {
    const have = new Map(local[s].map((r) => [r.id, r]));
    const want = new Set(merged[s].map((r) => r.id));
    for (const r of merged[s]) {
      const l = have.get(r.id);
      if (!l || r.updatedAt > l.updatedAt) put[s].push(r);
    }
    for (const r of local[s]) if (!want.has(r.id)) remove[s].push(r.id);
  }
  const settings: Partial<Record<SettingKey, StampedValue>> = {};
  for (const k of SETTING_KEYS) {
    const m = merged.settings[k], l = local.settings[k];
    if (m && (!l || m.ts > l.ts || (m.ts === l.ts && JSON.stringify(m.value) !== JSON.stringify(l.value)))) settings[k] = m;
  }
  return { put, remove, settings };
}

export const hasChanges = (c: LocalChanges): boolean =>
  SYNC_STORES.some((s) => c.put[s].length > 0 || c.remove[s].length > 0) || Object.keys(c.settings).length > 0;
