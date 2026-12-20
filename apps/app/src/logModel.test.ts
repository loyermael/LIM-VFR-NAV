import { describe, expect, it } from "vitest";
import { DEFAULT_UNIT_PREFS } from "@lim/core";
import { checkZmin, parseZmin, baseFactor, hrDeviation, minutesText } from "./logModel";
import { buildLogPdf } from "./logPdf";

describe("log : facteur de base et durées", () => {
  const kmh = { ...DEFAULT_UNIT_PREFS, groundSpeed: "kmh", distance: "km" } as typeof DEFAULT_UNIT_PREFS;
  const kt = { ...DEFAULT_UNIT_PREFS, groundSpeed: "kt", distance: "nm" } as typeof DEFAULT_UNIT_PREFS;
  it("Fb = 60 / vitesse : 130 km/h → 0,46 min/km ; 85 kt → 0,71 min/NM", () => {
    expect(baseFactor(130 / 3.6, kmh)).toBeCloseTo(0.4615, 3);
    expect(baseFactor(85 * 1852 / 3600, kt)).toBeCloseTo(0.7059, 3);
    expect(baseFactor(0, kt)).toBeNull();
  });
  it("durées en minutes avec apostrophe", () => {
    expect(minutesText(11 * 60 + 20)).toBe("11'");
    expect(minutesText(3900)).toBe("1h05");
    expect(minutesText(null)).toBe("---");
  });
  it("le PDF du log se génère (A4 paysage)", async () => {
    const model = {
      route: "Test", aircraft: "F-TEST", vp: "130", vpUnit: "km/h", fb: "0.46", fbUnit: "min/km", conso: "12", consoUnit: "L/h",
      winds: { fl20: "270°/10", fl50: "---", fl100: "---" }, departure: "10:20",
      points: [{ name: "LFHV", freq: "118.255", alt: "1000" }, { name: "LFKL", freq: "", alt: "" }],
      legs: [{ rm: "165", cm: "179", d: "24", tsv: "11'", tav: "11'", he: "10:31", z: "1000", trend: "level" as const, dsd: "0", dta: "24" }],
      totals: { d: "24", dUnit: "km", tsv: "11'", tav: "11'", fuel: "2.3" },
    };
    const bytes = await buildLogPdf({ model, form: { atis: "118.255 / QNH 1018", note0: "123.500 - 600" } });
    expect(bytes.length).toBeGreaterThan(2000);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  });
});

import { buildAutoFields } from "./logModel";
import { DEFAULT_FUEL_PLAN } from "./aircraftStore";
import { computeFuelSheet } from "./fuel";

describe("log : champs préremplis", () => {
  const prefs = { ...DEFAULT_UNIT_PREFS, fuel: "l", altitude: "ft", distance: "km" } as typeof DEFAULT_UNIT_PREFS;
  const ad = (icao: string, lat: number, len: number) => ({
    id: icao, name: icao, icao, type: 0, position: { lat, lon: 2 }, elevation: 300, private: false,
    frequencies: [{ name: "A/A", mhz: "123.500", primary: true }], runways: [{ designator: "04/22", trueHeading: 40, lengthM: len, paved: true }],
  });
  const sheet = (onboard: number) => computeFuelSheet({
    aircraft: { fuelFlowLph: 20, fuel: { capacity: 100, unusable: 5, density: 0.72 }, stations: [{ id: "f", kind: "fuel" }] } as never,
    loads: { f: onboard }, plan: DEFAULT_FUEL_PLAN,
    log: { legs: [{ wind: { direction: 0, speed: 5 } }], totals: { timeWithWind: 3600, timeNoWind: 3600 } } as never,
  });
  const input = {
    prefs, fuel: sheet(60),
    route: { departureMs: Date.UTC(2026, 5, 1, 8, 0) } as never,
    log: { legs: [{ from: { name: "A", position: { lat: 45, lon: 2 } }, to: { name: "B", position: { lat: 45.5, lon: 2 } } }], totals: { fuel: 10, timeWithWind: 3600 } } as never,
    airfields: [ad("LFAA", 45, 1500), ad("LFBB", 45.5, 900)] as never,
  };
  it("carburant : embarqué, autonomie, restant à l'arrivée", () => {
    const o = buildAutoFields(input);
    expect(o["fStart"]).toBe("60.0 L");
    expect(o["fAuto"]).toBe("3:00");
    expect(o["fStop"]).toBe("40.0 L");
  });
  it("aérodromes de départ et d'arrivée, pistes et fréquences", () => {
    const o = buildAutoFields(input);
    expect(o["dep"]).toBe("LFAA");
    expect(o["arr"]).toBe("LFBB");
    expect(o["toda2"]).toBe("~900 m");
    expect(o["arrival"]).toContain("123.500");
    expect(o["arrival"]).toContain("04/22 900 m dur");
  });
  it("sans carburant embarqué : carburant minimal annoncé", () => {
    const o = buildAutoFields({ ...input, fuel: sheet(0) });
    expect(o["fStart"]).toMatch(/^mini /);
  });
});

describe("log : écart Hr − He", () => {
  it("minutes d'écart, positif si en retard", () => {
    expect(hrDeviation("15:10", "15:12")).toBe(2);
    expect(hrDeviation("15:10", "1509")).toBe(-1);
    expect(hrDeviation("15:10", "15h10")).toBe(0);
  });
  it("traverse minuit et refuse une heure illisible", () => {
    expect(hrDeviation("23:58", "00:03")).toBe(5);
    expect(hrDeviation("00:02", "23:58")).toBe(-4);
    expect(hrDeviation("15:10", "")).toBeNull();
    expect(hrDeviation("", "15:10")).toBeNull();
    expect(hrDeviation("15:10", "25:99")).toBeNull();
  });
});

describe("altitude mini (Z min)", () => {
  const leg = (z: string, trend: "climb" | "level" | "descent" | null = "level") => ({ z, trend });
  it("lit les écritures courantes et refuse le reste", () => {
    expect(parseZmin("")).toBeNull();
    expect(parseZmin(" 2 400 ft")).toBe(2400);
    expect(parseZmin("2,400")).toBe(2400);
    expect(parseZmin("750,5 m")).toBe(750.5);
    expect(parseZmin("FL045")).toBeNaN();
  });
  it("rouge dessous, orange à moins de 300 ft, rien à 300 ft ou sans saisie", () => {
    expect(checkZmin(leg("2500"), "3100", false, "ft")).toEqual({ level: "bad", diff: -600 });
    expect(checkZmin(leg("2500"), "2500", false, "ft")).toEqual({ level: "near", diff: 0 });
    expect(checkZmin(leg("2500"), "2201", false, "ft")?.level).toBe("near");
    expect(checkZmin(leg("2500"), "2200", false, "ft")).toBeNull();
    expect(checkZmin(leg("2500"), "", false, "ft")).toBeNull();
    expect(checkZmin(leg(""), "2000", false, "ft")).toBeNull();
    expect(checkZmin(leg("2500"), "FL045", false, "ft")?.level).toBe("unreadable");
  });
  it("marge convertie en mètres", () => {
    expect(checkZmin(leg("800"), "710", false, "m")?.level).toBe("near");
    expect(checkZmin(leg("800"), "700", false, "m")).toBeNull();
  });
  it("descente : ignorée sur la dernière branche seulement", () => {
    expect(checkZmin(leg("900", "descent"), "2200", true, "ft")).toBeNull();
    expect(checkZmin(leg("900", "descent"), "2200", false, "ft")?.level).toBe("bad");
    expect(checkZmin(leg("900", "level"), "2200", true, "ft")?.level).toBe("bad");
  });
});
