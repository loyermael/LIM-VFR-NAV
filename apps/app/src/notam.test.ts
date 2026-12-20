import { describe, expect, it } from "vitest";
import { likelyAlternates, mergeNotams, notamFirst, notamSubject, notamTitle, notamsAtAirfield, notamsForFlight, parseNotams } from "./notam";

const SAMPLE = `(A1234/26 NOTAMN
Q) LFFF/QMRLC/IV/NBO/A/000/999/4509N00623E005
A) LFLB B) 2601011200 C) 2601011800
E) RWY 18/36 CLSD DUE WORK.
F) SFC G) UNL)

(A1235/26 NOTAMN
Q) LFFF/QWULW/IV/BO/W/000/030/4521N00300E010
A) LFLY B) 2601011000 C) 2601301700 EST
D) MON-FRI 0800-1700
E) UAS ACT WI 10NM RADIUS. A) TEST INSIDE TEXT B) NOT A FIELD.
F) SFC G) 1000FT AGL)

(A1236/26 NOTAMC A1234/26
Q) LFFF/QMRXX/IV/NBO/A/000/999/4509N00623E005
A) LFLB B) 2601011300 C) PERM
E) CANCELLED)`;

describe("analyse des NOTAM (format OACI)", () => {
  const all = parseNotams(SAMPLE);
  it("lit les blocs, la ligne Q, les lieux et les dates", () => {
    expect(all.map((n) => n.id)).toEqual(["A1234/26", "A1235/26", "A1236/26"]);
    const a = all[0]!;
    expect(a.fir).toBe("LFFF");
    expect(a.qcode).toBe("QMRLC");
    expect(a.locations).toEqual(["LFLB"]);
    expect(a.lat).toBeCloseTo(45.15, 2);
    expect(a.lon).toBeCloseTo(6.383, 2);
    expect(a.radiusNm).toBe(5);
    expect(a.fromMs).toBe(Date.UTC(2026, 0, 1, 12, 0));
    expect(a.toMs).toBe(Date.UTC(2026, 0, 1, 18, 0));
    expect(a.text).toBe("RWY 18/36 CLSD DUE WORK.");
  });
  it("EST, horaires et lettres dans le texte", () => {
    const b = all[1]!;
    expect(b.estimated).toBe(true);
    expect(b.schedule).toBe("MON-FRI 0800-1700");
    expect(b.text).toContain("TEST INSIDE TEXT");
    expect(b.lowerFl).toBe(0);
    expect(b.upperFl).toBe(30);
  });
  it("NOTAMC annule le NOTAM visé, PERM = sans fin", () => {
    expect(all[2]!.kind).toBe("C");
    expect(all[2]!.toMs).toBeNull();
    expect(mergeNotams([], all).map((n) => n.id)).toEqual(["A1235/26"]);
  });
  it("un texte sans NOTAM donne une liste vide", () => {
    expect(parseNotams("bonjour")).toEqual([]);
  });
  it("sujet du code Q en clair", () => {
    expect(notamSubject("QMRLC")).toBe("Piste");
    expect(notamSubject("QWULW")).toBe("Drones");
    expect(notamSubject("QWGLW")).toBe("Vol à voile, treuil"); // WG = planeurs, pas « tir »
    expect(notamTitle("QFUAU")).toBe("Carburant : non disponible");
    expect(notamTitle("QMRLC", "en")).toBe("Runway: closed");
    expect(notamTitle("QCACF")).toBe("Fréquence radio : modification");
    expect(notamTitle("QZZZZ")).toBe("QZZZZ");
    expect(notamSubject("QZZZZ")).toBe("QZZZZ");
  });
});

describe("pertinence pour un vol", () => {
  const notams = parseNotams(SAMPLE).filter((n) => n.kind === "N");
  const af = (icao: string, lat: number, lon: number) => ({ id: icao, name: icao, icao, type: 0, position: { lat, lon }, elevation: 0, private: false, frequencies: [], runways: [] }) as never;
  const airfields = [af("LFLB", 45.638, 5.88), af("LFLY", 45.727, 5.09)];
  const win = { startMs: Date.UTC(2026, 0, 1, 13, 0), endMs: Date.UTC(2026, 0, 1, 15, 0) };
  it("départ, arrivée et couloir", () => {
    const route = [{ position: { lat: 45.638, lon: 5.88 } }, { position: { lat: 45.727, lon: 5.09 } }];
    const r = notamsForFlight(notams, route, airfields, win);
    expect(r.find((x) => x.notam.id === "A1234/26")?.role).toBe("dep");
    expect(r.find((x) => x.notam.id === "A1235/26")?.role).toBe("arr");
  });
  it("hors fenêtre de temps : écarté", () => {
    const route = [{ position: { lat: 45.638, lon: 5.88 } }, { position: { lat: 45.727, lon: 5.09 } }];
    const late = { startMs: Date.UTC(2026, 5, 1), endMs: Date.UTC(2026, 5, 2) };
    expect(notamsForFlight(notams, route, airfields, late)).toEqual([]);
  });
  it("zone traversée par la route (sans terrain)", () => {
    const route = [{ position: { lat: 45.5, lon: 2.8 } }, { position: { lat: 45.5, lon: 3.2 } }];
    const r = notamsForFlight(notams, route, [], { startMs: Date.UTC(2026, 0, 2), endMs: Date.UTC(2026, 0, 3) });
    expect(r.map((x) => x.notam.id)).toEqual(["A1235/26"]);
  });
});

describe("route : terrain seul, zones étendues, ordre de lecture", () => {
  const one = (q: string, area: string) => parseNotams(`(R0001/26 NOTAMN\nQ) LFFF/${q}/IV/NBO/${area}\nA) LFFF B) 2601010000 C) 2612312359\nE) TEST)`);
  const route = [{ position: { lat: 45, lon: 2 } }, { position: { lat: 45.5, lon: 2 } }];
  const role = (q: string, area: string) => notamsForFlight(one(q, area), route, [], { startMs: Date.UTC(2026, 5, 1), endMs: Date.UTC(2026, 5, 1, 2) })[0]?.role;
  it("range selon la portée, le rayon et l'altitude", () => {
    expect(role("QOBCE", "AE/000/010/4515N00200E001")).toBe("route");
    expect(role("QMXLC", "A/000/999/4515N00200E005")).toBeUndefined(); // ne concerne que ce terrain
    expect(role("QRTTT", "W/095/245/4515N00200E269")).toBe("wide");
    expect(role("QAFLV", "E/115/195/4515N00200E050")).toBe("wide");
    expect(role("QAFXX", "E/000/195/4515N00200E460")).toBe("wide"); // plus jamais écarté en silence
  });
  it("à lire d'abord : piste fermée, zone active, carburant ; pas une grue ni une zone désactivée", () => {
    expect(["QMRLC", "QMRLT", "QRTTT", "QFUAU", "QCACF"].every((qcode) => notamFirst({ qcode }))).toBe(true);
    expect(["QOBCE", "QRTCD", "QFAXX", "QZZZZ"].some((qcode) => notamFirst({ qcode }))).toBe(false);
  });
});

describe("terrains de dégagement et fiche terrain", () => {
  const af = (icao: string, lat: number, lon: number, paved = true) => ({ id: icao, name: icao, icao, type: 0, position: { lat, lon }, elevation: 0, private: false, frequencies: [], runways: [{ designator: "01", trueHeading: 10, lengthM: 1000, paved }] }) as never;
  const airfields = [af("LFAA", 45, 2), af("LFBB", 45.5, 2), af("LFCC", 45.6, 2.1), af("LFDD", 45.55, 2.05, false), af("LFEE", 47, 5)];
  it("choisit les terrains proches de l'arrivée ou de la route, en dur ou en herbe, hors terrains du vol", () => {
    const route = [{ position: { lat: 45, lon: 2 } }, { position: { lat: 45.5, lon: 2 } }];
    const alts = likelyAlternates(route, airfields);
    expect(alts).toContain("LFCC");
    expect(alts).toContain("LFDD"); // piste en herbe, juste à côté de la route
    expect(alts).not.toContain("LFAA");
    expect(alts).not.toContain("LFBB");
    expect(alts).not.toContain("LFEE"); // trop loin
  });
  it("NOTAM de dégagement classés après départ, arrivée et escales", () => {
    const n = parseNotams("(A0001/26 NOTAMN\nQ) LFFF/QFALC/IV/NBO/A/000/999/4536N00206E005\nA) LFCC B) 2601010000 C) 2612312359\nE) AD CLSD)");
    const route = [{ position: { lat: 45, lon: 2 } }, { position: { lat: 45.5, lon: 2 } }];
    const r = notamsForFlight(n, route, airfields, { startMs: Date.UTC(2026, 5, 1), endMs: Date.UTC(2026, 5, 1, 2) });
    expect(r[0]?.role).toBe("alt");
  });
  it("NOTAM d'un terrain, encore en vigueur", () => {
    const n = parseNotams("(A0002/26 NOTAMN\nQ) LFFF/QMRLC/IV/NBO/A/000/999/4509N00623E005\nA) LFAA B) 2601010000 C) 2601020000\nE) RWY CLSD)");
    expect(notamsAtAirfield(n, "LFAA", Date.UTC(2026, 0, 1, 12)).length).toBe(1);
    expect(notamsAtAirfield(n, "LFAA", Date.UTC(2026, 5, 1)).length).toBe(0);
    expect(notamsAtAirfield(n, null, 0)).toEqual([]);
  });
});
