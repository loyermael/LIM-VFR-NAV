import { accountRemote, clearAccount, loadAccount } from "./account";
import { applyLocalChanges, observePrefs, readLocalDoc } from "./syncStore";
import { DATA_CHANGED_EVENT } from "./db";
import { syncWith, type SyncResult } from "./syncEngine";
import { loadGhConfig, syncNow } from "./syncGithub";

/** Envoyé quand des données d'un autre appareil viennent d'être écrites ici : les écrans relisent le stockage (sans recharger l'appli). */
export const DATA_APPLIED_EVENT = "lim:data-applied";
/** Envoyé à la fin de chaque tour de synchronisation (réussi ou non) : l'écran de réglages relit l'état. */
export const SYNC_DONE_EVENT = "lim:sync-done";
/** Attente après la dernière modification avant d'envoyer : une rafale de retouches ne fait qu'un envoi. */
export const PUSH_DELAY_MS = 8000;
/** Rythme de surveillance des réglages d'affichage (ils ne signalent pas leurs changements). */
export const PREFS_POLL_MS = 20_000;
const isSyncOn = (): boolean => loadAccount() !== null || loadGhConfig() !== null;

let chain: Promise<unknown> = Promise.resolve();

/** Lance un tour, toujours après le précédent (jamais deux à la fois). null si la synchronisation n'est pas réglée. Un compte passe avant l'ancien dépôt GitHub. */
export function runSync(apply: boolean): Promise<SyncResult | null> {
  const next = chain.catch(() => undefined).then(async () => {
    const account = loadAccount();
    const cfg = account ? null : loadGhConfig();
    const deps = { readLocal: () => readLocalDoc(), apply: applyLocalChanges, now: () => Date.now() };
    if (!account && !cfg) return null;
    try {
      const r = account ? await syncWith(accountRemote(account), { apply }, deps, "acct.err.conflict") : cfg ? await syncNow(cfg, { apply }, deps) : null;
      if (!r) return null;
      if (r.applied) window.dispatchEvent(new Event(DATA_APPLIED_EVENT));
      return r;
    } catch (e) {
      if (account && e instanceof Error && e.message === "acct.err.session" && loadAccount()?.token === account.token) clearAccount(); // fermé depuis un autre appareil
      throw e;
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
    if (!isSyncOn()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; quietRun(false); }, PUSH_DELAY_MS);
  };
  const checkPrefs = () => { if (isSyncOn() && observePrefs()) onChange(); };
  const poll = setInterval(checkPrefs, PREFS_POLL_MS);
  // appli quittée juste après une modification : envoyer tout de suite, elle peut ne pas revenir
  const onHidden = () => {
    if (document.visibilityState !== "hidden") return;
    checkPrefs();
    if (timer) { clearTimeout(timer); timer = null; quietRun(false); }
  };
  const onOnline = () => quietRun(false);
  quietRun(true);
  window.addEventListener(DATA_CHANGED_EVENT, onChange);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onHidden);
  return () => {
    if (timer) clearTimeout(timer);
    clearInterval(poll);
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener(DATA_CHANGED_EVENT, onChange);
    window.removeEventListener("online", onOnline);
  };
}
