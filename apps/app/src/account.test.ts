import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountRemote, AccountError, CODE_LIFE_MS, loadPending, requestCode, savePending, submitCode, type Account } from "./account";
import { isSecretKey } from "./backup";
import { t, type Key } from "./i18n";
import { changesToApply, emptyDoc, mergeSync, PREF_KEYS, type LocalChanges, type SyncDoc } from "./syncCore";
import { syncWith } from "./syncEngine";
import { observePrefs, readLocalDoc } from "./syncStore";

vi.mock("./db", async (orig) => ({ ...(await orig<typeof import("./db")>()), tx: async () => [] }));

const NOW = Date.UTC(2026, 11, 21);
const me: Account = { token: "a".repeat(64), id: "moi", email: "moi@exemple.fr" };
const rec = (id: string, ago: number) => ({ id, updatedAt: NOW - ago });
const pref = (ts: number, value: string) => ({ ts, value });

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null });
});

/** Faux serveur : un document et sa version. */
function server(initial: SyncDoc | null = null) {
  const st = { text: initial ? JSON.stringify(initial) : null as string | null, version: initial ? 1 : 0, puts: 0, seen: [] as { url: string; auth: string | null }[], beforePut: null as (() => void) | null };
  const f = (async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers);
    st.seen.push({ url, auth: h.get("authorization") });
    if (init.method === "GET") return st.text === null ? new Response(null, { status: 204 }) : new Response(st.text, { headers: { "x-version": String(st.version) } });
    st.puts++;
    st.beforePut?.();
    st.beforePut = null;
    if (Number(h.get("x-version")) !== st.version) return Response.json({ erreur: "conflit" }, { status: 409 });
    st.text = String(init.body);
    st.version++;
    return Response.json({ version: st.version });
  }) as unknown as typeof fetch;
  return { st, f, doc: () => JSON.parse(st.text ?? "null") as SyncDoc };
}
const device = (doc: SyncDoc) => { const applied: LocalChanges[] = []; return { applied, deps: { readLocal: async () => doc, apply: async (c: LocalChanges) => { applied.push(c); }, now: () => NOW } }; };

describe("synchro par le compte", () => {
  it("premier appareil : envoie ; second : reçoit et ajoute les siens", async () => {
    const s = server();
    await syncWith(accountRemote(me, s.f), { apply: true }, device({ ...emptyDoc(NOW), routes: [rec("r1", 10)] }).deps, "conflit");
    const b = device({ ...emptyDoc(NOW), aircraft: [rec("a1", 5)] });
    const r = await syncWith(accountRemote(me, s.f), { apply: true }, b.deps, "conflit");
    expect(b.applied[0]?.put.routes.map((x) => x.id)).toEqual(["r1"]);
    expect([r.pushed, s.doc().routes.length, s.doc().aircraft.length]).toEqual([true, 1, 1]);
    expect(s.st.seen.every((x) => x.auth === `Bearer ${me.token}` && x.url.endsWith("/document"))).toBe(true);
  });
  it("un autre appareil écrit au même moment : relit, fusionne, ne perd rien", async () => {
    const s = server(emptyDoc(NOW));
    s.st.beforePut = () => { s.st.text = JSON.stringify({ ...emptyDoc(NOW), routes: [rec("autre", 1)] }); s.st.version++; };
    await syncWith(accountRemote(me, s.f), { apply: false }, device({ ...emptyDoc(NOW), routes: [rec("moi", 2)] }).deps, "conflit");
    expect(s.doc().routes.map((x) => x.id)).toEqual(["autre", "moi"]);
  });
  it("n'envoie rien si rien n'a changé", async () => {
    const d = { ...emptyDoc(NOW), routes: [rec("r1", 1)] };
    const s = server(d);
    expect((await syncWith(accountRemote(me, s.f), { apply: true }, device(d).deps, "conflit")).pushed).toBe(false);
    expect(s.st.puts).toBe(0);
  });
});

describe("réglages d'affichage", () => {
  it("à dates égales, le compte l'emporte et l'appareil s'aligne, sans aller-retour sans fin", () => {
    const local = { ...emptyDoc(NOW), settings: { units: pref(1, "ici") } }, remote = { ...emptyDoc(NOW), settings: { units: pref(1, "compte") } };
    const m = mergeSync(local, remote, NOW);
    expect(m.settings.units?.value).toBe("compte");
    expect(changesToApply(local, m).settings.units?.value).toBe("compte");
    expect(changesToApply(m, m).settings).toEqual({});
  });
  it("le changement le plus récent l'emporte", () => {
    expect(mergeSync({ ...emptyDoc(NOW), settings: { theme: pref(50, "night") } }, { ...emptyDoc(NOW), settings: { theme: pref(40, "day") } }, NOW).settings.theme?.value).toBe("night");
  });
  it("date un réglage quand il change, même s'il n'existait pas au départ", async () => {
    localStorage.setItem("lim.theme.v1", "day");
    expect(observePrefs(NOW)).toBe(false);
    expect((await readLocalDoc(NOW)).settings).toEqual({ theme: pref(1, "day") });
    localStorage.setItem("lim.theme.v1", "night");
    localStorage.setItem("lim.barSet.v1", "1");
    expect(observePrefs(NOW + 5)).toBe(true);
    expect((await readLocalDoc(NOW + 9)).settings).toEqual({ theme: pref(NOW + 5, "night"), barSet: pref(NOW + 5, "1") });
    expect(observePrefs(NOW + 10)).toBe(false);
  });
  it("ne prend jamais la clé NOTAM, le QNH, la référence GPS ni l'avertissement", async () => {
    for (const k of ["lim.notam.apiKey", "lim.altitude.v1", "lim.gpsAltitudeRef.v1", "lim.warning.hidden.v1", "lim.link.v1"]) localStorage.setItem(k, "SECRET");
    for (const k of ["lim.theme.v1", "lim.perf.v1"]) localStorage.setItem(k, "ok");
    const text = JSON.stringify(await readLocalDoc(NOW));
    expect(text).not.toContain("SECRET");
    expect(isSecretKey("lim.notam.apiKey")).toBe(true);
    expect(PREF_KEYS.length).toBe(11);
  });
});

describe("connexion", () => {
  it("demande puis saisie du code, espaces ignorés", async () => {
    const bodies: string[] = [];
    const f = (async (u: string, i: RequestInit) => { bodies.push(String(i.body)); return Response.json(u.endsWith("/code") ? { demande: "d1" } : { jeton: "j", compte: "c", email: "moi@exemple.fr" }); }) as unknown as typeof fetch;
    const p = await requestCode(" Moi@Exemple.fr ", "fr", f, NOW);
    expect(await submitCode(p, "123 456", f)).toEqual({ token: "j", id: "c", email: "moi@exemple.fr" });
    expect(JSON.parse(bodies[1] ?? "")).toEqual({ demande: "d1", code: "123456" });
  });
  it("la demande survit à la fermeture de l'appli, dix minutes au plus", () => {
    savePending({ email: "a", request: "d", at: NOW });
    expect(loadPending(NOW + CODE_LIFE_MS - 1)?.request).toBe("d");
    expect(loadPending(NOW + CODE_LIFE_MS)).toBeNull();
  });
  it("chaque erreur du serveur a un texte dans les deux langues", async () => {
    for (const erreur of ["email_invalide", "trop_de_demandes", "service_sature", "envoi_impossible", "code_faux", "code_perime", "non_connecte", "trop_gros", "inconnue"]) {
      const f = (async () => Response.json({ erreur }, { status: 400 })) as unknown as typeof fetch;
      const e = await requestCode("a@b.fr", "fr", f).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(AccountError);
      const key = (e as Error).message as Key;
      for (const lang of ["fr", "en"] as const) expect(t(lang, key)).toBeTruthy();
      expect(t("fr", key)).not.toBe(t("en", key));
      expect(t("fr", key)).not.toBe(key);
    }
  });
});
