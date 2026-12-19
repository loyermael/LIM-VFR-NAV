import { changesToApply, emptyDoc, hasChanges, mergeSync, parseSyncDoc, sameContent, SyncFormatError, type LocalChanges, type SyncDoc } from "./syncCore";

/**
 * Synchronisation par un dépôt GitHub PRIVÉ : un fichier JSON unique, lu et écrit avec l'API « contenus » de GitHub.
 * Le jeton reste sur l'appareil (clé sans préfixe « lim. », jamais exportée) et n'est envoyé qu'à api.github.com.
 * Refus catégorique d'un dépôt public : les routes et fiches avion y seraient lisibles par tous.
 */
export interface GhConfig { readonly repo: string; readonly token: string; readonly path: string }

const CONFIG_KEY = "syncMeta.github";
const STATUS_KEY = "syncMeta.status";
export const DEFAULT_PATH = "lim-vfr-nav-sync.json";
export const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
/** « compte/depot » à partir d'une saisie libre (adresse complète acceptée) ; null si ce n'en est pas un. */
export function normalizeRepo(input: string): string | null {
  const s = input.trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  return REPO_RE.test(s) ? s : null;
}
/** Au-delà, l'API « contenus » ne sert plus le fichier en JSON : on prévient avant. */
export const MAX_BYTES = 900_000;

export class SyncError extends Error {}

export function loadGhConfig(): GhConfig | null {
  try {
    const o = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null") as Partial<GhConfig> | null;
    return o && typeof o.repo === "string" && typeof o.token === "string" && REPO_RE.test(o.repo) ? { repo: o.repo, token: o.token, path: typeof o.path === "string" && o.path ? o.path : DEFAULT_PATH } : null;
  } catch { return null; }
}
export const saveGhConfig = (c: GhConfig): void => { try { localStorage.setItem(CONFIG_KEY, JSON.stringify(c)); } catch { /* stockage bloqué */ } };
export const clearGhConfig = (): void => { try { localStorage.removeItem(CONFIG_KEY); localStorage.removeItem(STATUS_KEY); } catch { /* stockage bloqué */ } };

export interface SyncStatus { readonly at: number; readonly error: string | null }
export const loadSyncStatus = (): SyncStatus | null => {
  try { const o = JSON.parse(localStorage.getItem(STATUS_KEY) ?? "null") as SyncStatus | null; return o && typeof o.at === "number" ? o : null; } catch { return null; }
};
const saveSyncStatus = (s: SyncStatus): void => { try { localStorage.setItem(STATUS_KEY, JSON.stringify(s)); } catch { /* stockage bloqué */ } };

/** UTF-8 → base64 et retour (l'API GitHub échange le contenu en base64, avec des retours à la ligne). */
export function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function fromBase64(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

type FetchFn = typeof fetch;
const api = (repo: string, path?: string) => `https://api.github.com/repos/${repo}${path ? `/contents/${path.split("/").map(encodeURIComponent).join("/")}` : ""}`;
const headers = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });

function httpError(status: number): SyncError {
  if (status === 401) return new SyncError("Jeton refusé par GitHub (expiré ou incorrect).");
  if (status === 403) return new SyncError("Accès refusé : le jeton n'a pas le droit d'écrire dans ce dépôt, ou GitHub limite les requêtes (réessayez plus tard).");
  if (status === 404) return new SyncError("Dépôt introuvable, ou jeton sans accès à ce dépôt.");
  return new SyncError(`GitHub a répondu une erreur (HTTP ${status}).`);
}

async function call(f: FetchFn, url: string, init: RequestInit): Promise<Response> {
  try { return await f(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) }); } catch { throw new SyncError("Réseau indisponible : la synchronisation reprendra plus tard."); }
}

/** Vérifie que le dépôt existe, est lisible avec ce jeton et est PRIVÉ. */
export async function checkRepo(cfg: GhConfig, f: FetchFn = (...a) => fetch(...a)): Promise<void> {
  const res = await call(f, api(cfg.repo), { headers: headers(cfg.token) });
  if (!res.ok) throw httpError(res.status);
  const j = (await res.json()) as { private?: boolean; permissions?: { push?: boolean } };
  if (j.private !== true) throw new SyncError("Ce dépôt est public : refusé, vos routes et avions y seraient lisibles par tous. Utilisez un dépôt privé.");
  if (j.permissions && j.permissions.push === false) throw new SyncError("Le jeton n'a pas le droit d'écrire dans ce dépôt (permission « Contents : Read and write »).");
}

async function getRemote(cfg: GhConfig, f: FetchFn): Promise<{ doc: SyncDoc | null; sha: string | null }> {
  const res = await call(f, api(cfg.repo, cfg.path), { headers: headers(cfg.token) });
  if (res.status === 404) return { doc: null, sha: null };
  if (!res.ok) throw httpError(res.status);
  const j = (await res.json()) as { content?: string; sha?: string; encoding?: string };
  if (typeof j.content !== "string" || j.encoding !== "base64" || typeof j.sha !== "string") throw new SyncError("Fichier de synchronisation trop volumineux ou illisible côté GitHub.");
  try { return { doc: parseSyncDoc(fromBase64(j.content)), sha: j.sha }; } catch (e) { throw e instanceof SyncFormatError ? new SyncError(e.message) : e; }
}

async function putRemote(cfg: GhConfig, doc: SyncDoc, sha: string | null, f: FetchFn): Promise<"ok" | "conflict"> {
  const text = JSON.stringify(doc);
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new SyncError("Les données dépassent la taille synchronisable (900 Ko) : supprimez d'anciennes routes.");
  const body = { message: "Synchronisation L!M VFR Nav", content: toBase64(text), ...(sha ? { sha } : {}) };
  const res = await call(f, api(cfg.repo, cfg.path), { method: "PUT", headers: { ...headers(cfg.token), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) return "conflict"; // quelqu'un a écrit entre-temps (ou le fichier existe déjà sans sha)
  if (!res.ok) throw httpError(res.status);
  return "ok";
}

export interface SyncDeps {
  readLocal: () => Promise<SyncDoc>;
  apply: (changes: LocalChanges, merged: SyncDoc) => Promise<void>;
  now: () => number;
  fetchFn?: FetchFn;
}
export interface SyncResult { readonly pushed: boolean; readonly applied: boolean; readonly merged: SyncDoc }

/**
 * Un tour de synchronisation : lit l'état distant, fusionne avec l'appareil, envoie le résultat s'il diffère, puis (si `apply`) met l'appareil à jour.
 * `apply: false` (synchro automatique pendant l'usage) n'envoie que la fusion : l'appareil ne change qu'au démarrage suivant ou sur demande,
 * pour ne jamais modifier une route sous les yeux du pilote en vol.
 */
export async function syncNow(cfg: GhConfig, opts: { apply: boolean }, deps: SyncDeps): Promise<SyncResult> {
  const f = deps.fetchFn ?? ((...a: Parameters<FetchFn>) => fetch(...a));
  try {
    let pushed = false;
    let merged: SyncDoc = emptyDoc(deps.now());
    let local = await deps.readLocal();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { doc: remote, sha } = await getRemote(cfg, f);
      merged = remote ? mergeSync(local, remote, deps.now()) : mergeSync(local, emptyDoc(deps.now()), deps.now());
      if (remote && sameContent(remote, merged)) break;
      const r = await putRemote(cfg, { ...merged, updatedAt: deps.now() }, sha, f);
      if (r === "ok") { pushed = true; break; }
      if (attempt === 2) throw new SyncError("Conflit d'écriture répété : réessayez dans un instant.");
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
