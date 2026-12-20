/**
 * Relais météo (dossier `relay/`) : METAR, TAF et SIGMET frais, sans attendre la publication du paquet de données.
 * Sans adresse de relais ou s'il ne répond pas, rien ne change : le paquet de données reste la source de secours.
 * La demande n'envoie rien sur l'utilisateur : une adresse fixe, sans paramètre.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { importWxFiles, type WxSet } from "./wxData";

/** Adresse du relais du projet (Cloudflare Worker, dossier `relay/`) ; vide = pas de relais. */
const DEFAULT_RELAY_URL = "https://lim-meteo.loyer-mael.workers.dev";
const CHECK_EVERY_MS = 15 * 60_000;
/** Deux demandes automatiques ne se suivent jamais de plus près. */
const MIN_GAP_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;

export function relayUrl(env: string | undefined = (import.meta.env as Record<string, string | undefined>)["VITE_WX_RELAY"]): string | null {
  const u = (env || DEFAULT_RELAY_URL).trim();
  return /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(u) ? u : null;
}

/** Lit la réponse du relais ; chaque partie garde SA date de téléchargement. Une partie absente, vide ou illisible est laissée de côté. */
export async function parseRelay(raw: unknown, nowMs: number): Promise<WxSet[]> {
  const o = raw as { format?: unknown; version?: unknown; parts?: Record<string, { fetchedAt?: unknown; data?: unknown } | null> } | null;
  if (typeof o !== "object" || o === null || o.format !== "lim-weather" || o.version !== 1 || !o.parts) throw new Error("réponse du relais non reconnue");
  const sets: WxSet[] = [];
  for (const id of ["metar", "taf", "sigmet"] as const) {
    const p = o.parts[id];
    if (!p || !Array.isArray(p.data) || p.data.length === 0 || typeof p.fetchedAt !== "number" || !Number.isFinite(p.fetchedAt)) continue;
    const out = await importWxFiles([
      new File([JSON.stringify(p.data)], `${id}.json`),
      new File([JSON.stringify({ downloadedAt: new Date(Math.min(p.fetchedAt, nowMs)).toISOString(), files: [] })], "manifest.json"),
    ]);
    sets.push(...out.sets.filter((s) => s.id === id && s.items.length > 0));
  }
  return sets;
}

/** Garde seulement ce qui est plus récent que ce qu'on a déjà : le paquet et le relais ne s'écrasent pas l'un l'autre. */
export const onlyNewer = (incoming: readonly WxSet[], have: readonly WxSet[]): WxSet[] =>
  incoming.filter((s) => !have.some((h) => h.id === s.id && h.meta.fetchedAtMs >= s.meta.fetchedAtMs));

export interface RelayHook { readonly busy: boolean; refresh(): void }

/** Demande la météo au lancement, au retour du réseau ou de l'app, puis toutes les 15 min ; `refresh` la demande tout de suite. */
export function useWeatherRelay(onSets: (sets: WxSet[]) => Promise<void>): RelayHook {
  const [url] = useState(() => relayUrl());
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const last = useRef(0);
  const cb = useRef(onSets);
  cb.current = onSets;

  const check = useCallback(async (manual: boolean) => {
    if (!url || running.current || (!manual && Date.now() - last.current < MIN_GAP_MS)) return;
    running.current = true;
    setBusy(true);
    try {
      const res = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await cb.current(await parseRelay(await res.json(), Date.now()));
      last.current = Date.now();
    } catch {
      /* hors ligne ou relais en panne : on garde l'existant, dont l'âge reste affiché */
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [url]);

  useEffect(() => {
    if (!url) return;
    const auto = () => { if (document.visibilityState !== "hidden") void check(false); };
    auto();
    const id = setInterval(auto, CHECK_EVERY_MS);
    window.addEventListener("online", auto);
    document.addEventListener("visibilitychange", auto);
    return () => { clearInterval(id); window.removeEventListener("online", auto); document.removeEventListener("visibilitychange", auto); };
  }, [url, check]);

  return { busy, refresh: () => void check(true) };
}
