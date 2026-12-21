import { parseSyncDoc, SyncFormatError, type SyncDoc } from "./syncCore";
import { clearSyncStatus, SyncError, type Remote } from "./syncEngine";

/**
 * Compte L!M VFR Nav (facultatif) : e-mail + code à 6 chiffres, sans mot de passe. Serveur : dossier `compte/`.
 * Le jeton de connexion reste sur l'appareil (clé sans préfixe « lim. », jamais exportée) et n'est envoyé qu'au serveur des comptes.
 * Les messages d'erreur sont des clés de traduction « acct.err.… » : l'écran les affiche dans la langue choisie.
 */
const env = import.meta.env as Record<string, string | undefined>;
export const ACCOUNT_URL = env["VITE_ACCOUNT_URL"] ?? "https://nav-compte.lim-technologies.fr";
/** Adresse affichée dans « Tes données » (redirection OVH vers la boîte du propriétaire). */
export const ACCOUNT_CONTACT: string = "contact@lim-technologies.fr";

export interface Account { readonly token: string; readonly id: string; readonly email: string }
export interface PendingCode { readonly email: string; readonly request: string; readonly at: number }
export class AccountError extends SyncError {}

const KEY = "syncMeta.account", PENDING_KEY = "syncMeta.accountPending", LAST_KEY = "syncMeta.accountLast";
export const CODE_LIFE_MS = 10 * 60_000;

const read = <T,>(key: string, ok: (o: Partial<T>) => boolean): T | null => {
  try { const o = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<T> | null; return o && ok(o) ? (o as T) : null; } catch { return null; }
};
const write = (key: string, v: unknown): void => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* stockage bloqué */ } };

export const loadAccount = (): Account | null => read<Account>(KEY, (o) => typeof o.token === "string" && typeof o.id === "string" && typeof o.email === "string");
export const saveAccount = (a: Account): void => { write(KEY, a); write(LAST_KEY, { id: a.id }); };
export const clearAccount = (): void => { write(KEY, null); };
/** Dernier compte utilisé ici : s'en servir d'un autre demande quoi faire des données déjà sur l'appareil. */
export const lastAccountId = (): string | null => read<{ id: string }>(LAST_KEY, (o) => typeof o.id === "string")?.id ?? null;

/** Demande de code en cours : survit à la fermeture de l'appli, le temps d'aller lire l'e-mail. */
export const loadPending = (now = Date.now()): PendingCode | null => {
  const p = read<PendingCode>(PENDING_KEY, (o) => typeof o.email === "string" && typeof o.request === "string" && typeof o.at === "number");
  return p && now - p.at < CODE_LIFE_MS ? p : null;
};
export const savePending = (p: PendingCode | null): void => write(PENDING_KEY, p);

const SERVER_ERRORS: Readonly<Record<string, string>> = {
  email_invalide: "acct.err.email", trop_de_demandes: "acct.err.tooMany", service_sature: "acct.err.full", envoi_impossible: "acct.err.send",
  code_faux: "acct.err.code", code_perime: "acct.err.expired", non_connecte: "acct.err.session", trop_gros: "acct.err.size",
};

async function call(method: string, path: string, opts: { token?: string; body?: string; version?: number }, f: typeof fetch): Promise<Response> {
  let res: Response;
  try {
    res = await f(`${ACCOUNT_URL}${path}`, {
      method, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(30_000),
      headers: { ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}), ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(opts.version !== undefined ? { "X-Version": String(opts.version) } : {}) },
      ...(opts.body !== undefined ? { body: opts.body } : {}),
    });
  } catch { throw new AccountError("acct.err.net"); }
  if (res.ok || res.status === 409) return res;
  let code = "";
  try { code = String(((await res.json()) as { erreur?: unknown }).erreur); } catch { /* réponse sans détail */ }
  throw new AccountError(SERVER_ERRORS[code] ?? "acct.err.server");
}

const web: typeof fetch = (...a) => fetch(...a);

export async function requestCode(email: string, lang: string, f: typeof fetch = web, now = Date.now()): Promise<PendingCode> {
  const j = (await (await call("POST", "/code", { body: JSON.stringify({ email, langue: lang }) }, f)).json()) as { demande?: unknown };
  if (typeof j.demande !== "string") throw new AccountError("acct.err.server");
  return { email: email.trim(), request: j.demande, at: now };
}

export async function submitCode(p: PendingCode, code: string, f: typeof fetch = web): Promise<Account> {
  const j = (await (await call("POST", "/connexion", { body: JSON.stringify({ demande: p.request, code: code.replace(/\s/g, "") }) }, f)).json()) as { jeton?: unknown; compte?: unknown; email?: unknown };
  if (typeof j.jeton !== "string" || typeof j.compte !== "string" || typeof j.email !== "string") throw new AccountError("acct.err.server");
  return { token: j.jeton, id: j.compte, email: j.email };
}

/** Oublie le compte sur cet appareil ; hors ligne, le serveur n'est pas prévenu mais le jeton est effacé d'ici. */
export async function signOut(a: Account, everywhere: boolean, f: typeof fetch = web): Promise<void> {
  try { await call("POST", "/deconnexion", { token: a.token, body: JSON.stringify({ tous: everywhere }) }, f); } catch (e) { if (everywhere) throw e; }
  clearAccount();
  clearSyncStatus();
}

export async function deleteAccount(a: Account, f: typeof fetch = web): Promise<void> {
  await call("DELETE", "/compte", { token: a.token }, f);
  clearAccount();
  clearSyncStatus();
  write(LAST_KEY, null);
}

export const MAX_DOC_BYTES = 900_000;

export function accountRemote(a: Account, f: typeof fetch = web): Remote<number> {
  return {
    async get() {
      const res = await call("GET", "/document", { token: a.token }, f);
      if (res.status === 204) return { doc: null, version: 0 };
      const version = Number(res.headers.get("x-version"));
      if (!Number.isInteger(version) || version < 1) throw new AccountError("acct.err.server");
      try { return { doc: parseSyncDoc(await res.text()), version }; } catch (e) { throw e instanceof SyncFormatError ? new AccountError("acct.err.format") : new AccountError("acct.err.net"); }
    },
    async put(doc: SyncDoc, version: number) {
      const body = JSON.stringify(doc);
      if (new TextEncoder().encode(body).length > MAX_DOC_BYTES) throw new AccountError("acct.err.size");
      return (await call("PUT", "/document", { token: a.token, body, version }, f)).status === 409 ? "conflict" : "ok";
    },
  };
}
