import { changesToApply, emptyDoc, hasChanges, mergeSync, sameContent, type LocalChanges, type SyncDoc } from "./syncCore";

/** Tour de synchronisation commun à tous les services distants (compte L!M VFR Nav, ancien dépôt GitHub). */
export class SyncError extends Error {}

const STATUS_KEY = "syncMeta.status";
export interface SyncStatus { readonly at: number; readonly error: string | null }
export const loadSyncStatus = (): SyncStatus | null => {
  try { const o = JSON.parse(localStorage.getItem(STATUS_KEY) ?? "null") as SyncStatus | null; return o && typeof o.at === "number" ? o : null; } catch { return null; }
};
const saveSyncStatus = (s: SyncStatus): void => { try { localStorage.setItem(STATUS_KEY, JSON.stringify(s)); } catch { /* stockage bloqué */ } };
export const clearSyncStatus = (): void => { try { localStorage.removeItem(STATUS_KEY); } catch { /* stockage bloqué */ } };

/** Service distant : lit le document et sa version, écrit seulement si la version n'a pas bougé. */
export interface Remote<V> {
  get(): Promise<{ doc: SyncDoc | null; version: V }>;
  put(doc: SyncDoc, version: V): Promise<"ok" | "conflict">;
}
export interface LocalDeps {
  readLocal: () => Promise<SyncDoc>;
  apply: (changes: LocalChanges, merged: SyncDoc) => Promise<void>;
  now: () => number;
}
export interface SyncResult { readonly pushed: boolean; readonly applied: boolean; readonly merged: SyncDoc }

/**
 * Lit l'état distant, fusionne avec l'appareil, envoie le résultat s'il diffère, puis (si `apply`) met l'appareil à jour.
 * `apply: false` (synchro automatique pendant l'usage) n'envoie que la fusion : l'appareil ne change qu'au démarrage suivant ou sur demande,
 * pour ne jamais modifier une route sous les yeux du pilote en vol.
 */
export async function syncWith<V>(remote: Remote<V>, opts: { apply: boolean }, deps: LocalDeps, conflictMessage: string): Promise<SyncResult> {
  try {
    let pushed = false;
    let merged: SyncDoc = emptyDoc(deps.now());
    let local = await deps.readLocal();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { doc, version } = await remote.get();
      merged = mergeSync(local, doc ?? emptyDoc(deps.now()), deps.now());
      if (doc && sameContent(doc, merged)) break;
      if ((await remote.put({ ...merged, updatedAt: deps.now() }, version)) === "ok") { pushed = true; break; }
      if (attempt === 2) throw new SyncError(conflictMessage);
      local = await deps.readLocal();
    }
    let applied = false;
    if (opts.apply) {
      const changes = changesToApply(local, merged);
      if (hasChanges(changes)) { await deps.apply(changes, merged); applied = true; }
    }
    saveSyncStatus({ at: deps.now(), error: null });
    return { pushed, applied, merged };
  } catch (e) {
    saveSyncStatus({ at: deps.now(), error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
