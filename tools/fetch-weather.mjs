#!/usr/bin/env node
/**
 * Télécharge METAR, TAF et SIGMET internationaux (aviationweather.gov, NOAA) dans data/weather/.
 *
 * - Le navigateur ne peut pas appeler cette API (pas d'en-tête CORS) : ce script le fait, puis l'application importe les fichiers.
 * - Données du gouvernement américain, libres de droits.
 * - Zone par défaut : France métropolitaine et abords (boîte 41,0 N / -5,5 E / 51,5 N / 10,0 E). Autre zone :
 *     npm run data:weather -- 40 -6 52 10      (sud, ouest, nord, est)
 *
 * Usage : npm run data:weather
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { chunks, stationsIn } from "./weather-stations.mjs";

const BASE = "https://aviationweather.gov/api/data";
const OUT = "data/weather";
const nums = process.argv.slice(2).map(Number);
const bbox = nums.length === 4 && nums.every(Number.isFinite) ? nums : [41.0, -5.5, 51.5, 10.0];
if (bbox[0] >= bbox[2] || bbox[1] >= bbox[3]) {
  console.error("Boîte invalide : sud ouest nord est (sud < nord, ouest < est).");
  process.exit(1);
}
const box = bbox.join(",");

// Par zone seule, la source oublie des stations sans le dire (63 METAR français sur 108) : on les demande aussi par leur code.
// Lots de 40 pour les METAR : 3 h d'observations par station, et la source coupe à 400 lignes.
const stations = stationsIn(bbox);
const byCode = (kind, size, more) => chunks(stations, size).map((c) => `${BASE}/${kind}?ids=${c.join()}&format=json${more}`);
const requests = [
  { name: "metar.json", urls: [`${BASE}/metar?bbox=${box}&format=json&hours=3`, ...byCode("metar", 40, "&hours=3")], key: (x) => `${x.icaoId} ${x.rawOb}` },
  { name: "taf.json", urls: [`${BASE}/taf?bbox=${box}&format=json`, ...byCode("taf", 200, "")], key: (x) => `${x.icaoId} ${x.rawTAF}` },
  { name: "isigmet.json", urls: [`${BASE}/isigmet?format=json`] },
];

mkdirSync(OUT, { recursive: true });
const manifest = {
  source: "aviationweather.gov (NOAA Aviation Weather Center)",
  licence: "Données du gouvernement américain, libres",
  warning: "Aide à la préparation : le briefing officiel reste celui de Météo-France / SOFIA",
  downloadedAt: new Date().toISOString(),
  bbox,
  files: [],
};

/** Un lot, en 3 tentatives de 45 s : le service est parfois lent ou coupe la connexion. */
async function getArray(url) {
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(45_000) });
      if (res.status === 204) return []; // aucune donnée pour ce lot
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = JSON.parse(await res.text());
      if (!Array.isArray(list)) throw new Error("un tableau était attendu");
      if (list.length >= 400) console.warn(`réponse peut-être coupée à 400 lignes : ${url.slice(0, 90)}`);
      return list;
    } catch (e) {
      lastError = e.cause?.code ?? e.message;
      if (attempt < 3) await new Promise((ok) => setTimeout(ok, 2000 * attempt));
    }
  }
  throw new Error(`échec après 3 tentatives (${lastError})`);
}

let failed = 0;
for (const r of requests) {
  // Un seul lot en échec fait garder l'ancien fichier entier : jamais une liste incomplète présentée comme complète.
  const all = [];
  try {
    for (const url of r.urls) all.push(...(await getArray(url)));
  } catch (e) {
    console.error(`${r.name} : ${e.message}, ignoré`);
    failed++;
    continue;
  }
  const rows = r.key ? [...new Map(all.map((x) => [r.key(x), x])).values()] : all;
  const buf = Buffer.from(JSON.stringify(rows));
  writeFileSync(`${OUT}/${r.name}`, buf);
  manifest.files.push({ name: r.name, items: rows.length, bytes: buf.length, sha256: createHash("sha256").update(buf).digest("hex") });
  console.log(`${r.name} : ${rows.length} éléments, ${(buf.length / 1e6).toFixed(2)} Mo`);
}
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2));
console.log(`Écrit dans ${OUT}/ à ${manifest.downloadedAt}`);
process.exit(failed > 0 ? 1 : 0);
