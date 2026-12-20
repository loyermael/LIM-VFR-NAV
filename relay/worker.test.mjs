import assert from "node:assert/strict";
import { test } from "node:test";
import { createRelay, FRESH_MS } from "./worker.js";

const req = (path = "/", method = "GET") => new Request(`https://relais.test${path}`, { method });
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
  assert.deepEqual(j.parts.metar, { fetchedAt: 1_000_000, data: [{ a: 1 }] });
  assert.deepEqual(Object.keys(j.parts), ["metar", "taf", "sigmet"]);
  assert.ok(s.calls.every((u) => u.startsWith("https://aviationweather.gov/api/data/")));
});

test("ne rappelle pas la source avant 5 min, puis la rappelle", async () => {
  const s = setup();
  await s.handle(req());
  s.t += FRESH_MS - 1;
  const j = await (await s.handle(req())).json();
  assert.equal(s.calls.length, 4);
  assert.equal(j.parts.taf.fetchedAt, 1_000_000);
  s.t += 1;
  await s.handle(req());
  assert.equal(s.calls.length, 8);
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
  s.answer = (u) => new Response(u.includes("date=2026-12-20T10:30:00Z") ? '[{"n":"avant"}]' : '[{"n":"dernier"}]');
  assert.deepEqual((await (await s.handle(req())).json()).parts.taf.data, [{ n: "dernier" }, { n: "avant" }]);
  s.t += FRESH_MS;
  s.answer = (u) => (u.includes("date=") ? new Response(null, { status: 500 }) : new Response('[{"n":"dernier"}]'));
  assert.deepEqual((await (await s.handle(req())).json()).parts.taf.data, [{ n: "dernier" }]);
});
