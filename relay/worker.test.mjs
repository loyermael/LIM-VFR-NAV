import assert from "node:assert/strict";
import { test } from "node:test";
import { createRelay, FRESH_MS, MAX_FIELDS, NOTAM_FRESH_MS } from "./worker.js";

const req = (path = "/", method = "GET") => new Request(`https://relais.test${path}`, { method });
const ES = (u) => u.includes("LEMD");
const LOT2 = (u) => u.includes("LFPG"); // second lot de la France
const setup = () => {
  const s = { t: 1_000_000, calls: [], answer: () => new Response('[{"a":1}]') };
  s.handle = createRelay({ now: () => s.t, fetchFn: async (u) => { s.calls.push(u); return s.answer(u); } });
  return s;
};

test("assemble les trois parties avec CORS et l'heure de téléchargement", async () => {
  const s = setup();
  const r = await s.handle(req());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  const j = await r.json();
  assert.deepEqual(j.parts.metar, { fetchedAt: 1_000_000, data: [{ a: 1 }, { a: 1 }, { a: 1 }] }); // France en deux lots, puis Espagne
  assert.deepEqual(Object.keys(j.parts), ["metar", "taf", "sigmet"]);
  assert.ok(s.calls.every((u) => u.startsWith("https://aviationweather.gov/api/data/")));
});

test("ne rappelle pas la source avant 5 min, puis la rappelle", async () => {
  const s = setup();
  await s.handle(req());
  s.t += FRESH_MS - 1;
  const j = await (await s.handle(req())).json();
  assert.equal(s.calls.length, 10);
  assert.equal(j.parts.taf.fetchedAt, 1_000_000);
  s.t += 1;
  await s.handle(req());
  assert.equal(s.calls.length, 20);
});

test("source en panne : ancienne copie avec sa vraie date", async () => {
  const s = setup();
  await s.handle(req());
  s.t += 3_600_000;
  s.answer = () => { throw new Error("réseau"); };
  const j = await (await s.handle(req())).json();
  assert.equal(j.parts.metar.fetchedAt, 1_000_000);
});

test("une partie en panne n'empêche pas les autres ; HTML et 204 refusés", async () => {
  const s = setup();
  s.answer = (u) => (u.includes("/taf") ? new Response("<html>erreur</html>") : u.includes("isigmet") ? new Response(null, { status: 204 }) : new Response("[]"));
  const j = await (await s.handle(req())).json();
  assert.equal(j.parts.taf, null);
  assert.equal(j.parts.sigmet, null);
  assert.deepEqual(j.parts.metar.data, []);
  s.t += FRESH_MS;
  s.answer = () => new Response("", { status: 500 });
  const t = setup();
  t.answer = s.answer;
  assert.equal((await t.handle(req())).status, 502);
});

test("rien d'autre que la météo : méthode et adresse", async () => {
  const s = setup();
  assert.equal((await s.handle(req("/?url=https://exemple.fr"))).status, 200);
  assert.ok(s.calls.every((u) => !u.includes("exemple")));
  assert.equal((await s.handle(req("/autre"))).status, 404);
  assert.equal((await s.handle(req("/", "POST"))).status, 405);
  assert.equal((await s.handle(req("/", "OPTIONS"))).status, 204);
});

test("le TAF précédent complète le dernier ; son absence ne bloque rien", async () => {
  const s = setup();
  s.t = Date.parse("2026-12-20T11:40:00Z");
  s.answer = (u) => new Response(ES(u) || LOT2(u) ? "[]" : u.includes("date=2026-12-20T10:30:00Z") ? '[{"n":"avant"}]' : '[{"n":"dernier"}]');
  assert.deepEqual((await (await s.handle(req())).json()).parts.taf.data, [{ n: "dernier" }, { n: "avant" }]);
  s.t += FRESH_MS;
  s.answer = (u) => (ES(u) || LOT2(u) ? new Response("[]") : u.includes("date=") ? new Response(null, { status: 500 }) : new Response('[{"n":"dernier"}]'));
  assert.deepEqual((await (await s.handle(req())).json()).parts.taf.data, [{ n: "dernier" }]);
});

const SOFIA_OK = '<td><div id="Message">{&quot;listnotams&quot;:{}}</div></td>';
const notamSetup = () => {
  const s = { t: Date.parse("2026-12-20T15:40:00Z"), calls: [], answer: () => new Response(SOFIA_OK) };
  s.handle = createRelay({ now: () => s.t, fetchFn: async (u, o) => { s.calls.push({ u, form: new URLSearchParams(o.body), headers: o.headers }); return s.answer(); } });
  return s;
};

test("NOTAM des régions : demande fixe, réponse transmise telle quelle, copie de 10 min", async () => {
  const s = notamSetup();
  const r = await s.handle(req("/notam/fir"));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.equal(await r.text(), SOFIA_OK);
  assert.equal(s.calls[0].u, "https://sofia-briefing.aviation-civile.gouv.fr/sofia");
  assert.deepEqual(s.calls[0].form.getAll("fir[]"), ["LFFF", "LFEE", "LFBB", "LFMM", "LFRR"]);
  assert.equal(s.calls[0].headers["accept-language"], "fr");
  assert.equal(s.calls[0].form.get("valid_from"), "2026-12-20T15:40:00Z");
  s.t += NOTAM_FRESH_MS - 1;
  await s.handle(req("/notam/fir"));
  assert.equal(s.calls.length, 1);
  s.t += 1;
  s.answer = () => new Response("panne", { status: 500 });
  assert.equal(await (await s.handle(req("/notam/fir"))).text(), SOFIA_OK);
  assert.equal(s.calls.length, 2);
});

test("NOTAM des terrains : codes français seulement, lot limité, refus signalé", async () => {
  const s = notamSetup();
  assert.equal((await s.handle(req("/notam/ad?c=LFLN,LFHV,LFLN"))).status, 200);
  assert.deepEqual(s.calls[0].form.getAll("aero[]"), ["LFHV", "LFLN"]);
  const many = Array.from({ length: MAX_FIELDS + 1 }, (_, i) => `LF${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}`);
  for (const c of ["", "LSGG", "LFHV,x", "LFHV&c=https://exemple.fr,", many.join()]) {
    const status = (await s.handle(req(`/notam/ad?c=${c}`))).status;
    assert.equal(status, c.startsWith("LFHV&") ? 200 : 400, c);
  }
  s.answer = () => new Response("No aerodromes found.", { status: 400 });
  assert.equal((await s.handle(req("/notam/ad?c=LFZZ"))).status, 422);
});

test("NOTAM : une page d'erreur en 200 n'est jamais gardée", async () => {
  const s = notamSetup();
  s.answer = () => new Response("<html>maintenance</html>");
  assert.equal((await s.handle(req("/notam/fir"))).status, 502);
  s.answer = () => new Response(SOFIA_OK);
  assert.equal((await s.handle(req("/notam/fir"))).status, 200);
});

test("Espagne : ajoutée à la France ; en panne, la France reste servie", async () => {
  const s = setup();
  s.answer = (u) => new Response(LOT2(u) ? "[]" : ES(u) ? '[{"icaoId":"LEMD"}]' : '[{"icaoId":"LFBO"}]');
  assert.deepEqual((await (await s.handle(req())).json()).parts.metar.data.map((x) => x.icaoId), ["LFBO", "LEMD"]);
  s.t += FRESH_MS;
  s.answer = (u) => (ES(u) ? new Response("", { status: 500 }) : LOT2(u) ? new Response("[]") : new Response('[{"icaoId":"LFBO"}]'));
  const j = await (await s.handle(req())).json();
  assert.deepEqual(j.parts.metar.data.map((x) => x.icaoId), ["LFBO"]);
  assert.equal(j.parts.metar.fetchedAt, s.t);
});

test("stations demandées par code, sans oubli ni doublon, par lots", async () => {
  const s = setup();
  await s.handle(req());
  const metars = s.calls.filter((u) => u.includes("/metar?"));
  assert.ok(metars.every((u) => !u.includes("bbox")));
  const lots = metars.map((u) => new URL(u).searchParams.get("ids").split(","));
  assert.ok(lots.every((l) => l.length <= 200));
  const all = lots.flat();
  assert.equal(new Set(all).size, all.length);
  for (const c of ["LFLY", "LFPB", "LFPG", "LFKF", "LEGT", "LEBR", "LEMD", "LEPA"]) assert.ok(all.includes(c), c);
});

test("un lot français en panne : ancienne copie, jamais une liste amputée", async () => {
  const s = setup();
  await s.handle(req());
  s.t += FRESH_MS;
  s.answer = (u) => (u.includes("LFPG") ? new Response("", { status: 500 }) : new Response("[]"));
  assert.equal((await (await s.handle(req())).json()).parts.metar.fetchedAt, 1_000_000);
});
