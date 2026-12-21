#!/usr/bin/env node
/**
 * AIP España (ENAIRE) : obstacles de plus de 100 m (ENR 5.4) et activités aériennes sportives (ENR 5.5), publiés en CSV.
 * Mêmes formats de sortie que les scripts français (`lim-nav-obstacles`, `lim-nav-activities`).
 *
 *   node tools/fetch-aip-es.mjs obstacles sortie.json [fichier.csv]
 *   node tools/fetch-aip-es.mjs activities sortie.json [fichier.csv]
 *
 * Droits (https://enaire.es/Aviso-legal, « Acceso, uso y reutilización de la información AIS ») : réutilisation et redistribution autorisées,
 * en citant ENAIRE, l'édition et sa date, en signalant la transformation, sans présenter le résultat comme officiel.
 * Les noms, téléphones et courriels des exploitants (colonnes « Operator » et « Remarks ») ne sont JAMAIS repris : seuls les horaires le sont.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const INDEX = "https://aip.enaire.es/AIP/";
const FT = 3.28084;
const SECTIONS = { obstacles: "5_4", activities: "5_5" };

/** CSV à points-virgules, champs entre guillemets (avec « "" » et retours à la ligne) → objets par nom de colonne. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ";") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  const [head = [], ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i].trim()])));
}

/** « 384024.1718N » ou « 0012443.6229W » → degrés décimaux ; null si illisible. */
export function compactDms(s) {
  const m = /^(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)([NSEW])$/.exec(s.trim());
  if (!m) return null;
  const min = Number(m[2]), sec = Number(m[3]);
  if (min >= 60 || sec >= 60) return null;
  const v = Number(m[1]) + min / 60 + sec / 3600;
  return m[4] === "S" || m[4] === "W" ? -v : v;
}
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/** Date d'entrée en vigueur d'une ligne : « 06/12/2018 » ou « 2024-11-28T00:00:00Z » → « 2024-11-28 » ; null si illisible. */
export function wefDate(s) {
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s ?? "");
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.exec(s ?? "")?.[0] ?? null;
}

const alive = (rows) => rows.filter((r) => !/^(delete|withdraw|baja)/i.test(r.ACCION ?? ""));

/** [lat, lon, hauteur_ft, sommet_ft, éolienne 0/1, balisage lumineux : 1 oui, 0 non, 2 non précisé dans l'AIP] */
export function obstacleItems(rows) {
  const items = [];
  for (const r of alive(rows)) {
    const lat = compactDms(r.Latitud_Latitude ?? ""), lon = compactDms(r.Longitud_Longitude ?? "");
    if (lat === null || lon === null || !r.Altura_Height || !r.Elevacion_Elevation) continue;
    const k = /^m/i.test(r.UnidadMedida_UOM ?? "") ? FT : /^ft/i.test(r.UnidadMedida_UOM ?? "") ? 1 : NaN; // unité inconnue : jamais devinée
    const h = Number(r.Altura_Height) * k, top = Number(r.Elevacion_Elevation) * k;
    if (!Number.isFinite(h) || !Number.isFinite(top)) continue;
    const light = r.Iluminado_Lighting ?? "";
    items.push([r5(lat), r5(lon), Math.round(h), Math.round(top), /e[óo]lica|windmill/i.test(r.Tipo_Type ?? "") ? 1 : 0, /yes/i.test(light) ? 1 : /^no\b/i.test(light) ? 0 : 2]);
  }
  return items;
}

/** Type d'activité : « soaring » = vol à voile (pas de treuillage annoncé) ; parapente, delta, paramoteur et ULM = « freeflight ». */
export function activityKind(type, remarks = "") {
  if (/^pje/i.test(type)) return "para";
  if (/modelismo/i.test(type)) return "aeromodel";
  if (/balloon/i.test(type)) return "balloon";
  if (/gliding/i.test(type)) return /parapente|ala delta|paragliding/i.test(remarks) ? "freeflight" : "soaring";
  if (/ulm|paramotor/i.test(type)) return "freeflight";
  return "other";
}

/** « SFC - 300 m AGL MAA. » → plancher et plafond ; les mètres reçoivent leur équivalent en pieds. Texte vide → null (non publié). */
export function limits(s) {
  const m = /^\s*(.+?)\s+-\s+(.+?)\s*$/s.exec(s ?? "");
  if (!m) return { lower: null, upper: null };
  const clean = (t) => t.replace(/\s*(Lo que resulte|MAA).*$/is, "").replace(/(\d+)\s*m\b/gi, (all, n) => `${Math.round(Number(n) * FT)} ft (${n} m)`).replace(/\bFL\s*(\d+)/gi, "FL $1").replace(/\s+/g, " ").trim();
  return { lower: clean(m[1]), upper: clean(m[2]) };
}

/** Horaires seuls, extraits des remarques : tout le reste (contacts, noms) est laissé de côté. */
export function hoursOnly(remarks) {
  const m = /\bHR:\s*([\s\S]*)$/.exec(remarks ?? "");
  if (!m) return null;
  if (/^SR\s*-\s*SS\b/.test(m[1])) return "SR-SS";
  const kept = [];
  for (const part of m[1].split(";")) {
    const t = part.replace(/\s+/g, " ").trim();
    if (kept.length > 0 && !/^(MON|TUE|WED|THU|FRI|SAT|SUN|HOL|V:|I:|\d{4})/.test(t)) break;
    if (/@|tel|e-?mail|\+\d|contact|\d{3} \d{3}|[()]/i.test(t)) break;
    if (t) kept.push(t);
  }
  const out = kept.join("; ");
  return out === "" || out.length > 200 ? null : out;
}

export function activityItems(rows) {
  const items = [];
  for (const r of alive(rows)) {
    const [la = "", lo = ""] = (r.Coordenadas_Coordinates ?? "").split(/\s+/);
    const lat = compactDms(la), lon = compactDms(lo.replace(/[^\dNSEW.]/g, ""));
    const ref = r.Identificador_Identifier ?? "";
    if (lat === null || lon === null || !/^[A-Z0-9]+$/.test(ref)) continue;
    const { lower, upper } = limits(r.LimitesVerticales_VerticalLimits);
    items.push({ ref, kind: activityKind(r.Tipo_Type ?? "", r.Observaciones_Remarks), label: r.Tipo_Type ?? "", name: r["Designación_Designation"] ?? "", lat: r5(lat), lon: r5(lon), upper, lower, hours: hoursOnly(r.Observaciones_Remarks) });
  }
  return items;
}

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { "user-agent": "LIM-VFR-Nav-data/0.1" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
  return res.text();
}

async function main() {
  const [what, outPath, file] = process.argv.slice(2);
  const sec = SECTIONS[what];
  if (!sec || !outPath) throw new Error("usage : fetch-aip-es.mjs obstacles|activities sortie.json [fichier.csv]");
  let csv, edition;
  if (file) { csv = readFileSync(file, "utf8"); edition = file; }
  else {
    const m = new RegExp(`contenido_AIP/ENR/(LE_Amdt_[A-Z0-9_]*?_ENR_${sec}_en\\.csv)`).exec(await get(INDEX));
    if (!m) throw new Error(`ENR ${sec} : fichier CSV introuvable dans le sommaire de l'AIP`);
    csv = await get(`${INDEX}contenido_AIP/ENR/${m[1]}`);
    edition = m[1];
  }
  const a = /Amdt_(?:A_)?(\d{4})_(\d+)_/.exec(edition);
  const rows = parseCsv(csv);
  const dates = rows.map((r) => wefDate(r.WEF)).filter(Boolean).sort();
  const cycle = dates.at(-1) ?? "";
  // Une édition publiée à l'avance ne doit pas remplacer celle en vigueur.
  if (!cycle || cycle > new Date().toISOString().slice(0, 10)) throw new Error(`édition pas encore en vigueur ou sans date (${cycle || "?"})`);
  const items = what === "obstacles" ? obstacleItems(rows) : activityItems(rows);
  if (items.length < rows.length * 0.9 || items.length === 0) throw new Error(`${items.length} lignes lues sur ${rows.length} : le fichier de l'AIP a-t-il changé de format ?`);
  const source = `ENAIRE, AIP España ENR ${sec.replace("_", ".")}${a ? `, AMDT ${a[2]}/${a[1].slice(2)}` : ""}, en vigueur le ${cycle} ; données transformées, non officielles`;
  mkdirSync(dirname(outPath) || ".", { recursive: true });
  writeFileSync(outPath, JSON.stringify({ format: what === "obstacles" ? "lim-nav-obstacles" : "lim-nav-activities", version: 1, source, cycle, generatedAt: new Date().toISOString(), items }));
  console.log(`${items.length} ${what} sur ${rows.length} lignes, ${source} -> ${outPath}`);
}

if (process.argv[1]?.endsWith("fetch-aip-es.mjs")) main().catch((e) => { console.error(e.message); process.exit(1); });
