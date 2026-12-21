#!/usr/bin/env node
/**
 * Construit le « paquet de données » que l'appli télécharge toute seule : un dossier de fichiers statiques
 * (manifest.json + un sous-dossier par pays et par jeu de données), publiable sur n'importe quel hébergement statique
 * (GitHub Pages, Cloudflare Pages…). Les en-têtes CORS de ces hébergeurs permettent à l'appli de les lire directement.
 *
 *   node tools/build-data-pack.mjs --out pack                 construit tout (tous les pays)
 *   node tools/build-data-pack.mjs --out pack --country es    ne reconstruit que l'Espagne ; les autres pays sont repris tels quels
 *   node tools/build-data-pack.mjs --out pack --only weather  ne remet à jour que la météo
 *   node tools/build-data-pack.mjs --out pack --prev ancien    reprend un jeu encore récent du paquet précédent (évite de re-télécharger)
 *
 * Jeux de données (chacun se met à jour INDÉPENDAMMENT dans l'appli) :
 *   airspaces  espaces aériens (openAIP)             }  package du pays, rafraîchis si > 20 h
 *   airfields  terrains, pistes, fréquences (openAIP) }
 *   activities activités aériennes (parachutage, voltige, modélisme, treuillage) : AIP (France : SIA ; Espagne : ENAIRE), rafraîchi chaque semaine
 *   obstacles  obstacles officiels de l'AIP (France : SIA ; Espagne : ENAIRE), rafraîchi chaque semaine
 *   navdata    balises, points de report, obstacles (OSM via openAIP), décollages, points chauds : pour la carte aéro
 *   weather    METAR, TAF, SIGMET (aviationweather.gov) : donnée « vivante », sans package, rafraîchie à chaque exécution
 * Pas encore dans le paquet : fonds de carte, cartes VAC, NOTAM (sources non vérifiées), voir docs/j9-donnees-auto.md.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const out = resolve(opt("out", "pack"));
const prev = opt("prev", null) ? resolve(opt("prev")) : null;
const only = opt("only", null);
const here = resolve(import.meta.dirname);
const AERO_MAX_AGE_H = 20;

const PY = process.platform === "win32" ? "python" : "python3";
const SIA = { licence: "Licence Ouverte (source et date à citer)" };
/** ENAIRE, « Aviso legal », information AIS : réutilisation autorisée en citant la source, l'édition et sa date (reprises du fichier produit). */
const ENAIRE = { licence: "Réutilisation autorisée par ENAIRE (source et date à citer)" };
/**
 * Pays du paquet, dans l'ordre du manifeste : la France reste la PREMIÈRE (l'appli y prend la météo tant qu'aucun pays n'est installé).
 * Les sources officielles sont propres à chaque pays : un pays sans `activities` ou `obstacles` n'a pas ce jeu, jamais celui d'un autre.
 */
const COUNTRIES = {
  fr: {
    name: "France", weatherBbox: [41.0, -5.5, 51.5, 10.0],
    activities: { cmd: (o) => [process.execPath, [join(here, "fetch-aip-activities.mjs"), o]], source: "Service de l'Information Aéronautique (SIA), AIP France ENR 5.5", ...SIA },
    obstacles: { cmd: (o) => [PY, [join(here, "fetch-aip-obstacles.py"), o]], source: "SIA / DGAC, AIP France ENR 5.4.1", ...SIA },
  },
  es: {
    name: "Espagne", weatherBbox: [35.0, -10.0, 44.0, 5.0], // péninsule et Baléares, sans les Canaries
    activities: { cmd: (o) => [process.execPath, [join(here, "fetch-aip-es.mjs"), "activities", o]], source: "ENAIRE, AIP España ENR 5.5", ...ENAIRE },
    obstacles: { cmd: (o) => [process.execPath, [join(here, "fetch-aip-es.mjs"), "obstacles", o]], source: "ENAIRE, AIP España ENR 5.4", ...ENAIRE },
  },
};
const wanted = opt("country", null)?.split(",") ?? Object.keys(COUNTRIES);
for (const c of wanted) if (!COUNTRIES[c]) { console.error(`Pays inconnu : ${c} (disponible : ${Object.keys(COUNTRIES).join(", ")})`); process.exit(1); }
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

const outManifest = readJson(join(out, "manifest.json"));
const prevManifest = prev ? readJson(join(prev, "manifest.json")) : null;
/** Ce qu'on avait déjà pour ce pays : dans la sortie, sinon dans le paquet précédent. */
const oldCountry = (code) => [outManifest, prevManifest].map((m) => m?.countries?.find((c) => c.code === code)).find(Boolean) ?? null;
const hoursSince = (iso) => (Date.now() - Date.parse(iso)) / 3.6e6;
const built = [];
mkdirSync(out, { recursive: true });

for (const country of Object.keys(COUNTRIES)) {
  const datasets = wanted.includes(country) ? buildCountry(country) : keepCountry(country);
  // Un pays sans aucune donnée à installer (premier téléchargement raté) n'est pas annoncé.
  if (datasets.some((d) => !d.live)) built.push({ code: country, name: COUNTRIES[country].name, datasets: datasets.sort((a, b) => a.id.localeCompare(b.id)) });
}

function keepCountry(country) {
  return (oldCountry(country)?.datasets ?? []).filter((d) => {
    if (existsSync(join(out, country, d.id))) return true;
    if (!prev || !existsSync(join(prev, country, d.id))) return false;
    cpSync(join(prev, country, d.id), join(out, country, d.id), { recursive: true });
    return true;
  });
}

function buildCountry(country) {
console.log(`\n== ${COUNTRIES[country].name}`);
const datasets = [];
const oldDs = (id) => oldCountry(country)?.datasets?.find((d) => d.id === id) ?? null;

/** Lance un script de téléchargement dans un dossier de travail propre ; retourne le dossier des fichiers produits. */
function run(script, scriptArgs, kind) {
  const work = join(out, "_work", kind);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const r = spawnSync(process.execPath, [join(here, script), ...scriptArgs], { cwd: work, stdio: "inherit" });
  return r.status === 0 ? join(work, "data", kind === "aero" ? "openaip" : "weather") : null;
}

/** Écrit un jeu de données : copie des fichiers choisis, empreintes, entrée de manifeste. */
function publish(id, title, srcDir, names, meta) {
  const dest = join(out, country, id);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const n of names) cpSync(join(srcDir, n), join(dest, n));
  const files = names.map((n) => { const buf = readFileSync(join(dest, n)); return { path: `${country}/${id}/${n}`, bytes: buf.length, sha256: sha(buf) }; });
  datasets.push({ id, title, updatedAt: meta.updatedAt, maxAgeHours: meta.maxAgeHours, live: meta.live, source: meta.source, licence: meta.licence, files });
}

/** Garde un jeu du paquet précédent (copie ses fichiers dans la sortie) ; faux si impossible. */
function keep(id) {
  const p = oldDs(id);
  if (!p) return false;
  const from = existsSync(join(out, country, id)) ? out : prev && existsSync(join(prev, country, id)) ? prev : null;
  if (!from) return false;
  if (from !== out) cpSync(join(from, country, id), join(out, country, id), { recursive: true });
  datasets.push(p);
  return true;
}

if (!only || only === "aero") {
  const fresh = ["airspaces", "airfields", "navdata"].every((id) => oldDs(id) && hoursSince(oldDs(id).updatedAt) < AERO_MAX_AGE_H);
  if (fresh && ["airspaces", "airfields", "navdata"].every(keep)) console.log("espaces, terrains et données de navigation : paquet précédent encore récent, conservé");
  else {
    const dir = run("fetch-openaip.mjs", [country], "aero");
    if (dir && existsSync(join(dir, "manifest.json"))) {
      const man = readJson(join(dir, "manifest.json"));
      const meta = { updatedAt: man?.downloadedAt ?? new Date().toISOString(), maxAgeHours: 24, live: false, source: man?.source ?? "openAIP", licence: man?.licence ?? "CC BY-NC 4.0" };
      publish("airspaces", "Espaces aériens", dir, [`${country}_asp.json`, "manifest.json"], meta);
      publish("airfields", "Terrains", dir, [`${country}_apt.json`, "manifest.json"], meta);
      const nav = ["nav", "rpp", "obs", "hgl", "hot"].map((k) => `${country}_${k}.json`).filter((n) => existsSync(join(dir, n)));
      if (nav.length > 0) publish("navdata", "Balises, points de report, obstacles", dir, [...nav, "manifest.json"], meta);
      else keep("navdata");
    } else {
      console.error("espaces et terrains : échec du téléchargement ; on garde l'ancienne version si elle existe");
      ["airspaces", "airfields", "navdata"].forEach(keep);
    }
  }
} else ["airspaces", "airfields", "navdata"].forEach(keep);

// Données officielles de l'AIP du pays : elles changent à chaque cycle AIRAC (28 jours), on ne les relit qu'une fois par semaine.
for (const [id, short, title] of [
  ["activities", "act", "Activités aériennes (parachutage, voltige, modélisme…)"],
  ["obstacles", "ona", "Obstacles (AIP : hauteurs, balisage, éoliennes)"],
]) {
  const src = COUNTRIES[country][id];
  if (!src) continue;
  if (only && only !== id) { keep(id); continue; }
  if (!only && oldDs(id) && hoursSince(oldDs(id).updatedAt) < 24 * 7 && keep(id)) { console.log(`${id} : paquet précédent encore récent, conservé`); continue; }
  const work = join(out, "_work", short);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const name = `${country}_${short}.json`;
  const [exe, exeArgs] = src.cmd(join(work, name));
  const r = spawnSync(exe, exeArgs, { stdio: "inherit" });
  const made = r.status === 0 ? readJson(join(work, name)) : null;
  if (made) {
    // l'Espagne demande de citer l'édition et sa date : elles sont dans la source écrite par le script
    publish(id, title, work, [name], { updatedAt: new Date().toISOString(), maxAgeHours: 24 * 7, live: false, source: country === "fr" ? src.source : made.source ?? src.source, licence: src.licence });
  } else {
    console.error(`${id} : échec du téléchargement ; on garde l'ancienne version si elle existe`);
    keep(id);
  }
}

if (!only || only === "spots") {
  // points cotés indicatifs (maxima locaux du relief) : calculés une fois (tools/build-spot-heights.py), publiés tels quels
  const dataDir = join(here, "data");
  const f = `${country}_spot.json`;
  const was = oldDs("spots");
  if (existsSync(join(dataDir, f)) && was?.files[0]?.sha256 === sha(readFileSync(join(dataDir, f))) && keep("spots")) {
    // même contenu : la date ne bouge pas, l'appli n'a rien à retélécharger
  } else if (existsSync(join(dataDir, f))) {
    publish("spots", "Points cotés (indicatifs)", dataDir, [f], {
      updatedAt: statSync(join(dataDir, f)).mtime.toISOString(), maxAgeHours: 24 * 90, live: false,
      source: "Mapzen / AWS Open Data (relief Terrarium), maxima locaux : indicatif", licence: "Données ouvertes (Mapzen, AWS Open Data)",
    });
  } else keep("spots");
} else keep("spots");

if (!only || only === "weather") {
  const dir = run("fetch-weather.mjs", COUNTRIES[country].weatherBbox.map(String), "weather");
  if (dir && existsSync(join(dir, "manifest.json"))) {
    const man = readJson(join(dir, "manifest.json"));
    publish("weather", "Météo (METAR, TAF, SIGMET)", dir, readdirSync(dir).filter((f) => f.endsWith(".json")), {
      updatedAt: man?.downloadedAt ?? new Date().toISOString(), maxAgeHours: 1, live: true,
      source: man?.source ?? "aviationweather.gov", licence: man?.licence ?? "Données du gouvernement américain, libres",
    });
  } else {
    console.error("météo : échec du téléchargement ; on garde l'ancienne version si elle existe");
    keep("weather");
  }
} else keep("weather");

rmSync(join(out, "_work"), { recursive: true, force: true });
return datasets;
}

const manifest = { format: "lim-nav-data", version: 1, generatedAt: new Date().toISOString(), countries: built };
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
for (const c of built) {
  const total = c.datasets.flatMap((d) => d.files).reduce((s, f) => s + f.bytes, 0);
  console.log(`${c.name} : ${c.datasets.length} jeu(x) de données, ${(total / 1048576).toFixed(1)} Mo`);
}
console.log(`Paquet prêt dans ${out}`);
process.exit(built.length === 0 ? 1 : 0);
