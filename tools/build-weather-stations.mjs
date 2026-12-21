#!/usr/bin/env node
/**
 * Refait tools/weather-stations.mjs : stations METAR / TAF de l'annuaire d'aviationweather.gov, pour la France, l'Espagne et leurs abords.
 *
 * Pourquoi une liste : demandée par zone, la source ne renvoie qu'une partie des stations (63 METAR français sur 108, mesuré le 21/12/2026).
 * Usage : node tools/build-weather-stations.mjs terrains.json [autres terrains.json…]   (fichiers « airfields » du paquet : leurs codes complètent l'annuaire)
 * À relancer de temps en temps : une station nouvelle n'y est pas.
 */
import { readFileSync, writeFileSync } from "node:fs";

const URL_INFO = "https://aviationweather.gov/api/data/stationinfo?format=json";
const ZONES = ["41,-5.5,51.5,10", "35,-10,44,5"];
const codes = [...new Set(process.argv.slice(2).flatMap((f) => readFileSync(f, "utf8").match(/"L[EF][A-Z]{2}"/g) ?? []).map((c) => c.slice(1, -1)))].sort();
const queries = ZONES.map((z) => `&bbox=${z}`);
for (let i = 0; i < codes.length; i += 150) queries.push(`&ids=${codes.slice(i, i + 150).join()}`);

const found = new Map();
for (const q of queries) {
  const res = await fetch(URL_INFO + q, { signal: AbortSignal.timeout(45_000) });
  const list = res.status === 204 ? [] : res.ok ? await res.json() : null;
  if (!Array.isArray(list)) throw new Error(`annuaire : HTTP ${res.status}`);
  if (list.length >= 400) throw new Error("annuaire : réponse peut-être coupée à 400 lignes, réduire la zone");
  for (const s of list) if (/^[A-Z]{4}$/.test(s.icaoId ?? "") && s.siteType?.some((t) => t === "METAR" || t === "TAF")) found.set(s.icaoId, [s.icaoId, s.lat, s.lon]);
}
if (found.size < 150) throw new Error(`annuaire : ${found.size} stations seulement, liste non remplacée`);
const rows = [...found.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const lines = [];
for (let i = 0; i < rows.length; i += 6) lines.push(`  ${rows.slice(i, i + 6).map((r) => JSON.stringify(r)).join(", ")},`);
writeFileSync(new URL("./weather-stations.mjs", import.meta.url), `/** Stations METAR / TAF : [code, latitude, longitude]. Annuaire d'aviationweather.gov du ${new Date().toISOString().slice(0, 10)}. Fichier fabriqué par build-weather-stations.mjs. */
export const STATIONS = [
${lines.join("\n")}
];

/** Codes des stations d'une zone [sud, ouest, nord, est]. */
export const stationsIn = ([s, w, n, e]) => STATIONS.filter(([, lat, lon]) => lat >= s && lat <= n && lon >= w && lon <= e).map(([id]) => id);

/** Découpe une liste en lots : la source coupe ses réponses à 400 lignes. */
export const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
`);
console.log(`${rows.length} stations : LF ${rows.filter((r) => r[0].startsWith("LF")).length}, LE ${rows.filter((r) => r[0].startsWith("LE")).length}`);
