import { describe, expect, it } from "vitest";
import { parseVacIndex } from "./vacAuto";

const entry = (over: Record<string, unknown> = {}) => ({
  icao: "LFCQ", sha256: "a".repeat(64), chartDate: "28 NOV 2024", page: 1, georef: { ar: 18.48, ai: 0, ay: 18.43, tx: 215516, ty: 5439322 },
  renderScale: 2, frame: [50.4, 109, 403.1, 397.7], groundMetersPerPoint: 26.6, residualPt: 0.01, ...over,
});
const index = (entries: unknown[]) => ({ format: "lim-nav-vac-index", version: 1, entries });

describe("index des VAC", () => {
  it("lit une entrée valide, indexée par empreinte", () => {
    const m = parseVacIndex(index([entry()]));
    expect(m.get("a".repeat(64) + "#1")?.icao).toBe("LFCQ");
    expect(m.get("a".repeat(64) + "#1")?.georef.ay).toBeCloseTo(18.43, 6);
  });
  it("écarte une entrée mal formée sans casser les autres", () => {
    const m = parseVacIndex(index([entry({ sha256: "pas-un-hash" }), entry({ georef: { ar: "x" } }), entry({ frame: [1, 2] }), entry({ sha256: "b".repeat(64) })]));
    expect(m.size).toBe(1);
    expect(m.has("b".repeat(64) + "#1")).toBe(true);
  });
  it("accepte une carte sans ay (similitude) et sans cadre", () => {
    const m = parseVacIndex(index([entry({ georef: { ar: 2, ai: 0.1, tx: 1, ty: 2 }, frame: null })]));
    expect([...m.values()][0]?.georef.ay).toBeUndefined();
  });
  it.each([null, {}, { format: "autre", version: 1, entries: [] }, { format: "lim-nav-vac-index", version: 2, entries: [] }, { format: "lim-nav-vac-index", version: 1 }])("refuse un index invalide : %j", (bad) => {
    expect(() => parseVacIndex(bad)).toThrow();
  });
});

describe("téléchargement d'une VAC", () => {
  it("vérifie l'empreinte et signale la progression", async () => {
    const { downloadVac, loadVacIndex, vacFor } = await import("./vacAuto");
    const bytes = new TextEncoder().encode("%PDF-test");
    const { sha256Hex } = await import("./dataPack");
    const sha = await sha256Hex(bytes.buffer as ArrayBuffer);
    const idx = { format: "lim-nav-vac-index", version: 1, filesBase: "https://x.test/vac", entries: [{ icao: "LFBI", kind: "app", sha256: sha, file: "LFBI.pdf", bytes: bytes.length, chartDate: "2026-10-29", page: 1, georef: { ar: 1, ai: 0, tx: 0, ty: 0 }, renderScale: 2, frame: null, groundMetersPerPoint: 1, residualPt: 0.1 }] };
    const f = (async (u: string) => (String(u).endsWith("index.json") ? new Response(JSON.stringify(idx)) : new Response(bytes))) as unknown as typeof fetch;
    const index = await loadVacIndex("https://x.test", f);
    const e = vacFor(index, "LFBI");
    expect(e?.file).toBe("LFBI.pdf");
    const seen: number[] = [];
    const d = await downloadVac(e!, (done) => seen.push(done), undefined, f);
    expect(d.sourceDate).toBe("SIA 2026-10-29");
    expect(seen.length).toBeGreaterThan(0);
    await expect(downloadVac({ ...e!, sha256: "0".repeat(64) }, () => undefined, undefined, f)).rejects.toThrow(/corrompu/);
  });
});

describe("plusieurs cartes par PDF", () => {
  it("approche à vue d'abord, une entrée par page, empreinte retrouvée", async () => {
    const { vacsFor, entryBySha } = await import("./vacAuto");
    const m = parseVacIndex(index([entry({ page: 2, kind: "att", file: "LFCQ.pdf" }), entry({ page: 1, kind: "app", file: "LFCQ.pdf" })]));
    expect(m.size).toBe(2);
    expect(vacsFor(m, "LFCQ").map((e) => e.kind)).toEqual(["app", "att"]);
    expect(entryBySha(m, "a".repeat(64))?.page).toBe(1);
  });
});

describe("index espagnol (ENAIRE)", () => {
  it("réunit les deux pays, garde l'éditeur, télécharge chaque PDF et rend aussi les cartes non calées", async () => {
    const { loadVacIndex, vacsFor, downloadVacPages, plainFor, downloadPlain, indexMissing, vacAvailability } = await import("./vacAuto");
    const { sha256Hex } = await import("./dataPack");
    const pdf = (n: string) => new TextEncoder().encode(`%PDF-${n}`);
    const sha = async (n: string) => sha256Hex(pdf(n).buffer as ArrayBuffer);
    const g = { ar: 60, ai: 0.5, ay: 59, tx: 0, ty: 0 };
    const es = {
      format: "lim-nav-vac-index", version: 1, publisher: "ENAIRE", filesBase: "https://y.test/es", cycle: "26_NOV_2026",
      entries: [
        entry({ icao: "LETO", sha256: await sha("b"), file: "LETO-2.pdf", title: "VAC 2", chartDate: "13 JUN 2024", georef: g }),
        entry({ icao: "LETO", sha256: await sha("a"), file: "LETO-1.pdf", title: "VAC 1", chartDate: "13 JUN 2024", georef: g }),
        entry({ icao: "LEPA", sha256: await sha("p"), file: "LEPA-LESJ.pdf", georef: g }), entry({ icao: "LESJ", sha256: await sha("p"), file: "LEPA-LESJ.pdf", georef: g }),
      ],
      manual: [{ icao: "LEAB", sha256: await sha("i"), file: "LEAB-1.pdf", bytes: 6, chartDate: null }, { icao: "LEXX", sha256: "faux", file: "../x.pdf" }],
    };
    const f = (async (u: string) => {
      const s = String(u);
      if (s.endsWith("vac/es.json")) return new Response(JSON.stringify(es));
      if (s.endsWith("index.json")) return new Response("panne", { status: 500 });
      const n = ({ "LETO-1.pdf": "a", "LETO-2.pdf": "b", "LEAB-1.pdf": "i" } as Record<string, string>)[s.split("/").pop() ?? ""];
      return s.startsWith("https://y.test/es/") && n ? new Response(pdf(n)) : new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    const ix = await loadVacIndex("https://deux.test", f);
    expect(vacsFor(ix, "LETO").map((e) => e.title)).toEqual(["VAC 1", "VAC 2"]);
    expect([vacsFor(ix, "LEPA").length, vacsFor(ix, "LESJ").length]).toEqual([1, 1]);
    expect([indexMissing("LFBI"), indexMissing("LEMD")]).toEqual([true, false]);
    // LFBI : liste française en panne, donc « on ne sait pas », jamais « aucune VAC »
    expect(["LETO", "LEAB", "LEMD", "LFBI"].map(vacAvailability)).toEqual(["yes", "yes", "no", "unknown"]);
    const docs = await downloadVacPages(vacsFor(ix, "LETO"), () => undefined, undefined, f);
    expect(docs.map((d) => [d.name, d.sourceDate])).toEqual([["VAC LETO – VAC 1", "ENAIRE 13 JUN 2024"], ["VAC LETO – VAC 2", "ENAIRE 13 JUN 2024"]]);
    expect(plainFor("LEXX")).toEqual([]);
    const d = await downloadPlain(plainFor("LEAB")[0]!, () => undefined, undefined, f);
    expect([d.sourceDate, d.georef, d.kind]).toEqual(["ENAIRE AIRAC 26 NOV 2026", null, "vac"]);
  });
});
