/**
 * Relais météo (Cloudflare Worker, offre gratuite) : METAR, TAF et SIGMET d'aviationweather.gov, avec l'en-tête CORS que ce site n'envoie pas.
 *
 * - Une seule adresse, sans paramètre : le relais ne peut servir à rien d'autre que cette météo.
 * - Il ne reçoit, ne garde et ne transmet rien sur l'utilisateur (ni position, ni route, ni identifiant).
 * - Chaque partie porte l'heure où elle a VRAIMENT été téléchargée : l'app affiche l'âge exact, même si le relais ressert une copie.
 */
const BASE = "https://aviationweather.gov/api/data";
// Mêmes limites que tools/build-data-pack.mjs (France et abords). Sans « hours » : seulement le dernier METAR de chaque station (la source coupe à 400 lignes).
const BOX = "41,-5.5,51.5,10";
const TAF = `${BASE}/taf?bbox=${BOX}&format=json`;
/**
 * La source ne donne que le dernier TAF émis, souvent une heure avant qu'il commence : pendant cette heure, plus rien ne couvrirait
 * « maintenant ». On demande donc aussi le TAF connu 70 min plus tôt ; l'app choisit celui qui couvre l'heure voulue.
 */
const PREVIOUS_TAF_MS = 70 * 60_000;
/** Adresses de chaque partie : la première est indispensable, les suivantes sont un complément. */
const SOURCES = {
  metar: () => [`${BASE}/metar?bbox=${BOX}&format=json`],
  taf: (nowMs) => [TAF, `${TAF}&date=${new Date(nowMs - PREVIOUS_TAF_MS).toISOString().slice(0, 19)}Z`],
  sigmet: () => [`${BASE}/isigmet?format=json`],
};
/** La source demande de ne pas l'appeler trop souvent : une copie de moins de 5 min est resservie. */
export const FRESH_MS = 5 * 60_000;
const TIMEOUT_MS = 20_000;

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
      const [main, ...extra] = SOURCES[name](at);
      const texts = await Promise.all([getArray(main), ...extra.map((u) => getArray(u).catch(() => "[]"))]);
      const fresh = { at, text: `[${texts.map((t) => t.slice(1, -1).trim()).filter(Boolean).join(",")}]` };
      kept.set(name, fresh);
      return fresh;
    } catch {
      return have ?? null; // ancienne copie, avec sa vraie date
    }
  }

  return async function handle(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET") return json('{"error":"GET seulement"}', 405);
    const path = new URL(request.url).pathname;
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
