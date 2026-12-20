import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseNotams } from "./notam";
import { buildSet, fetchSofia, fieldState, manualOf, mergeParts, notamCoverage, parseSofia } from "./notamSofia";
import { SOFIA_FIELDS } from "./sofiaFields";

// NOTAM réels reçus de SOFIA-Briefing le 20/12/2026 (Licence Ouverte 2.0), dans la forme exacte de ses réponses.
const D7192 = { sectionCode: "LFHV", pibSection: "AD", id: "1", nof: "LFFA", series: "D", number: 7192, year: 26, type: "N", qLine: { fir: "LFMM", code23: "MR", code45: "LT", traffic: "V", purpose: "NBO", scope: "A", lower: 0, upper: 999 }, coordinates: "4555N00438E", radius: 5, itemA: "LFHV", startValidity: "2026-12-09T14:35:00Z", endValidity: "2027-01-04T16:00:00Z", itemE: "UNPAVED RWY 18L/36R CLOSED EXC BASED HEL (SOGGY RWY).", multiLanguage: { itemE: "" } };
const D6250 = { ...D7192, number: 6250, qLine: { ...D7192.qLine, code23: "CA", code45: "CF" }, itemA: "LFLN", coordinates: "4624N00401E", endValidity: "PERM", itemE: "8.33KHZ FREQ SWITCH, NEW FREQ :\nSAINT YAN TWR : 122.305MHZ\nREF AIP : AD 2 LFGA COM 01" };
const AT = Date.parse("2026-12-20T15:40:00Z");
const page = (list: unknown[], over: object = {}) => {
  const j = JSON.stringify({ issued: "2026-12-20T15:40:00.000Z", validTo: "2026-12-23T15:39:00.000Z", listnotams: { AD: { a: [{ notam: list }] } }, ...over });
  return `<html><td><div id="Message">${j.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}</div></td></html>`;
};

describe("lecture des réponses de SOFIA", () => {
  it("garde le texte d'origine, les dates, la position et refait le message OACI", () => {
    const r = parseSofia(page([D7192, D6250]));
    expect(r.atMs).toBe(AT);
    const [a, b] = r.items;
    expect(a).toMatchObject({ id: "D7192/26", qcode: "QMRLT", scope: "A", locations: ["LFHV"], radiusNm: 5, text: D7192.itemE, toMs: Date.parse("2027-01-04T16:00:00Z") });
    expect(a!.lat).toBeCloseTo(45.917, 2);
    expect(b!.toMs).toBeNull();
    expect(b!.text).toBe(D6250.itemE);
    // Le message refait se relit avec l'analyse OACI : mêmes valeurs.
    expect(parseNotams(a!.raw)[0]).toMatchObject({ id: a!.id, qcode: a!.qcode, scope: "A", lat: a!.lat, lon: a!.lon, fromMs: a!.fromMs, toMs: a!.toMs, text: a!.text });
  });
  it("une réponse douteuse est une erreur, jamais une liste vide", () => {
    expect(() => parseSofia("<html>maintenance</html>")).toThrow();
    expect(() => parseSofia(page([], { listnotams: undefined }))).toThrow();
    expect(() => parseSofia(page([D7192, { ...D6250, startValidity: "?" }]))).toThrow();
  });
  it.runIf(process.env["LIM_SOFIA_DIR"])("vraies réponses complètes", () => {
    const n = ["fir", "ad0", "ad1", "ad2"].map((f) => parseSofia(readFileSync(`${process.env["LIM_SOFIA_DIR"]}/${f}.html`, "utf-8")).items.length);
    console.log("NOTAM lus", n);
    expect(n.every((x) => x > 200)).toBe(true);
  });
});

describe("demandes au relais", () => {
  const server = (o: { unknown?: string; down?: string } = {}) => {
    const urls: string[] = [];
    const fn = (async (u: string) => {
      urls.push(u);
      if (o.down && u.includes(o.down)) return new Response("", { status: 502 });
      if (u.endsWith("/notam/fir")) return new Response(page([{ ...D7192, number: 1, itemA: "LFMM" }]));
      const codes = u.split("c=")[1]!.split(",");
      if (o.unknown && codes.includes(o.unknown)) return new Response("{}", { status: 422 });
      return new Response(page(codes.includes("LFHV") ? [D7192] : []));
    }) as unknown as typeof fetch;
    return { urls, fn };
  };
  it("demande toute la France, par lots de 150, sans rien sur le vol", async () => {
    const s = server();
    const r = await fetchSofia("https://relais.test/", AT, s.fn);
    expect(r.failed).toBe(0);
    expect(s.urls.length).toBe(1 + Math.ceil(SOFIA_FIELDS.length / 150));
    expect(r.parts.flatMap((p) => p.codes)).toEqual(SOFIA_FIELDS);
    expect(new Set(SOFIA_FIELDS).size).toBe(SOFIA_FIELDS.length);
  });
  it("un code refusé est isolé : les autres arrivent, lui reste « non reçu »", async () => {
    const r = await fetchSofia("https://relais.test", AT, server({ unknown: "LFLN" }).fn, ["LFHV", "LFLM", "LFLN", "LFLO"]);
    const set = mergeParts(null, r.parts, AT);
    expect(r.failed).toBe(0);
    expect(fieldState(set, "LFHV")).toBe("ok");
    expect(fieldState(set, "LFLN")).toBe("missing");
    expect(set.items.map((n) => n.id)).toContain("D7192/26");
  });
  it("une partie en panne garde sa copie et SA date", async () => {
    const f = ["LFHV", "LFLN"];
    const first = mergeParts(null, (await fetchSofia("https://relais.test", AT, server().fn, f)).parts, AT);
    const later = first.parts!.filter((p) => p.key === "fir").map((p) => ({ ...p, atMs: AT + 3_600_000 }));
    const next = mergeParts(first, later, AT + 3_600_000);
    expect(next.importedAtMs).toBe(AT);
    expect(notamCoverage(next, ["LFHV"]).atMs).toBe(AT);
    expect(next.items.length).toBe(first.items.length);
    const r = await fetchSofia("https://relais.test", AT, server({ down: "/notam/ad" }).fn, f);
    expect(r.failed).toBe(1);
    expect(notamCoverage(mergeParts(null, r.parts, AT), ["LFHV", "LSGG"])).toMatchObject({ missing: ["LFHV", "LSGG"], noRegion: false });
  });
  it("un NOTAM disparu de SOFIA disparaît ; un ajout à la main reste seulement là où SOFIA ne couvre pas", async () => {
    const hand = parseNotams("(A0001/26 NOTAMN\nQ) LFFF/QMRLC/IV/NBO/A/000/999/4555N00438E005\nA) LFHV B) 2612010000 C) 2612312359\nE) RWY CLSD)\n\n(A0002/26 NOTAMN\nQ) LSAS/QMRLC/IV/NBO/A/000/999/4614N00606E005\nA) LSGG B) 2612010000 C) 2612312359\nE) RWY CLSD)");
    const before = buildSet([], hand, AT);
    const set = mergeParts(before, (await fetchSofia("https://relais.test", AT, server().fn, ["LFHV"])).parts, AT);
    expect(manualOf(set).map((n) => n.id)).toEqual(["A0002/26"]);
    const gone = mergeParts(set, [{ key: "ad0", codes: ["LFHV"], atMs: AT + 1, toMs: AT + 2, items: [] }], AT + 1);
    expect(gone.items.map((n) => n.id).sort()).toEqual(["A0002/26", "D0001/26"]);
  });
  it("ancien jeu importé avant cette version : gardé comme ajout à la main", () => {
    const items = parseNotams("(A0003/26 NOTAMN\nQ) LFFF/QMRLC/IV/NBO/A/000/999/4555N00438E005\nA) LFHV B) 2612010000 C) PERM\nE) X)");
    expect(manualOf({ id: "notam", importedAtMs: AT, source: "texte", items })).toEqual(items);
    expect(fieldState(null, "LFHV")).toBe("missing");
    expect(fieldState(null, "LFZZ")).toBe("unlisted");
  });
});
