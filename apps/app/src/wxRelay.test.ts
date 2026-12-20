import { describe, expect, it } from "vitest";
import { onlyNewer, parseRelay, relayUrl } from "./wxRelay";
import type { WxSet } from "./wxData";

const metar = { icaoId: "LFBO", name: "Toulouse", lat: 43.6, lon: 1.4, obsTime: 1_797_746_400, rawOb: "METAR LFBO", visib: "6+", wdir: 200, wspd: 5, clouds: [] };
const wrap = (parts: object) => ({ format: "lim-weather", version: 1, parts });

describe("relais météo", () => {
  it("chaque partie garde sa date de téléchargement", async () => {
    const sets = await parseRelay(wrap({ metar: { fetchedAt: 5_000_000, data: [metar] }, taf: null, sigmet: { fetchedAt: 1, data: [] } }), 9_000_000);
    expect(sets.map((s) => s.id)).toEqual(["metar"]);
    expect(sets[0]!.meta).toMatchObject({ fetchedAtMs: 5_000_000, exactDate: true, count: 1 });
  });
  it("une date dans le futur (horloge décalée) est ramenée à maintenant", async () => {
    expect((await parseRelay(wrap({ metar: { fetchedAt: 9e12, data: [metar] } }), 9_000_000))[0]!.meta.fetchedAtMs).toBe(9_000_000);
  });
  it("réponse inconnue refusée, partie du mauvais type écartée", async () => {
    await expect(parseRelay({ error: "x" }, 0)).rejects.toThrow();
    await expect(parseRelay(null, 0)).rejects.toThrow();
    expect(await parseRelay(wrap({ taf: { fetchedAt: 5, data: [metar] } }), 9)).toEqual([]);
  });
  it("onlyNewer : une donnée plus ancienne ne remplace jamais une plus récente", () => {
    const s = (id: string, at: number) => ({ id, meta: { fetchedAtMs: at }, items: [] }) as unknown as WxSet;
    expect(onlyNewer([s("metar", 10), s("taf", 30), s("sigmet", 1)], [s("metar", 20), s("taf", 20)]).map((x) => x.id)).toEqual(["taf", "sigmet"]);
  });
  it("relayUrl : https, ou l'ordinateur lui-même pour les essais", () => {
    expect(relayUrl("https://a.workers.dev")).toBe("https://a.workers.dev");
    expect(relayUrl("http://localhost:8787")).toBe("http://localhost:8787");
    expect(relayUrl("http://exemple.fr")).toBeNull();
    expect(relayUrl("http://localhost.exemple.fr")).toBeNull();
  });
});
