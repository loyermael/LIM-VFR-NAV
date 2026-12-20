/**
 * NOTAM automatiques : SOFIA-Briefing (DGAC, Licence Ouverte 2.0 : texte non modifié, source et date citées), lu par le relais (`relay/`).
 * On demande TOUTE la France (régions + tous les terrains), jamais les terrains du vol : rien ne sort sur l'utilisateur, et tout reste lisible hors ligne.
 * Interface non documentée : une réponse inattendue est une panne dite à l'écran, jamais une liste vide.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { mergeNotams, type Notam, type NotamPart, type NotamSet } from "./notam";
import { SOFIA_FIELDS } from "./sofiaFields";
import { relayUrl } from "./wxRelay";

export const SOFIA_SOURCE = "SOFIA-Briefing (DGAC)";
export const NOTAM_STALE_MS = 24 * 3_600_000;
/** SOFIA refuse 200 terrains d'un coup. */
const BATCH = 150;
const TIMEOUT_MS = 90_000;
const RENEW_MS = 60 * 60_000;
const CHECK_EVERY_MS = 15 * 60_000;
const MIN_GAP_MS = 5 * 60_000;

const ENTITIES: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };
const unescapeHtml = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[String(name).toLowerCase()] ?? all);

const two = (v: number) => String(v).padStart(2, "0");
const compact = (ms: number | null, perm: string) => (ms === null ? perm : new Date(ms).toISOString().slice(2, 16).replace(/\D/g, ""));
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Un NOTAM de SOFIA ; null s'il manque une information indispensable. */
function toNotam(x: Record<string, unknown>): Notam | null {
  const q = (x["qLine"] ?? {}) as Record<string, unknown>;
  const number = num(x["number"]), year = num(x["year"]), series = str(x["series"]), text = str(x["itemE"]);
  const fromMs = Date.parse(str(x["startValidity"]));
  const end = str(x["endValidity"]);
  const toMs = /^PERM/i.test(end) ? null : Date.parse(end);
  if (!series || number === null || year === null || !text || !Number.isFinite(fromMs) || Number.isNaN(toMs)) return null;
  const type = str(x["type"]);
  const kind = type === "R" || type === "C" ? type : "N";
  const id = `${series}${String(number).padStart(4, "0")}/${two(year)}`;
  const rNum = num(x["referredNumber"]), rYear = num(x["referredYear"]), rSeries = str(x["referredSeries"]);
  const replaces = kind !== "N" && rSeries && rNum !== null && rYear !== null ? `${rSeries}${String(rNum).padStart(4, "0")}/${two(rYear)}` : null;
  const coord = /^(\d{2})(\d{2})([NS])(\d{3})(\d{2})([EW])$/.exec(str(x["coordinates"]));
  const radiusNm = num(x["radius"]), lowerFl = num(q["lower"]), upperFl = num(q["upper"]);
  const qcode = `Q${str(q["code23"])}${str(q["code45"])}`, scope = str(q["scope"]);
  const schedule = str(x["itemD"]), lowerText = str(x["itemF"]), upperText = str(x["itemG"]), places = str(x["itemA"]);
  const three = (v: number | null) => String(v ?? 0).padStart(3, "0");
  return {
    id, kind, replaces, fir: str(q["fir"]), qcode, scope, lowerFl, upperFl, radiusNm,
    lat: coord ? (Number(coord[1]) + Number(coord[2]) / 60) * (coord[3] === "S" ? -1 : 1) : null,
    lon: coord ? (Number(coord[4]) + Number(coord[5]) / 60) * (coord[6] === "W" ? -1 : 1) : null,
    locations: places.split(/\s+/).filter((l) => /^[A-Z]{4}$/.test(l)),
    fromMs, toMs, estimated: false, schedule, text, lowerText, upperText,
    raw: [
      `${id} NOTAM${kind}${replaces ? ` ${replaces}` : ""}`,
      `Q) ${str(q["fir"])}/${qcode}/${str(q["traffic"])}/${str(q["purpose"])}/${scope}/${three(lowerFl)}/${three(upperFl)}/${str(x["coordinates"])}${three(radiusNm)}`,
      `A) ${places} B) ${compact(fromMs, "")} C) ${compact(toMs, "PERM")}`,
      ...(schedule ? [`D) ${schedule}`] : []), `E) ${text}`, ...(lowerText || upperText ? [`F) ${lowerText} G) ${upperText}`] : []),
    ].join("\n"),
  };
}

/** Lit une réponse de SOFIA (page HTML contenant du JSON). Lève une erreur si quoi que ce soit n'est pas lisible : jamais de liste incomplète en silence. */
export function parseSofia(page: string): { atMs: number; toMs: number; items: Notam[] } {
  const m = /id="Message">([\s\S]*?)<\/div>/.exec(page);
  if (!m) throw new Error("réponse de SOFIA non reconnue");
  const o = JSON.parse(unescapeHtml(m[1]!)) as Record<string, unknown>;
  const atMs = Date.parse(str(o["issued"])), toMs = Date.parse(str(o["validTo"]));
  const list = o["listnotams"];
  if (typeof list !== "object" || list === null || !Number.isFinite(atMs) || !Number.isFinite(toMs)) throw new Error("réponse de SOFIA incomplète");
  const byId = new Map<string, Notam>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) {
      const r = v as Record<string, unknown>;
      if ("qLine" in r || "itemE" in r) {
        const n = toNotam(r);
        if (!n) throw new Error("NOTAM de SOFIA illisible");
        byId.set(n.id, n);
      } else Object.values(r).forEach(walk);
    }
  };
  walk(list);
  return { atMs, toMs, items: [...byId.values()] };
}

const batches = (codes: readonly string[]) => Array.from({ length: Math.ceil(codes.length / BATCH) }, (_, i) => codes.slice(i * BATCH, (i + 1) * BATCH));

/** Jeu complet : parties de SOFIA et ajouts à la main. La date est celle de la partie la plus ancienne. */
export function buildSet(parts: readonly NotamPart[], manual: readonly Notam[], manualAtMs: number): NotamSet {
  return {
    id: "notam", parts, manual,
    importedAtMs: parts.length > 0 ? Math.min(...parts.map((p) => p.atMs)) : manualAtMs,
    source: parts.length > 0 ? SOFIA_SOURCE : "texte",
    items: mergeNotams(manual, parts.flatMap((p) => p.items)),
  };
}
export const manualOf = (set: NotamSet | null): readonly Notam[] => (set ? set.manual ?? (set.parts ? [] : set.items) : []);

class Refused extends Error {}
async function ask(url: string, fetchFn: typeof fetch) {
  const res = await fetchFn(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 422) throw new Refused("lot refusé");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseSofia(await res.text());
}

/** Un lot de terrains. SOFIA refuse tout le lot pour un seul code inconnu : on coupe alors en deux jusqu'à l'isoler (il reste « non reçu »). */
async function askFields(base: string, codes: readonly string[], fetchFn: typeof fetch): Promise<Omit<NotamPart, "key">> {
  try {
    const r = await ask(`${base}/notam/ad?c=${codes.join(",")}`, fetchFn);
    return { codes, atMs: r.atMs, toMs: r.toMs, items: r.items };
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    if (codes.length === 1) return { codes: [], atMs: Infinity, toMs: Infinity, items: [] };
    const mid = Math.ceil(codes.length / 2);
    const a = await askFields(base, codes.slice(0, mid), fetchFn), b = await askFields(base, codes.slice(mid), fetchFn);
    return { codes: [...a.codes, ...b.codes], atMs: Math.min(a.atMs, b.atMs), toMs: Math.min(a.toMs, b.toMs), items: [...a.items, ...b.items] };
  }
}

/** Demande les régions puis chaque lot, l'un après l'autre. Ce qui échoue est absent du résultat. */
export async function fetchSofia(base: string, nowMs: number, fetchFn: typeof fetch = (...a) => fetch(...a), fields: readonly string[] = SOFIA_FIELDS): Promise<{ parts: NotamPart[]; failed: number }> {
  const root = base.replace(/\/+$/, "");
  const jobs: [string, () => Promise<Omit<NotamPart, "key">>][] = [
    ["fir", async () => ({ codes: [], ...(await ask(`${root}/notam/fir`, fetchFn)) })],
    ...batches(fields).map((codes, i): [string, () => Promise<Omit<NotamPart, "key">>] => [`ad${i}`, () => askFields(root, codes, fetchFn)]),
  ];
  const parts: NotamPart[] = [];
  let failed = 0;
  for (const [key, run] of jobs) {
    try {
      const p = await run();
      if (!Number.isFinite(p.atMs) || (key === "fir" && p.items.length === 0)) throw new Error("rien reçu");
      parts.push({ key, ...p, atMs: Math.min(p.atMs, nowMs) });
    } catch { failed++; }
  }
  return { parts, failed };
}

/** Les parties reçues remplacent les anciennes ; une partie en échec garde sa copie et sa date. Un ajout à la main sort dès que SOFIA couvre son lieu. */
export function mergeParts(prev: NotamSet | null, parts: readonly NotamPart[], nowMs: number): NotamSet {
  const all = [...(prev?.parts ?? []).filter((o) => !parts.some((p) => p.key === o.key)), ...parts];
  const fresh = new Set(parts.flatMap((p) => p.codes));
  const firs = parts.some((p) => p.key === "fir");
  const manual = manualOf(prev).filter((n) => (n.toMs === null || n.toMs >= nowMs) && !n.locations.some((l) => fresh.has(l) || (firs && FIRS.has(l))));
  return buildSet(all, manual, prev?.importedAtMs ?? nowMs);
}
const FIRS = new Set(["LFFF", "LFEE", "LFBB", "LFMM", "LFRR"]);

const KNOWN = new Set(SOFIA_FIELDS);
export interface Coverage {
  /** Lieux du vol que SOFIA publie mais qui n'ont pas été reçus. */
  readonly missing: readonly string[];
  /** Régions (NOTAM de la route) non reçues. */
  readonly noRegion: boolean;
  /** Réception la plus ancienne parmi ce qui sert au vol ; null si rien. */
  readonly atMs: number | null;
  /** Fin de la période couverte ; null si rien. */
  readonly toMs: number | null;
}
export type FieldState = "ok" | "missing" | "unlisted" | "abroad";
/** Que sait-on d'un terrain ? « unlisted » : SOFIA n'a pas ce code ; « abroad » : hors de France, jamais demandé. */
export function fieldState(set: NotamSet | null, icao: string): FieldState {
  if (set?.parts?.some((p) => p.codes.includes(icao))) return "ok";
  return KNOWN.has(icao) ? "missing" : icao.startsWith("LF") ? "unlisted" : "abroad";
}
export function notamCoverage(set: NotamSet | null, icaos: readonly string[]): Coverage {
  const parts = (set?.parts ?? []).filter((p) => p.key === "fir" || p.codes.some((c) => icaos.includes(c)));
  return {
    missing: icaos.filter((i) => ["missing", "abroad"].includes(fieldState(set, i))),
    noRegion: !parts.some((p) => p.key === "fir"),
    atMs: parts.length > 0 ? Math.min(...parts.map((p) => p.atMs)) : null,
    toMs: parts.length > 0 ? Math.min(...parts.map((p) => p.toMs)) : null,
  };
}

export interface NotamHook { readonly busy: boolean; /** Dernière demande : au moins une partie n'est pas arrivée. */ readonly failed: boolean; refresh(): void }

/** Charge au lancement, au retour du réseau ou de l'app, puis quand la copie a plus d'une heure. `ready` : la copie de l'appareil est lue. */
export function useNotamRelay(set: NotamSet | null, ready: boolean, onParts: (parts: NotamPart[]) => Promise<void>): NotamHook {
  const [url] = useState(() => relayUrl());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const last = useRef(0);
  const cb = useRef(onParts);
  cb.current = onParts;
  const current = useRef(set);
  current.current = set;

  const check = useCallback(async (manual: boolean) => {
    if (!url || running.current) return;
    const have = current.current;
    const complete = (have?.parts?.length ?? 0) === 1 + batches(SOFIA_FIELDS).length;
    if (!manual && (navigator.onLine === false || Date.now() - last.current < MIN_GAP_MS || (complete && have && Date.now() - have.importedAtMs < RENEW_MS))) return;
    running.current = true;
    setBusy(true);
    try {
      const r = await fetchSofia(url, Date.now());
      if (r.parts.length > 0) await cb.current(r.parts);
      setFailed(r.failed > 0);
    } catch {
      setFailed(true);
    } finally {
      last.current = Date.now();
      running.current = false;
      setBusy(false);
    }
  }, [url]);

  useEffect(() => {
    if (!url || !ready) return;
    const auto = () => { if (document.visibilityState !== "hidden") void check(false); };
    auto();
    const id = setInterval(auto, CHECK_EVERY_MS);
    window.addEventListener("online", auto);
    document.addEventListener("visibilitychange", auto);
    return () => { clearInterval(id); window.removeEventListener("online", auto); document.removeEventListener("visibilitychange", auto); };
  }, [url, ready, check]);

  return { busy, failed, refresh: () => void check(true) };
}
