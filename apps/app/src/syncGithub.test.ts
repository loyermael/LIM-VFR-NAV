import { describe, expect, it } from "vitest";
import { emptyDoc, type LocalChanges, type SyncDoc } from "./syncCore";
import { checkRepo, fromBase64, normalizeRepo, syncNow, toBase64, type GhConfig } from "./syncGithub";

const NOW = Date.UTC(2026, 11, 20);
const cfg: GhConfig = { repo: "moi/sync", token: "jeton-de-test", path: "lim.json" };
const rec = (id: string, ago: number, name = id) => ({ id, updatedAt: NOW - ago, name }) as never;

/** Faux GitHub en mémoire : un fichier avec un sha, conflit si le sha envoyé n'est plus le bon. */
function fakeGithub(initial: SyncDoc | null, opts: { isPrivate?: boolean; beforePut?: (() => void) | undefined } = {}) {
  const st = { text: initial ? JSON.stringify(initial) : null as string | null, rev: 1, puts: 0, urls: [] as string[] };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const f = (async (url: string, init?: RequestInit) => {
    st.urls.push(url);
    if (!url.includes("/contents/")) return json(200, { private: opts.isPrivate ?? true, permissions: { push: true } });
    if (init?.method === "PUT") {
      st.puts++;
      opts.beforePut?.();
      opts.beforePut = undefined;
      const b = JSON.parse(String(init.body)) as { content: string; sha?: string };
      if (st.text !== null && b.sha !== `sha${st.rev}`) return json(409, {});
      st.text = fromBase64(b.content);
      st.rev++;
      return json(200, {});
    }
    return st.text === null ? json(404, {}) : json(200, { content: toBase64(st.text), encoding: "base64", sha: `sha${st.rev}` });
  }) as unknown as typeof fetch;
  return { st, f, doc: () => JSON.parse(st.text ?? "null") as SyncDoc };
}

/** Faux appareil en mémoire. */
function device(doc: SyncDoc) {
  const applied: LocalChanges[] = [];
  return { applied, deps: (f: typeof fetch) => ({ readLocal: async () => doc, apply: async (c: LocalChanges) => { applied.push(c); }, now: () => NOW, fetchFn: f }) };
}

describe("base64 UTF-8", () => {
  it("aller-retour avec accents, flèches et retours à la ligne de GitHub", () => {
    const s = "Évasion → Mâcon « été » 🛩";
    expect(fromBase64(toBase64(s))).toBe(s);
    expect(fromBase64(toBase64(s).replace(/(.{10})/g, "$1\n"))).toBe(s);
  });
});

describe("dépôt", () => {
  it("accepte « compte/depot » ou l'adresse complète, refuse le reste", () => {
    expect(normalizeRepo(" moi/sync ")).toBe("moi/sync");
    expect(normalizeRepo("https://github.com/moi/sync.git")).toBe("moi/sync");
    expect(normalizeRepo("https://github.com/moi/sync/")).toBe("moi/sync");
    expect(normalizeRepo("sync")).toBeNull();
    expect(normalizeRepo("https://exemple.com/moi/sync")).toBeNull();
  });
  it("refuse un dépôt public", async () => {
    await expect(checkRepo(cfg, fakeGithub(null, { isPrivate: false }).f)).rejects.toThrow(/public/);
    await expect(checkRepo(cfg, fakeGithub(null).f)).resolves.toBeUndefined();
  });
  it("n'appelle que api.github.com", async () => {
    const g = fakeGithub(null);
    await checkRepo(cfg, g.f);
    await syncNow(cfg, { apply: true }, device(emptyDoc(NOW)).deps(g.f));
    expect(g.st.urls.every((u) => u.startsWith("https://api.github.com/repos/moi/sync"))).toBe(true);
  });
});

describe("synchronisation", () => {
  it("premier appareil : crée le fichier, enregistrements complets", async () => {
    const g = fakeGithub(null);
    const d = device({ ...emptyDoc(NOW), routes: [rec("a", 100, "LFHV LFLM")] });
    const r = await syncNow(cfg, { apply: true }, d.deps(g.f));
    expect(r).toMatchObject({ pushed: true, applied: false });
    expect(g.doc().routes[0]).toMatchObject({ id: "a", name: "LFHV LFLM" });
  });
  it("second appareil : reçoit ce qui lui manque et envoie ce qu'il a", async () => {
    const g = fakeGithub({ ...emptyDoc(NOW), routes: [rec("a", 100)] });
    const d = device({ ...emptyDoc(NOW), aircraft: [rec("x", 50)] });
    const r = await syncNow(cfg, { apply: true }, d.deps(g.f));
    expect(r).toMatchObject({ pushed: true, applied: true });
    expect(d.applied[0]!.put.routes.map((x) => x.id)).toEqual(["a"]);
    expect(g.doc().aircraft.map((x) => x.id)).toEqual(["x"]);
  });
  it("déjà à jour : n'envoie rien et ne change rien", async () => {
    const same = { ...emptyDoc(NOW), routes: [rec("a", 100)] };
    const g = fakeGithub(same);
    const d = device(same);
    expect(await syncNow(cfg, { apply: true }, d.deps(g.f))).toMatchObject({ pushed: false, applied: false });
    expect(g.st.puts).toBe(0);
  });
  it("apply: false n'écrit jamais sur l'appareil, mais ne perd pas la version distante", async () => {
    const g = fakeGithub({ ...emptyDoc(NOW), routes: [rec("a", 100)] });
    const d = device({ ...emptyDoc(NOW), routes: [rec("b", 50)] });
    expect(await syncNow(cfg, { apply: false }, d.deps(g.f))).toMatchObject({ pushed: true, applied: false });
    expect(d.applied).toEqual([]);
    expect(g.doc().routes.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("conflit (un autre appareil a écrit entre-temps) : relit, refusionne, rien n'est perdu", async () => {
    const g: ReturnType<typeof fakeGithub> = fakeGithub({ ...emptyDoc(NOW), routes: [rec("a", 100)] }, {
      beforePut: () => { g.st.text = JSON.stringify({ ...emptyDoc(NOW), routes: [rec("a", 100), rec("c", 10)] }); g.st.rev++; },
    });
    const d = device({ ...emptyDoc(NOW), routes: [rec("b", 50)] });
    await syncNow(cfg, { apply: true }, d.deps(g.f));
    expect(g.st.puts).toBe(2);
    expect(g.doc().routes.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
  it("erreurs lisibles : jeton refusé, réseau coupé", async () => {
    const refused = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    const offline = (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
    await expect(syncNow(cfg, { apply: true }, device(emptyDoc(NOW)).deps(refused))).rejects.toThrow(/Jeton refusé/);
    await expect(syncNow(cfg, { apply: true }, device(emptyDoc(NOW)).deps(offline))).rejects.toThrow(/Réseau indisponible/);
  });
});
