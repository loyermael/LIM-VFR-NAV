import { describe, expect, it } from "vitest";
import type { Metar, Taf } from "@lim/core";
import { activitiesToGeoJSON, parseActivities } from "./activities";
import { mergeSpots, navPartsToGeoJSON } from "./aeroMerge";
import { fillParts, memoParts, putPart, slotId, slotParts, type CountryPart } from "./countrySlots";
import type { Dataset } from "./datasets";
import type { NavDataset, Obstacle } from "./navData";
import type { WxSet } from "./wxData";
import { mergeMetars, mergeTafs, newestSigmets } from "./wxMerge";

describe("emplacements par pays", () => {
  it("la France garde ses anciens identifiants, les autres pays ajoutent leur code", () => {
    expect(slotId("airspaces", "fr")).toBe("airspaces");
    expect(slotId("airspaces", "es")).toBe("airspaces@es");
    expect(slotParts("airspaces@es")).toEqual({ id: "airspaces", country: "es" });
    expect(slotParts("airspaces")).toEqual({ id: "airspaces", country: "fr" });
  });
  it("remplace un seul pays, garde la France en tête, ne remet pas une vieille donnée au démarrage", () => {
    const a = putPart(putPart([], "es", { id: "x", v: 1 }), "fr", { id: "x", v: 2 });
    expect(a.map((p) => p.country)).toEqual(["fr", "es"]);
    expect(putPart(a, "es", { id: "x", v: 3 }).map((p) => p.data.v)).toEqual([2, 3]);
    expect(fillParts([{ country: "es", data: { id: "x", v: 9 } }], a).map((p) => p.data.v)).toEqual([2, 9]);
  });
  it("mêmes parties : même résultat, sans recalcul", () => {
    let n = 0;
    const f = memoParts((p: readonly object[]) => ({ n: ++n, size: p.length }));
    const x = {};
    expect(f([x])).toBe(f([x]));
    expect(f([x, {}]).n).toBe(2);
  });
});

const osm = (name: string, lat: number): Obstacle => ({ name, lat, lon: 0, kind: 0, elevM: null, heightM: 160, what: null });
const nav = (obstacles: Obstacle[]): NavDataset => ({ id: "navdata", meta: { source: "openAIP", licence: "", exportedAtMs: 1, importedAtMs: 1 }, navaids: [], reporting: [], obstacles, hang: [], hotspots: [] });

describe("obstacles, pays par pays", () => {
  const parts: CountryPart<Dataset>[] = [
    { country: "fr", data: nav([osm("fr-osm", 45)]) },
    { country: "fr", data: { id: "obstacles", meta: { source: "", cycle: "", importedAtMs: 1 }, items: [[46, 1, 600, 900, 0, 1]] } },
    { country: "es", data: nav([osm("es-osm", 40)]) },
  ];
  const obstacles = (p: CountryPart<Dataset>[]) => navPartsToGeoJSON(p)!.features.filter((f) => f.properties?.["grp"] === "obstacle").map((f) => f.properties!);
  it("les obstacles officiels français n'effacent pas les obstacles indicatifs espagnols", () => {
    expect(obstacles(parts).map((o) => o["cat"])).toEqual(["Obstacle balisé de nuit", "Obstacle (indicatif)"]);
  });
  it("balisage non précisé : dit comme tel, sans symbole de balisage", () => {
    const es = obstacles([parts[2]!, { country: "es", data: { id: "obstacles", meta: { source: "", cycle: "", importedAtMs: 1 }, items: [[40, 1, 600, 900, 0, 2], [40.5, 1, 400, 900, 0, 0]] } }]);
    expect(es.map((o) => [o["sym"], o["cat"]])).toEqual([["mast-hi", "Obstacle (balisage de nuit non précisé)"], ["mast", "Obstacle"]]);
  });
  it("centrales nucléaires françaises : pas avec l'Espagne seule", () => {
    expect(navPartsToGeoJSON([parts[2]!])!.features.some((f) => f.properties?.["grp"] === "nuclear")).toBe(false);
    expect(navPartsToGeoJSON(parts)!.features.some((f) => f.properties?.["grp"] === "nuclear")).toBe(true);
  });
});

it("points cotés : un sommet commun aux deux zones n'est écrit qu'une fois", () => {
  const set = (items: [number, number, number][]) => ({ id: "spots" as const, meta: { source: "", importedAtMs: 1 }, items });
  expect(mergeSpots([set([[0.1, 42.6, 9000]]), set([[0.1, 42.6, 9000], [-3, 40, 7000]])])!.items).toHaveLength(2);
});

it("activités espagnoles : vol à voile sans « CABLE », numéro court, ULM non dessiné", () => {
  const d = parseActivities({ format: "lim-nav-activities", items: [
    { ref: "LEFMGLD001", kind: "soaring", name: "(AD) FUENTEMILANOS", lat: 40.9, lon: -4.2 },
    { ref: "LECMUAV164", kind: "aeromodel", name: "Ejea", lat: 42, lon: -1, upper: "394 ft (120 m) AGL" },
    { ref: "LECMULM001", kind: "freeflight", name: "ULM", lat: 41, lon: -1 },
  ] }, 1);
  const f = activitiesToGeoJSON(d).features.map((x) => x.properties!);
  expect(f.map((x) => [x["sym"], x["lbl"], x["ref"], x["onAd"]])).toEqual([["glider", "GLD001", "LEFMGLD001", true], ["aeromodel-orange", "UAV164", "LECMUAV164", false]]);
});

describe("météo de deux pays", () => {
  const H = 3_600_000, now = 100 * H;
  const metar = (station: string, observedAt: number) => ({ station, observedAt }) as unknown as Metar;
  const taf = (station: string, raw: string) => ({ station, raw }) as unknown as Taf;
  const part = (country: string, id: string, atMs: number, items: unknown[]) => ({ country, data: { id, meta: { fetchedAtMs: atMs, exactDate: true, count: items.length, skipped: 0 }, items } }) as unknown as CountryPart<WxSet>;
  it("METAR : la dernière observation de chaque terrain, avec l'âge de la base", () => {
    const m = mergeMetars([part("es", "metar", now - 5 * H, [metar("LEMD", 95 * H), metar("LFBZ", 95 * H)]), part("fr", "metar", now, [metar("LFBZ", 99 * H)])])!;
    expect(m.meta.fetchedAtMs).toBe(now);
    expect(m.items.map((x) => [x.station, x.observedAt / H])).toEqual([["LFBZ", 99], ["LEMD", 95]]);
  });
  it("TAF : un complément de plus de 3 h n'est pas repris, il paraîtrait récent", () => {
    const parts = (age: number) => [part("fr", "taf", now, [taf("LFBZ", "a")]), part("es", "taf", now - age * H, [taf("LFBZ", "vieux"), taf("LEMD", "b")])];
    expect(mergeTafs(parts(2), now)!.items.map((x) => x.raw)).toEqual(["a", "b"]);
    expect(mergeTafs(parts(4), now)!.items.map((x) => x.raw)).toEqual(["a"]);
  });
  it("SIGMET : la liste la plus récente, sans réunir ; un seul pays : inchangé", () => {
    const es = part("es", "sigmet", now, []), fr = part("fr", "sigmet", now - H, [{}]);
    expect(newestSigmets([fr, es])).toBe(es.data);
    expect(mergeMetars([])).toBeNull();
  });
});
