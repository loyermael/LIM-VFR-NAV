import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { CODE_MS, createServeur, LIMITES, MAX_ESSAIS, MAX_OCTETS, SESSION_MS, tirerCode } from "./serveur.js";

/** D1 en mémoire : le vrai moteur SQLite derrière la même interface. */
function fauxD1() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(readFileSync(new URL("./migrations/0001_comptes.sql", import.meta.url), "utf8"));
  const prepare = (q) => { let v = []; const s = { bind: (...a) => { v = a; return s; }, first: async () => sql.prepare(q).get(...v) ?? null, run: async () => sql.prepare(q).run(...v) }; return s; };
  return { sql, DB: { prepare, batch: async (l) => { sql.exec("BEGIN"); try { for (const s of l) await s.run(); sql.exec("COMMIT"); } catch (e) { sql.exec("ROLLBACK"); throw e; } } } };
}

function setup() {
  const s = { t: 1_800_000_000_000, mails: [], ip: "192.0.2.1", panne: false };
  const { sql, DB } = fauxD1();
  s.sql = sql;
  const env = { DB, RESEND_API_KEY: "cle-test", EXPEDITEUR: "Essai <a@b.fr>" };
  const f = createServeur({ now: () => s.t, fetchFn: async (u, i) => { s.mails.push({ u, ...JSON.parse(i.body) }); return new Response("{}", { status: s.panne ? 500 : 200 }); } });
  s.appel = async (method, path, { jeton, corps, version, origine = "https://nav.lim-technologies.fr" } = {}) => {
    const r = await f(new Request(`https://c.test${path}`, { method, headers: { ...(origine ? { origin: origine } : {}), "cf-connecting-ip": s.ip, ...(jeton ? { authorization: `Bearer ${jeton}` } : {}), ...(version !== undefined ? { "x-version": String(version) } : {}) }, ...(corps !== undefined ? { body: typeof corps === "string" ? corps : JSON.stringify(corps) } : {}) }), env);
    const texte = await r.text();
    let j = null; try { j = JSON.parse(texte); } catch { /* vide */ }
    return { statut: r.status, j, texte, h: r.headers };
  };
  s.code = () => /\n(\d{6})\n/.exec(s.mails.at(-1).text)[1];
  s.demander = async (email) => (await s.appel("POST", "/code", { corps: { email } })).j.demande;
  s.entrer = async (email) => { const demande = await s.demander(email); return (await s.appel("POST", "/connexion", { corps: { demande, code: s.code() } })).j; };
  return s;
}
const faux = (c) => (c === "000000" ? "111111" : "000000");

test("connexion : même compte pour la même adresse, casse et espaces ignorés", async () => {
  const s = setup();
  const a = await s.entrer("Pilote@Exemple.fr "), b = await s.entrer("pilote@exemple.fr");
  assert.equal(a.compte, b.compte);
  assert.notEqual(a.jeton, b.jeton);
  assert.equal(a.email, "pilote@exemple.fr");
  assert.deepEqual(s.mails[0].to, ["pilote@exemple.fr"]);
});

test("un compte ne voit, n'écrase et n'efface jamais les données d'un autre", async () => {
  const s = setup();
  const a = await s.entrer("a@exemple.fr"), b = await s.entrer("b@exemple.fr");
  await s.appel("PUT", "/document", { jeton: a.jeton, version: 0, corps: { secret: "A" } });
  assert.equal((await s.appel("GET", "/document", { jeton: b.jeton })).statut, 204);
  assert.equal((await s.appel("GET", `/document?compte=${a.compte}`, { jeton: b.jeton })).statut, 204);
  assert.equal((await s.appel("PUT", "/document", { jeton: b.jeton, version: 1, corps: { x: "B" } })).statut, 409);
  assert.equal((await s.appel("PUT", "/document", { jeton: b.jeton, version: 0, corps: { x: "B", compte: a.compte } })).statut, 200);
  await s.appel("DELETE", "/compte", { jeton: b.jeton, corps: { compte: a.compte } });
  await s.appel("POST", "/deconnexion", { jeton: b.jeton, corps: { tous: true } });
  assert.deepEqual((await s.appel("GET", "/document", { jeton: a.jeton })).j, { secret: "A" });
});

test("sans jeton, jeton faux ou compte passé comme jeton : refus partout", async () => {
  const s = setup();
  const a = await s.entrer("a@exemple.fr");
  const vole = s.sql.prepare("SELECT empreinte FROM sessions").get().empreinte;
  for (const jeton of [undefined, "0".repeat(64), a.compte, vole, `${a.jeton}0`, "' OR 1=1 --"])
    for (const [m, p] of [["GET", "/document"], ["PUT", "/document"], ["POST", "/deconnexion"], ["DELETE", "/compte"]])
      assert.equal((await s.appel(m, p, { jeton, version: 0, ...(m === "GET" ? {} : { corps: {} }) })).statut, 401, `${m} ${p} ${jeton}`);
});

test("code : essais limités, y compris simultanés, et bon code refusé ensuite", async () => {
  const s = setup();
  const demande = await s.demander("a@exemple.fr"), bon = s.code();
  const r = await Promise.all(Array.from({ length: 12 }, () => s.appel("POST", "/connexion", { corps: { demande, code: faux(bon) } })));
  assert.equal(r.filter((x) => x.j.erreur === "code_faux").length, MAX_ESSAIS);
  assert.equal((await s.appel("POST", "/connexion", { corps: { demande, code: bon } })).j.erreur, "code_perime");
});

test("code : usage unique, 10 minutes, lié à sa demande", async () => {
  const s = setup();
  const d1 = await s.demander("a@exemple.fr"), c1 = s.code();
  const d2 = await s.demander("b@exemple.fr"), c2 = s.code();
  if (c1 !== c2) assert.equal((await s.appel("POST", "/connexion", { corps: { demande: d1, code: c2 } })).statut, 400);
  const deux = await Promise.all([1, 2].map(() => s.appel("POST", "/connexion", { corps: { demande: d1, code: c1 } })));
  assert.deepEqual(deux.map((x) => x.statut).sort(), [200, 400]);
  s.t += CODE_MS;
  assert.equal((await s.appel("POST", "/connexion", { corps: { demande: d2, code: c2 } })).j.erreur, "code_perime");
});

test("rien de secret en clair dans la base", async () => {
  const s = setup();
  const demande = await s.demander("a@exemple.fr"), code = s.code();
  assert.ok(!JSON.stringify(s.sql.prepare("SELECT * FROM codes").all()).includes(`"${code}"`));
  const { jeton } = (await s.appel("POST", "/connexion", { corps: { demande, code } })).j;
  const tout = ["comptes", "codes", "sessions", "limites"].map((t) => JSON.stringify(s.sql.prepare(`SELECT * FROM ${t}`).all())).join();
  assert.ok(!tout.includes(jeton) && !tout.includes(s.ip));
});

test("limites d'envoi : par adresse, par connexion et par jour, puis reprise", async () => {
  const s = setup();
  for (let i = 0; i < LIMITES.codesParEmail; i++) assert.ok(await s.demander("a@exemple.fr"));
  assert.equal((await s.appel("POST", "/code", { corps: { email: "a@exemple.fr" } })).statut, 429);
  s.t += 3_600_000;
  assert.ok(await s.demander("a@exemple.fr"));
  s.ip = "192.0.2.2";
  for (let i = 0; i < LIMITES.codesParIp; i++) await s.demander(`p${i}@exemple.fr`);
  assert.equal((await s.appel("POST", "/code", { corps: { email: "x@exemple.fr" } })).statut, 429);
  for (let i = 0; i < 100; i++) { s.ip = `198.51.100.${i}`; await s.appel("POST", "/code", { corps: { email: `q${i}@exemple.fr` } }); }
  assert.equal(s.mails.length, LIMITES.codesParJour);
  assert.equal((await s.appel("POST", "/code", { corps: { email: "z@exemple.fr" } })).j.erreur, "service_sature");
});

test("adresses refusées, envoi en panne annoncé", async () => {
  const s = setup();
  for (const email of ["", "a", "a@b", "a@b.fr,c@d.fr", "a@b.fr\nBcc: x@y.fr", "<a@b.fr>", 12, null, `${"a".repeat(300)}@b.fr`]) assert.equal((await s.appel("POST", "/code", { corps: { email } })).j.erreur, "email_invalide", String(email));
  assert.equal(s.mails.length, 0);
  s.panne = true;
  assert.equal((await s.appel("POST", "/code", { corps: { email: "a@exemple.fr" } })).j.erreur, "envoi_impossible");
  assert.equal(s.sql.prepare("SELECT count(*) n FROM codes").get().n, 0);
});

test("document : conflit si un autre appareil a écrit, une seule écriture gagne", async () => {
  const s = setup();
  const a = await s.entrer("a@exemple.fr"), b = await s.entrer("a@exemple.fr");
  const un = await Promise.all([a, b].map((x) => s.appel("PUT", "/document", { jeton: x.jeton, version: 0, corps: { v: 1 } })));
  assert.deepEqual(un.map((x) => x.statut).sort(), [200, 409]);
  assert.equal((await s.appel("PUT", "/document", { jeton: a.jeton, version: 1, corps: { v: "é→" } })).j.version, 2);
  assert.equal((await s.appel("PUT", "/document", { jeton: b.jeton, version: 1, corps: { v: 3 } })).statut, 409);
  const lu = await s.appel("GET", "/document", { jeton: b.jeton });
  assert.deepEqual([lu.j, lu.h.get("x-version")], [{ v: "é→" }, "2"]);
  assert.equal((await s.appel("PUT", "/document", { jeton: a.jeton, version: 2, corps: `{"x":"${"a".repeat(MAX_OCTETS)}"}` })).statut, 413);
  assert.equal((await s.appel("PUT", "/document", { jeton: a.jeton, corps: {} })).statut, 400);
});

test("déconnexion d'un appareil, de tous, et expiration après un an sans usage", async () => {
  const s = setup();
  const [a, b, c] = [await s.entrer("a@exemple.fr"), await s.entrer("a@exemple.fr"), await s.entrer("a@exemple.fr")];
  const vu = async (x) => (await s.appel("GET", "/document", { jeton: x.jeton })).statut;
  await s.appel("POST", "/deconnexion", { jeton: a.jeton, corps: {} });
  assert.deepEqual([await vu(a), await vu(b)], [401, 204]);
  s.t += SESSION_MS - 1000;
  assert.equal(await vu(b), 204); // utilisé : prolongé
  s.t += 2000;
  assert.deepEqual([await vu(b), await vu(c)], [204, 401]);
  await s.appel("POST", "/deconnexion", { jeton: b.jeton, corps: { tous: true } });
  assert.equal(await vu(b), 401);
});

test("suppression du compte : plus aucune trace, autres appareils déconnectés", async () => {
  const s = setup();
  const a = await s.entrer("a@exemple.fr"), b = await s.entrer("a@exemple.fr");
  await s.appel("PUT", "/document", { jeton: a.jeton, version: 0, corps: { v: 1 } });
  assert.equal((await s.appel("DELETE", "/compte", { jeton: a.jeton })).statut, 200);
  assert.equal((await s.appel("GET", "/document", { jeton: b.jeton })).statut, 401);
  for (const t of ["comptes", "documents", "sessions", "codes"]) assert.equal(s.sql.prepare(`SELECT count(*) n FROM ${t}`).get().n, 0, t);
  const neuf = await s.entrer("a@exemple.fr");
  assert.notEqual(neuf.compte, a.compte);
  assert.equal((await s.appel("GET", "/document", { jeton: neuf.jeton })).statut, 204);
});

test("sites étrangers refusés, réponses jamais gardées en mémoire", async () => {
  const s = setup();
  assert.equal((await s.appel("POST", "/code", { origine: "https://pirate.test", corps: { email: "a@exemple.fr" } })).statut, 403);
  assert.equal(s.mails.length, 0);
  const r = await s.appel("OPTIONS", "/document");
  assert.deepEqual([r.statut, r.h.get("access-control-allow-origin"), r.h.get("cache-control")], [204, "https://nav.lim-technologies.fr", "no-store"]);
  assert.equal((await s.appel("GET", "/constructor")).statut, 404);
});

test("codes tirés : six chiffres, zéros de tête compris", () => {
  const l = Array.from({ length: 5000 }, tirerCode);
  assert.ok(l.every((c) => /^\d{6}$/.test(c)) && l.some((c) => c[0] === "0") && new Set(l).size > 4900);
});
