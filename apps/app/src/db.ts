/** Base IndexedDB unique de l'application (couches importées, cartes MBTiles). */

const DB_NAME = "lim-vfr-nav";
const VERSION = 8;
/** Événement envoyé quand routes ou avions changent (déclenche la synchronisation automatique). */
export const DATA_CHANGED_EVENT = "lim:data-changed";
let quiet = false;
/** Pendant l'application de données reçues d'un autre appareil : pas d'événement (ce n'est pas une modification de l'utilisateur). */
export const setDataEventsQuiet = (v: boolean): void => { quiet = v; };
export const dataEventsQuiet = (): boolean => quiet;

export type StoreName = "overlays" | "charts" | "routes" | "datasets" | "weather" | "aircraft" | "tracks" | "docs";

export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of ["overlays", "charts", "routes", "datasets", "weather", "aircraft", "tracks", "docs"] as const) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = run(db.transaction(store, mode).objectStore(store));
    req.onsuccess = () => {
      if (mode === "readwrite" && (store === "routes" || store === "aircraft") && !quiet && typeof window !== "undefined") window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}
