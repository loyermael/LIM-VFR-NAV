import { useCallback, useEffect, useRef, useState } from "react";
import { BASE_COUNTRY, slotId, slotParts } from "./countrySlots";
import { storedSlots } from "./datasets";
import { AbortedError, downloadDataset, fetchJson } from "./packDownload";

/**
 * Paquet de données téléchargé automatiquement : un manifeste (manifest.json) liste, par pays, des jeux de données
 * (aero = espaces et terrains, weather = METAR/TAF/SIGMET), chacun avec ses fichiers, tailles et empreintes SHA-256.
 * Le paquet est construit par `tools/build-data-pack.mjs` et publié sur un hébergement statique.
 */
export interface PackFile { readonly path: string; readonly bytes: number; readonly sha256: string }
export interface PackDataset {
  readonly id: string;
  readonly title: string;
  /** Date de construction de ce jeu (ISO). */
  readonly updatedAt: string;
  readonly maxAgeHours: number;
  /** Donnée « vivante » (météo) : téléchargée toute seule, sans package à installer. */
  readonly live: boolean;
  readonly source: string;
  readonly licence: string;
  readonly files: readonly PackFile[];
}
export interface PackCountry { readonly code: string; readonly name: string; readonly datasets: readonly PackDataset[] }
export interface PackManifest { readonly format: "lim-nav-data"; readonly version: 1; readonly generatedAt: string; readonly countries: readonly PackCountry[] }

export class PackError extends Error {}

const isStr = (v: unknown): v is string => typeof v === "string" && v !== "";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Valide un manifeste ; refuse tout chemin sortant du paquet (« .. », chemin absolu, schéma d'URL). */
export function parsePackManifest(raw: unknown): PackManifest {
  const o = raw as Partial<PackManifest> | null;
  if (typeof o !== "object" || o === null || o.format !== "lim-nav-data") throw new PackError("manifeste invalide (format)");
  if (o.version !== 1) throw new PackError(`version de paquet non prise en charge : ${String(o.version)}`);
  if (!Array.isArray(o.countries)) throw new PackError("manifeste invalide (pays)");
  const countries: PackCountry[] = o.countries.map((c: unknown) => {
    const cc = c as Partial<PackCountry>;
    if (!isStr(cc.code) || !/^[a-z]{2}$/.test(cc.code) || !isStr(cc.name) || !Array.isArray(cc.datasets)) throw new PackError("manifeste invalide (pays)");
    const datasets = cc.datasets.map((d: unknown) => {
      const dd = d as Partial<PackDataset>;
      if (!isStr(dd.id) || !isStr(dd.title) || !isStr(dd.updatedAt) || Number.isNaN(Date.parse(dd.updatedAt)) || !isNum(dd.maxAgeHours) || !Array.isArray(dd.files)) throw new PackError(`jeu de données invalide dans ${cc.code}`);
      const files = dd.files.map((f: unknown) => {
        const ff = f as Partial<PackFile>;
        if (!isStr(ff.path) || ff.path.startsWith("/") || ff.path.includes("..") || /^[a-z]+:/i.test(ff.path) || !isNum(ff.bytes) || ff.bytes < 0 || !isStr(ff.sha256) || !/^[0-9a-f]{64}$/.test(ff.sha256)) {
          throw new PackError(`fichier invalide dans ${cc.code}/${dd.id}`);
        }
        return { path: ff.path, bytes: ff.bytes, sha256: ff.sha256 };
      });
      return { id: dd.id, title: dd.title, updatedAt: dd.updatedAt, maxAgeHours: dd.maxAgeHours, live: (dd as { live?: unknown }).live === true, source: String(dd.source ?? ""), licence: String(dd.licence ?? ""), files };
    });
    return { code: cc.code, name: cc.name, datasets };
  });
  return { format: "lim-nav-data", version: 1, generatedAt: String(o.generatedAt ?? ""), countries };
}

export interface InstalledPack {
  /** Pays installés, tous gardés à jour ensemble. */
  readonly countries: readonly string[];
  /** Par jeu et par pays (`slotId`) : version installée (updatedAt du manifeste) et dernière vérification réussie (ms). */
  readonly datasets: Readonly<Record<string, { readonly updatedAt: string; readonly checkedAt: number }>>;
}
export const NO_PACK: InstalledPack = { countries: [], datasets: {} };

/** Un jeu du manifeste avec le pays auquel il appartient ; `slot` = sa clé dans l'état installé. */
export interface PackItem { readonly country: string; readonly slot: string; readonly ds: PackDataset }

/** Jeux suivis : ceux des pays installés ; sans pays, les données « vivantes » (météo) du premier pays du manifeste. */
export function followedDatasets(manifest: PackManifest, state: InstalledPack): PackItem[] {
  const mine = manifest.countries.filter((c) => state.countries.includes(c.code));
  const of = (c: PackCountry, liveOnly: boolean) => c.datasets.filter((d) => d.live || !liveOnly).map((ds) => ({ country: c.code, slot: slotId(ds.id, c.code), ds }));
  return mine.length > 0 ? mine.flatMap((c) => of(c, false)) : manifest.countries.slice(0, 1).flatMap((c) => of(c, true));
}

/** Parmi eux, ceux à (re)télécharger : absents, ou plus anciens que la version publiée. */
export function datasetsToUpdate(manifest: PackManifest, state: InstalledPack): PackItem[] {
  return followedDatasets(manifest, state).filter(({ slot, ds }) => {
    const have = state.datasets[slot];
    return !have || Date.parse(ds.updatedAt) > Date.parse(have.updatedAt);
  });
}

/** Retire un pays. La météo du pays de base reste : elle se met à jour seule, même sans pays installé. */
export function withoutCountry(state: InstalledPack, code: string, liveIds: ReadonlySet<string>): InstalledPack {
  return {
    countries: state.countries.filter((c) => c !== code),
    datasets: Object.fromEntries(Object.entries(state.datasets).filter(([slot]) => {
      const p = slotParts(slot);
      return p.country !== code || (code === BASE_COUNTRY && liveIds.has(p.id));
    })),
  };
}

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Paquet officiel du projet (GitHub Pages du dépôt de données). */
export const DEFAULT_PACK_URL = "https://loyermael.github.io/lim-vfr-nav-data";
const STATE_KEY = "lim.datapack.v1";
const URL_KEY = "lim.dataurl.v1";

export function parseInstalled(raw: unknown): InstalledPack {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const datasets: Record<string, { updatedAt: string; checkedAt: number }> = {};
  for (const [k, v] of Object.entries((o["datasets"] ?? {}) as Record<string, unknown>)) {
    const d = v as { updatedAt?: unknown; checkedAt?: unknown };
    if (typeof d?.updatedAt === "string" && !Number.isNaN(Date.parse(d.updatedAt)) && typeof d.checkedAt === "number") datasets[k] = { updatedAt: d.updatedAt, checkedAt: d.checkedAt };
  }
  // Avant l'Espagne, un seul pays était noté, dans « country ».
  const listed: unknown[] = Array.isArray(o["countries"]) ? o["countries"] : [o["country"]];
  const countries = [...new Set(listed.filter((c): c is string => typeof c === "string" && /^[a-z]{2}$/.test(c)))];
  return { countries, datasets };
}

/** Jeux gardés dans la base « datasets » : leur présence réelle peut être vérifiée (la météo est rangée ailleurs et se renouvelle seule). */
const STORED_IDS: readonly string[] = ["airspaces", "airfields", "navdata", "obstacles", "spots", "activities"];

/** Oublie les jeux notés installés mais absents de l'appareil (réglages recopiés, base effacée par le navigateur) : ils seront retéléchargés. */
export function withoutMissing(s: InstalledPack, stored: readonly string[], skip: ReadonlySet<string> = new Set()): { state: InstalledPack; missing: string[] } {
  const missing = Object.keys(s.datasets).filter((slot) => STORED_IDS.includes(slotParts(slot).id) && !stored.includes(slot) && !skip.has(slot));
  return { missing, state: missing.length === 0 ? s : { ...s, datasets: Object.fromEntries(Object.entries(s.datasets).filter(([slot]) => !missing.includes(slot))) } };
}

function load(): InstalledPack {
  try {
    return parseInstalled(JSON.parse(localStorage.getItem(STATE_KEY) ?? "null"));
  } catch {
    return NO_PACK;
  }
}
function save(s: InstalledPack): void {
  try {
    // « country » reste écrit pour une ancienne version de l'app encore ouverte dans un autre onglet.
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...s, country: s.countries[0] ?? null }));
  } catch {
    /* stockage bloqué */
  }
}

/** Adresse du paquet : réglage de l'utilisateur, sinon celle fixée à la construction (VITE_DATA_URL), sinon aucune. */
export function packBaseUrl(): string {
  try {
    const u = localStorage.getItem(URL_KEY);
    if (u && /^https?:\/\//i.test(u)) return u.trim();
  } catch { /* ignoré */ }
  const env = (import.meta.env as Record<string, string | undefined>)["VITE_DATA_URL"];
  return env && /^https?:\/\//i.test(env) ? env : DEFAULT_PACK_URL;
}
export function setPackBaseUrl(u: string): void {
  try {
    if (u.trim() === "") localStorage.removeItem(URL_KEY);
    else localStorage.setItem(URL_KEY, u.trim());
  } catch { /* ignoré */ }
}

export type DatasetStatus =
  | { readonly state: "idle" }
  | { readonly state: "downloading"; readonly loaded: number; readonly total: number; readonly attempt: number }
  | { readonly state: "installing" }
  | { readonly state: "ok" }
  | { readonly state: "error"; readonly message: string };

export interface PackHook {
  readonly baseUrl: string;
  readonly installed: InstalledPack;
  readonly countries: readonly { code: string; name: string }[];
  /** Par jeu et par pays (`slotId`). */
  readonly status: Readonly<Record<string, DatasetStatus>>;
  readonly checking: boolean;
  readonly lastError: string | null;
  readonly manifest: PackManifest | null;
  /** Ajoute un pays à ceux déjà installés. */
  chooseCountry(code: string): void;
  /** Désinstalle un pays : oublie ses versions (les données déjà dans l'appli sont retirées par l'appelant). */
  removePackage(code: string): void;
  /** Vérification manuelle : relance aussi ce qui a été annulé ou a échoué. */
  refresh(): void;
  /** Annule le téléchargement en cours ; les vérifications automatiques ne le relancent pas avant 10 minutes. */
  cancel(): void;
}

const CHECK_EVERY_MS = 15 * 60 * 1000;
const CANCEL_PAUSE_MS = 10 * 60 * 1000;

/**
 * Téléchargement et mise à jour automatiques : au lancement, au retour du réseau, au retour au premier plan, puis toutes
 * les 15 minutes. Un jeu n'est retéléchargé que si la version publiée est plus récente que la version installée.
 * Chaque téléchargement montre sa progression, a un délai d'inactivité, des nouveaux essais et peut être annulé.
 * Hors-ligne ou en cas d'échec : les données déjà installées restent utilisées, rien n'est effacé.
 */
export function usePackData(baseUrlOverride: string | null, onDataset: (id: string, files: File[], country: string) => Promise<void>): PackHook {
  const [baseUrl] = useState(() => baseUrlOverride ?? packBaseUrl());
  const [installed, setInstalled] = useState<InstalledPack>(load);
  const [manifest, setManifest] = useState<PackManifest | null>(null);
  const [status, setStatus] = useState<Record<string, DatasetStatus>>({});
  const [checking, setChecking] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const busy = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const pausedUntil = useRef(0);
  /** Pays ajouté pendant une vérification : elle ne le connaît pas, il faut en relancer une ensuite. */
  const again = useRef(false);
  /** Jeux absents déjà redemandés depuis l'ouverture : un jeu vide à la source ne doit pas être retéléchargé sans fin. */
  const healed = useRef(new Set<string>());
  const cb = useRef(onDataset);
  cb.current = onDataset;

  const check = useCallback(async (manual: boolean) => {
    if (busy.current || !baseUrl) return;
    again.current = false;
    if (!manual && Date.now() < pausedUntil.current) return;
    busy.current = true;
    const ctl = new AbortController();
    abort.current = ctl;
    setChecking(true);
    if (manual) pausedUntil.current = 0;
    try {
      // La note « installé » ne suffit pas : les données doivent être là. Vérifié avant le réseau, pour que l'écran dise vrai aussi hors ligne.
      try {
        const { state, missing } = withoutMissing(load(), await storedSlots(), healed.current);
        if (missing.length > 0) { missing.forEach((x) => healed.current.add(x)); save(state); setInstalled(state); }
      } catch { /* base illisible : on garde l'état connu */ }
      const m = parsePackManifest(await fetchJson(`${baseUrl.replace(/\/$/, "")}/manifest.json`, { signal: ctl.signal }));
      setManifest(m);
      setLastError(null);
      // Le stockage fait foi : un autre onglet, ou l'ajout et le retrait d'un pays, ont pu modifier l'état depuis. On le relit
      // donc avant CHAQUE écriture, sans jamais réécrire une version périmée.
      const commit = (change: (s: InstalledPack) => InstalledPack) => {
        const next = change(load());
        save(next);
        setInstalled(next);
      };
      const start = load();
      const todo = datasetsToUpdate(m, start);
      // Jeux déjà à jour : on note seulement la vérification.
      const now = Date.now();
      const current = new Set(followedDatasets(m, start).map((x) => x.slot).filter((slot) => !todo.some((y) => y.slot === slot)));
      commit((s) => ({ ...s, datasets: Object.fromEntries(Object.entries(s.datasets).map(([k, v]) => [k, current.has(k) ? { ...v, checkedAt: now } : v])) }));
      const sizeOf = (ds: PackDataset) => ds.files.reduce((a, f) => a + f.bytes, 0);
      const mark = (slot: string, st: DatasetStatus) => setStatus((s) => ({ ...s, [slot]: st }));
      for (const { slot, ds } of todo) mark(slot, { state: "downloading", loaded: 0, total: sizeOf(ds), attempt: 1 });
      for (const { country, slot, ds } of todo) {
        /** Faux si le pays a été retiré entre-temps : ses données ne doivent pas revenir. */
        const wanted = () => (ds.live && start.countries.length === 0) || load().countries.includes(country);
        if (!wanted()) { mark(slot, { state: "idle" }); continue; }
        const total = sizeOf(ds);
        try {
          const files = await downloadDataset(baseUrl, ds, { signal: ctl.signal, onProgress: (loaded) => mark(slot, { state: "downloading", loaded, total, attempt: 1 }) });
          if (!wanted()) { mark(slot, { state: "idle" }); continue; }
          mark(slot, { state: "installing" });
          await cb.current(ds.id, files, country);
          commit((s) => ({ ...s, datasets: { ...s.datasets, [slot]: { updatedAt: ds.updatedAt, checkedAt: Date.now() } } }));
          mark(slot, { state: "ok" });
        } catch (e) {
          if (e instanceof AbortedError) {
            // Annulation : tout ce qui restait à faire repasse au repos.
            setStatus((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.state === "downloading" || v.state === "installing" ? { state: "idle" } : v])));
            pausedUntil.current = Date.now() + CANCEL_PAUSE_MS;
            break;
          }
          mark(slot, { state: "error", message: e instanceof Error ? e.message : String(e) });
        }
      }
    } catch (e) {
      if (!(e instanceof AbortedError)) setLastError(e instanceof Error ? e.message : String(e)); // hors-ligne ou serveur indisponible : on garde l'existant
      else pausedUntil.current = Date.now() + CANCEL_PAUSE_MS;
    } finally {
      busy.current = false;
      abort.current = null;
      setChecking(false);
      if (again.current) void checkRef.current?.(false);
    }
  }, [baseUrl]);
  const checkRef = useRef<typeof check | null>(null);
  checkRef.current = check;

  // Synchronisation entre onglets : l'état d'installation modifié ailleurs est relu ici.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === STATE_KEY) setInstalled(load()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const installedKey = installed.countries.join();
  useEffect(() => {
    if (!baseUrl) return;
    void check(false);
    const id = setInterval(() => void check(false), CHECK_EVERY_MS);
    const wake = () => document.visibilityState !== "hidden" && void check(false);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [baseUrl, installedKey, check]);

  const chooseCountry = useCallback((code: string) => {
    const s = load();
    const next: InstalledPack = { ...s, countries: s.countries.includes(code) ? s.countries : [...s.countries, code] };
    pausedUntil.current = 0; // une annulation passée ne doit pas retarder ce nouveau choix
    again.current = busy.current;
    save(next);
    setInstalled(next);
  }, []);

  return {
    baseUrl,
    installed,
    countries: manifest?.countries.map((c) => ({ code: c.code, name: c.name })) ?? installed.countries.map((code) => ({ code, name: code.toUpperCase() })),
    status,
    checking,
    lastError,
    manifest,
    chooseCountry,
    removePackage: (code) => {
      const liveIds = new Set((manifest?.countries.flatMap((c) => c.datasets) ?? []).filter((x) => x.live).map((x) => x.id));
      const next = withoutCountry(load(), code, liveIds);
      save(next);
      setInstalled(next);
      setStatus((s) => Object.fromEntries(Object.entries(s).filter(([slot]) => slotParts(slot).country !== code)));
    },
    refresh: () => void check(true),
    cancel: () => abort.current?.abort(),
  };
}

/** Réglage d'adresse (pour tester ou héberger soi-même) : change la source, rechargement nécessaire. */
export function applyBaseUrl(u: string): void {
  setPackBaseUrl(u);
  location.reload();
}
