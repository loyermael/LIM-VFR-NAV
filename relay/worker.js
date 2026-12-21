/**
 * Relais (Cloudflare Worker, offre gratuite), avec l'en-tête CORS que ces sites n'envoient pas :
 *  - `/` : METAR, TAF et SIGMET d'aviationweather.gov ;
 *  - `/notam/fir` et `/notam/ad?c=LFAA,LFAB…` : NOTAM français de SOFIA-Briefing (DGAC, Licence Ouverte 2.0), réponse transmise telle quelle.
 *
 * - Adresses fixes : le relais ne peut servir à rien d'autre. Seul paramètre : des codes de terrains français. L'app demande toujours
 *   TOUS les terrains, jamais ceux du vol.
 * - Il ne reçoit, ne garde et ne transmet rien sur l'utilisateur (ni position, ni route, ni identifiant).
 * - Chaque partie porte l'heure où elle a VRAIMENT été téléchargée : l'app affiche l'âge exact, même si le relais ressert une copie.
 */
import { chunks, stationsIn } from "../tools/weather-stations.mjs";

const BASE = "https://aviationweather.gov/api/data";
// Stations demandées par leur code : par zone, la source en oublie sans le dire (63 METAR français sur 108). Mêmes limites que tools/build-data-pack.mjs.
const FR = stationsIn([41, -5.5, 51.5, 10]);
const ES = stationsIn([35, -10, 44, 5]).filter((c) => !FR.includes(c));
/** Sans « hours » : un seul METAR par station, donc bien moins que les 400 lignes où la source coupe. */
const LOT = 200;
const ask = (kind, codes) => chunks(codes, LOT).map((c) => `${BASE}/${kind}?ids=${c.join()}&format=json`);
/**
 * La source ne donne que le dernier TAF émis, souvent une heure avant qu'il commence : pendant cette heure, plus rien ne couvrirait
 * « maintenant ». On demande donc aussi le TAF connu 70 min plus tôt ; l'app choisit celui qui couvre l'heure voulue.
 */
const PREVIOUS_TAF_MS = 70 * 60_000;
/** Adresses de chaque partie : « main » est indispensable (France), « extra » est un complément (Espagne, TAF précédents). */
const SOURCES = {
  metar: () => ({ main: ask("metar", FR), extra: ask("metar", ES) }),
  taf: (nowMs) => {
    const before = `&date=${new Date(nowMs - PREVIOUS_TAF_MS).toISOString().slice(0, 19)}Z`;
    const main = ask("taf", FR);
    const es = ask("taf", ES);
    return { main, extra: [...es, ...[...main, ...es].map((u) => u + before)] };
  },
  sigmet: () => ({ main: [`${BASE}/isigmet?format=json`], extra: [] }),
};
/** La source demande de ne pas l'appeler trop souvent : une copie de moins de 5 min est resservie. */
export const FRESH_MS = 5 * 60_000;
const TIMEOUT_MS = 20_000;

/** SOFIA-Briefing : même demande que le formulaire public du site, sans compte. Interface non documentée : elle peut changer. */
const SOFIA = "https://sofia-briefing.aviation-civile.gouv.fr/sofia";
const FIRS = ["LFFF", "LFEE", "LFBB", "LFMM", "LFRR"];
/** Une copie de moins de 10 min est resservie. */
export const NOTAM_FRESH_MS = 10 * 60_000;
/** SOFIA refuse 200 terrains d'un coup ; 150 passent. */
export const MAX_FIELDS = 150;
/** Durée couverte (HHMM) : 72 h, le maximum constaté est sous 99 h. */
const NOTAM_DURATION = "7200";
const NOTAM_TIMEOUT_MS = 60_000;
const KEPT_NOTAMS = 8;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "access-control-max-age": "86400" };
const json = (body, status = 200) => new Response(body, { status, headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export function createRelay({ fetchFn = (...a) => fetch(...a), now = () => Date.now() } = {}) {
  /** Copies en mémoire : nom → { at, text }. */
  const kept = new Map();

  async function getArray(url) {
    const res = await fetchFn(url, { headers: { "user-agent": "weather-relay/1.0", accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    // 204 = aucune donnée ; une page d'erreur en HTML ne doit jamais passer pour de la météo.
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const text = (await res.text()).trim();
    if (!text.startsWith("[") || !text.endsWith("]")) throw new Error("réponse inattendue");
    return text;
  }

  async function part(name) {
    const have = kept.get(name);
    if (have && now() - have.at < FRESH_MS) return have;
    try {
      const at = now();
      const { main, extra } = SOURCES[name](at);
      const texts = await Promise.all([...main.map(getArray), ...extra.map((u) => getArray(u).catch(() => "[]"))]);
      const fresh = { at, text: `[${texts.map((t) => t.slice(1, -1).trim()).filter(Boolean).join(",")}]` };
      kept.set(name, fresh);
      return fresh;
    } catch {
      return have ?? null; // ancienne copie, avec sa vraie date
    }
  }

  /** Copies des réponses NOTAM : demande → { at, body }. */
  const notams = new Map();

  function notamForm(path, url) {
    const form = new URLSearchParams({ valid_from: `${new Date(now()).toISOString().slice(0, 19)}Z`, duration: NOTAM_DURATION, traffic: "V" });
    if (path === "/notam/fir") {
      form.set(":operation", "postAreaPibRequest");
      form.set("fl_lower", "0");
      form.set("fl_upper", "195");
      for (const f of FIRS) form.append("fir[]", f);
      return { key: "fir", form };
    }
    const codes = [...new Set((url.searchParams.get("c") ?? "").split(","))].sort();
    if (codes.length > MAX_FIELDS || !codes.every((c) => /^LF[A-Z]{2}$/.test(c))) return null;
    form.set(":operation", "postAeroPibRequest");
    for (const c of codes) form.append("aero[]", c);
    return { key: codes.join(), form };
  }

  /** La réponse est transmise sans être relue (offre gratuite : 10 ms de calcul) ; la date de SOFIA est dedans et l'app vérifie le contenu. */
  async function notam(path, url) {
    const q = notamForm(path, url);
    if (!q) return json('{"error":"codes de terrains non valides"}', 400);
    const send = (body) => new Response(body, { headers: { ...CORS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    const have = notams.get(q.key);
    if (have && now() - have.at < NOTAM_FRESH_MS) return send(have.body);
    try {
      const at = now();
      // Langue explicite : SOFIA répond 500 à « accept-language: * », que certains moteurs ajoutent tout seuls.
      const res = await fetchFn(SOFIA, { method: "POST", body: q.form, headers: { "user-agent": "notam-relay/1.0", "accept-language": "fr" }, signal: AbortSignal.timeout(NOTAM_TIMEOUT_MS) });
      // 400 = un code inconnu fait refuser tout le lot : l'app redemande alors en plus petits lots.
      if (res.status === 400) return json('{"error":"demande refusée par SOFIA"}', 422);
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const body = await res.arrayBuffer();
      if (!/id="Message">\s*\{/.test(new TextDecoder().decode(body.slice(0, 2000)))) throw new Error("réponse inattendue");
      notams.delete(q.key);
      notams.set(q.key, { at, body });
      if (notams.size > KEPT_NOTAMS) notams.delete(notams.keys().next().value);
      return send(body);
    } catch {
      return have ? send(have.body) : json('{"error":"source indisponible"}', 502);
    }
  }

  return async function handle(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET") return json('{"error":"GET seulement"}', 405);
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === "/notam/fir" || path === "/notam/ad") return notam(path, url);
    if (path !== "/" && path !== "/weather") return json('{"error":"adresse inconnue"}', 404);
    const names = Object.keys(SOURCES);
    const parts = await Promise.all(names.map(part));
    if (parts.every((p) => p === null)) return json('{"error":"source indisponible"}', 502);
    // Assemblage sans relire le JSON : l'offre gratuite limite le calcul à 10 ms ; l'app vérifie le contenu.
    const body = names.map((n, i) => `"${n}":${parts[i] ? `{"fetchedAt":${parts[i].at},"data":${parts[i].text}}` : "null"}`).join(",");
    return json(`{"format":"lim-weather","version":1,"parts":{${body}}}`);
  };
}

const handle = createRelay();
export default { fetch: (request) => handle(request) };
