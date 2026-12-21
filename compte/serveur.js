/**
 * Comptes de L!M VFR Nav : e-mail + code à 6 chiffres, puis un document de synchronisation par compte (Cloudflare Worker + D1).
 *   POST   /code      {email, langue}  -> {demande}            envoie un code
 *   POST   /connexion {demande, code}  -> {jeton, compte, email}
 *   GET    /document                   -> contenu + X-Version  (204 : rien encore)
 *   PUT    /document  (X-Version : version lue, 0 si aucune)   409 si un autre appareil a écrit entre-temps
 *   POST   /deconnexion {tous}         ferme cet appareil, ou tous les appareils
 *   DELETE /compte                     efface le compte et toutes ses données
 * Le compte vient TOUJOURS du jeton, jamais d'un identifiant envoyé par l'appli : un compte ne peut pas en désigner un autre.
 * Jetons et codes ne sont gardés que sous forme d'empreinte ; adresses IP seulement en empreinte du jour, pour limiter les abus.
 */
const MIN = 60_000, HEURE = 60 * MIN, JOUR = 24 * HEURE;
export const CODE_MS = 10 * MIN, SESSION_MS = 365 * JOUR, MAX_ESSAIS = 5, MAX_OCTETS = 900_000;
export const LIMITES = { codesParEmail: 5, codesParIp: 10, codesParJour: 90, connexionsParIp: 30, ecrituresParHeure: 400 };
const ORIGINES = ["https://nav.lim-technologies.fr", "https://loyermael.github.io", "https://localhost"];

const EMAIL = /^[^\s@,;:<>()[\]"\\]{1,64}@[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?\.[a-z]{2,}$/;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const hache = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const alea = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));

/** Six chiffres équiprobables (tirages au-delà du dernier multiple d'un million rejetés). */
export function tirerCode() {
  const max = Math.floor(2 ** 32 / 1e6) * 1e6;
  for (;;) { const n = crypto.getRandomValues(new Uint32Array(1))[0]; if (n < max) return String(n % 1e6).padStart(6, "0"); }
}

class Refus extends Error { constructor(statut, code) { super(code); this.statut = statut; this.code = code; } }

async function lireJson(req) {
  if (Number(req.headers.get("content-length") ?? 0) > 2000) throw new Refus(413, "trop_gros");
  const texte = await req.text();
  if (texte.length > 2000) throw new Refus(413, "trop_gros");
  try { const o = JSON.parse(texte); if (typeof o === "object" && o !== null) return o; } catch { /* refus commun */ }
  throw new Refus(400, "requete_invalide");
}

/** Compte un passage de plus, en une seule écriture ; refuse au-delà de `max` sur la durée. */
async function limiter(db, cle, max, duree, now, code = "trop_de_demandes") {
  const r = await db.prepare("INSERT INTO limites (cle, n, fin) VALUES (?, 1, ?) ON CONFLICT (cle) DO UPDATE SET n = CASE WHEN limites.fin <= ? THEN 1 ELSE limites.n + 1 END, fin = CASE WHEN limites.fin <= ? THEN excluded.fin ELSE limites.fin END RETURNING n")
    .bind(cle, now + duree, now, now).first();
  if (r.n > max) throw new Refus(429, code);
}

async function cleIp(req, now) {
  const ip = req.headers.get("cf-connecting-ip") ?? "inconnue";
  const reseau = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip; // un abonné IPv6 dispose de tout un /64
  return hache(`${Math.floor(now / JOUR)}|${reseau}`);
}

const TEXTES = {
  fr: { sujet: (c) => `${c} : ton code L!M VFR Nav`, corps: (c) => `Ton code de connexion à L!M VFR Nav :\n\n${c}\n\nIl est valable 10 minutes. Ne le donne à personne.\nSi tu n'as rien demandé, ignore ce message : personne ne peut se connecter sans ce code.` },
  en: { sujet: (c) => `${c}: your L!M VFR Nav code`, corps: (c) => `Your L!M VFR Nav sign-in code:\n\n${c}\n\nIt is valid for 10 minutes. Do not share it with anyone.\nIf you did not ask for it, ignore this message: nobody can sign in without this code.` },
};

async function envoyer(env, fetchFn, email, code, langue) {
  const t = TEXTES[langue === "en" ? "en" : "fr"];
  let ok = false;
  try {
    const r = await fetchFn(env.ENVOI_URL ?? "https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.EXPEDITEUR, to: [email], subject: t.sujet(code), text: t.corps(code) }),
      signal: AbortSignal.timeout(10_000),
    });
    ok = r.ok;
  } catch { /* traité comme un échec */ }
  if (!ok) throw new Refus(502, "envoi_impossible");
}

export function createServeur({ now = () => Date.now(), fetchFn = (...a) => fetch(...a) } = {}) {
  async function session(req, db) {
    const jeton = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("authorization") ?? "")?.[1];
    if (!jeton) throw new Refus(401, "non_connecte");
    const empreinte = await hache(jeton), t = now();
    const s = await db.prepare("SELECT compte, vue FROM sessions WHERE empreinte = ? AND vue > ?").bind(empreinte, t - SESSION_MS).first();
    if (!s) throw new Refus(401, "non_connecte");
    if (t - s.vue > JOUR) await db.prepare("UPDATE sessions SET vue = ? WHERE empreinte = ?").bind(t, empreinte).run();
    return { empreinte, compte: s.compte };
  }

  const routes = {
    async "POST /code"(req, env) {
      const { email: brut, langue } = await lireJson(req), db = env.DB, t = now();
      const email = typeof brut === "string" ? brut.trim().toLowerCase() : "";
      if (email.length > 254 || !EMAIL.test(email)) throw new Refus(400, "email_invalide");
      await limiter(db, `ip:${await cleIp(req, t)}`, LIMITES.codesParIp, HEURE, t);
      await limiter(db, `email:${await hache(email)}`, LIMITES.codesParEmail, HEURE, t);
      await limiter(db, "total", LIMITES.codesParJour, JOUR, t, "service_sature");
      const demande = alea(), code = tirerCode();
      await db.batch([
        db.prepare("DELETE FROM codes WHERE fin <= ?").bind(t),
        db.prepare("DELETE FROM limites WHERE fin <= ?").bind(t),
        db.prepare("DELETE FROM sessions WHERE vue <= ?").bind(t - SESSION_MS),
        db.prepare("INSERT INTO codes (demande, email, empreinte, fin) VALUES (?, ?, ?, ?)").bind(demande, email, await hache(`${demande}|${code}`), t + CODE_MS),
      ]);
      try { await envoyer(env, fetchFn, email, code, langue); } catch (e) { await db.prepare("DELETE FROM codes WHERE demande = ?").bind(demande).run(); throw e; }
      return Response.json({ demande });
    },

    async "POST /connexion"(req, env) {
      const { demande, code } = await lireJson(req), db = env.DB, t = now();
      if (typeof demande !== "string" || !/^[0-9a-f]{64}$/.test(demande) || typeof code !== "string" || !/^\d{6}$/.test(code)) throw new Refus(400, "code_faux");
      await limiter(db, `cx:${await cleIp(req, t)}`, LIMITES.connexionsParIp, HEURE, t);
      // L'essai est compté AVANT la comparaison, en une seule écriture : des essais simultanés ne passent pas au travers.
      const c = await db.prepare("UPDATE codes SET essais = essais + 1 WHERE demande = ? AND fin > ? AND essais < ? RETURNING empreinte").bind(demande, t, MAX_ESSAIS).first();
      if (!c) throw new Refus(400, "code_perime");
      const empreinte = await hache(`${demande}|${code}`);
      if (c.empreinte !== empreinte) throw new Refus(400, "code_faux");
      const pris = await db.prepare("DELETE FROM codes WHERE demande = ? AND empreinte = ? RETURNING email").bind(demande, empreinte).first();
      if (!pris) throw new Refus(400, "code_perime"); // déjà utilisé au même instant
      const compte = await db.prepare("INSERT INTO comptes (id, email, cree) VALUES (?, ?, ?) ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id").bind(alea(16), pris.email, t).first();
      const jeton = alea();
      await db.prepare("INSERT INTO sessions (empreinte, compte, vue) VALUES (?, ?, ?)").bind(await hache(jeton), compte.id, t).run();
      return Response.json({ jeton, compte: compte.id, email: pris.email });
    },

    async "GET /document"(req, env) {
      const { compte } = await session(req, env.DB);
      const d = await env.DB.prepare("SELECT version, contenu FROM documents WHERE compte = ?").bind(compte).first();
      return d ? new Response(d.contenu, { headers: { "content-type": "application/json", "x-version": String(d.version) } }) : new Response(null, { status: 204, headers: { "x-version": "0" } });
    },

    async "PUT /document"(req, env) {
      const { compte } = await session(req, env.DB), db = env.DB;
      const version = req.headers.get("x-version") ?? "";
      if (!/^\d{1,12}$/.test(version)) throw new Refus(400, "requete_invalide");
      if (Number(req.headers.get("content-length") ?? 0) > MAX_OCTETS) throw new Refus(413, "trop_gros");
      const octets = await req.arrayBuffer();
      if (octets.byteLength > MAX_OCTETS) throw new Refus(413, "trop_gros");
      const contenu = new TextDecoder().decode(octets);
      if (!contenu.startsWith("{") || !contenu.endsWith("}")) throw new Refus(400, "requete_invalide");
      await limiter(db, `ecr:${compte}`, LIMITES.ecrituresParHeure, HEURE, now());
      const v = Number(version);
      const r = v === 0
        ? await db.prepare("INSERT INTO documents (compte, version, contenu) SELECT id, 1, ? FROM comptes WHERE id = ? ON CONFLICT (compte) DO NOTHING RETURNING version").bind(contenu, compte).first()
        : await db.prepare("UPDATE documents SET contenu = ?, version = version + 1 WHERE compte = ? AND version = ? RETURNING version").bind(contenu, compte, v).first();
      if (!r) throw new Refus(409, "conflit");
      return Response.json({ version: r.version }, { headers: { "x-version": String(r.version) } });
    },

    async "POST /deconnexion"(req, env) {
      const s = await session(req, env.DB), { tous } = await lireJson(req);
      await (tous === true ? env.DB.prepare("DELETE FROM sessions WHERE compte = ?").bind(s.compte) : env.DB.prepare("DELETE FROM sessions WHERE empreinte = ?").bind(s.empreinte)).run();
      return Response.json({ ok: true });
    },

    async "DELETE /compte"(req, env) {
      const { compte } = await session(req, env.DB), db = env.DB;
      await db.batch([
        db.prepare("DELETE FROM codes WHERE email = (SELECT email FROM comptes WHERE id = ?)").bind(compte),
        db.prepare("DELETE FROM documents WHERE compte = ?").bind(compte),
        db.prepare("DELETE FROM sessions WHERE compte = ?").bind(compte),
        db.prepare("DELETE FROM limites WHERE cle = ?").bind(`ecr:${compte}`),
        db.prepare("DELETE FROM comptes WHERE id = ?").bind(compte),
      ]);
      return Response.json({ ok: true });
    },
  };

  return async function serveur(req, env) {
    const origine = req.headers.get("origin");
    const permise = origine !== null && (ORIGINES.includes(origine) || (env.ORIGINE_ESSAI !== undefined && origine === env.ORIGINE_ESSAI));
    let res;
    if (origine !== null && !permise) res = Response.json({ erreur: "origine_refusee" }, { status: 403 });
    else if (req.method === "OPTIONS") res = new Response(null, { status: 204, headers: { "access-control-allow-methods": "GET, POST, PUT, DELETE", "access-control-allow-headers": "authorization, content-type, x-version", "access-control-max-age": "86400" } });
    else {
      const route = routes[`${req.method} ${new URL(req.url).pathname}`];
      try { res = route ? await route(req, env) : Response.json({ erreur: "introuvable" }, { status: 404 }); }
      catch (e) { res = e instanceof Refus ? Response.json({ erreur: e.code }, { status: e.statut }) : Response.json({ erreur: "panne" }, { status: 500 }); }
    }
    const h = new Headers(res.headers);
    if (permise) { h.set("access-control-allow-origin", origine); h.set("access-control-expose-headers", "x-version"); }
    h.set("vary", "origin");
    h.set("cache-control", "no-store");
    h.set("x-content-type-options", "nosniff");
    return new Response(res.body, { status: res.status, headers: h });
  };
}
