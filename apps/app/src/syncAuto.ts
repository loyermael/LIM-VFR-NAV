import { applyLocalChanges, readLocalDoc } from "./syncStore";
import { DATA_CHANGED_EVENT } from "./db";
import { loadGhConfig, syncNow, type SyncResult } from "./syncGithub";

/** Envoyé quand des données d'un autre appareil viennent d'être écrites ici : les écrans relisent le stockage (sans recharger l'appli). */
export const DATA_APPLIED_EVENT = "lim:data-applied";
/** Envoyé à la fin de chaque tour de synchronisation (réussi ou non) : l'écran de réglages relit l'état. */
export const SYNC_DONE_EVENT = "lim:sync-done";
/** Attente après la dernière modification avant d'envoyer : une rafale de retouches ne fait qu'un envoi. */
export const PUSH_DELAY_MS = 8000;

let chain: Promise<unknown> = Promise.resolve();

/** Lance un tour, toujours après le précédent (jamais deux à la fois). null si la synchronisation n'est pas réglée. */
export function runSync(apply: boolean): Promise<SyncResult | null> {
  const next = chain.catch(() => undefined).then(async () => {
    const cfg = loadGhConfig();
    if (!cfg) return null;
    try {
      const r = await syncNow(cfg, { apply }, { readLocal: () => readLocalDoc(), apply: applyLocalChanges, now: () => Date.now() });
      if (r.applied) window.dispatchEvent(new Event(DATA_APPLIED_EVENT));
      return r;
    } finally {
      window.dispatchEvent(new Event(SYNC_DONE_EVENT));
    }
  });
  chain = next;
  return next;
}

/** Synchronisation automatique : réception à l'ouverture, envoi peu après chaque modification et au retour du réseau. Rend la fonction d'arrêt. */
export function startAutoSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const quietRun = (apply: boolean) => { if (navigator.onLine) void runSync(apply).catch(() => undefined); }; // l'erreur est gardée dans l'état affiché
  const onChange = () => {
    if (!loadGhConfig()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => quietRun(false), PUSH_DELAY_MS);
  };
  const onOnline = () => quietRun(false);
  quietRun(true);
  window.addEventListener(DATA_CHANGED_EVENT, onChange);
  window.addEventListener("online", onOnline);
  return () => {
    if (timer) clearTimeout(timer);
    window.removeEventListener(DATA_CHANGED_EVENT, onChange);
    window.removeEventListener("online", onOnline);
  };
}
