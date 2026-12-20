import { describe, expect, it } from "vitest";
import { knots, knotsToMps, meters, parseAwcMetars, parseAwcTafs, trueDeg, type LegWindEstimate, type Metar, type Taf } from "@lim/core";
import { assessStation, levelOf, passageMs, uncoveredEnds, windEffect, wxStart } from "./wxRoute";

const T0 = 1_797_746_400;
const ms = (h: number) => (T0 + h * 3600) * 1000;
const fc = (from: number, to: number, o: Record<string, unknown> = {}) => ({ timeFrom: T0 + from * 3600, timeTo: T0 + to * 3600, timeBec: null, fcstChange: null, probability: null, wdir: 200, wspd: 10, visib: "6+", wxString: null, notDecoded: null, clouds: [{ cover: "BKN", base: 4000 }], ...o });
const taf = (...fcsts: unknown[]) => parseAwcTafs([{ icaoId: "LFXX", name: "X", lat: 45, lon: 3, issueTime: T0, validTimeFrom: T0, validTimeTo: T0 + 12 * 3600, rawTAF: "TAF", fcsts }]).items[0] as Taf;
const metar = (h: number, o: Record<string, unknown> = {}) => parseAwcMetars([{ icaoId: "LFXX", name: "X", lat: 45, lon: 3, obsTime: T0 + h * 3600, rawOb: "METAR", visib: "6+", wdir: 200, wspd: 10, clouds: [], ...o }]).items[0] as Metar;

describe("assessStation", () => {
  it("juge à l'heure de passage, pas à l'heure du départ", () => {
    const t = taf(fc(0, 12), fc(5, 8, { fcstChange: "TEMPO", visib: 0.5, wxString: "FG" }));
    expect(assessStation(null, t, ms(2), ms(1)).level).toBe("ok");
    const late = assessStation(null, t, ms(6), ms(1));
    expect(late).toMatchObject({ level: "bad", source: "taf", worse: [{ kind: "TEMPO", level: "bad" }] });
  });
  it("sans prévision : jamais « Correct »", () => {
    expect(assessStation(metar(1), null, ms(2), ms(1)).level).toBe("na");
    expect(assessStation(metar(1), null, ms(4), ms(4)).level).toBe("old");
    expect(assessStation(null, null, ms(2), ms(1))).toMatchObject({ level: "na", shown: null });
    expect(assessStation(metar(1), taf(fc(0, 12)), ms(13), ms(1))).toMatchObject({ level: "na", outOfRange: true, source: "metar" });
    expect(assessStation(metar(1, { visib: 0.5 }), null, ms(2), ms(1)).level).toBe("bad");
  });
  it("l'observation plus mauvaise l'emporte si le passage est proche", () => {
    const m = metar(1, { visib: 0.5, wxString: "FG" });
    expect(assessStation(m, taf(fc(0, 12)), ms(1.5), ms(1.2))).toMatchObject({ level: "bad", observedWorse: true });
    expect(assessStation(m, taf(fc(0, 12)), ms(6), ms(1.2))).toMatchObject({ level: "ok", observedWorse: false });
  });
  it("orage : Mauvais même avec un bon plafond ; texte non décodé : jamais Correct", () => {
    expect(levelOf(metar(1, { wxString: "-TSRA" }).conditions)).toBe("bad");
    expect(levelOf(metar(1).conditions)).toBe("ok");
    expect(levelOf(metar(1).conditions, "VV///")).toBe("mid");
    expect(levelOf(metar(1, { clouds: [{ cover: "FEW", base: 4000, type: "CB" }] }).conditions)).toBe("mid");
  });
});

describe("route", () => {
  it("passageMs suit la vitesse de chaque branche", () => {
    const legs = [{ distance: 1000, seconds: 100 }, { distance: 2000, seconds: 100 }];
    expect(passageMs(0, 500, legs)).toBe(50_000);
    expect(passageMs(0, 2000, legs)).toBe(150_000);
    expect(passageMs(0, 9999, legs)).toBe(200_000);
  });
  it("départ dépassé : calculé pour maintenant", () => {
    expect(wxStart(null, 10)).toEqual({ startMs: 10, kind: "now" });
    expect(wxStart(5, 10)).toEqual({ startMs: 10, kind: "past" });
    expect(wxStart(20, 10)).toEqual({ startMs: 20, kind: "planned" });
  });
  it("uncoveredEnds signale une arrivée sans météo", () => {
    const pts = [{ position: { lat: 45, lon: 3 } }, { position: { lat: 47, lon: 3 } }];
    expect(uncoveredEnds(pts, [{ lat: 45.1, lon: 3 }], 46_300)).toEqual(["end"]);
  });
  it("windEffect : vent de face, arrière, manquant", () => {
    const pts = [{ position: { lat: 45, lon: 3 } }, { position: { lat: 46, lon: 3 } }];
    const tas = knotsToMps(knots(100));
    const est = (dir: number | null): LegWindEstimate[] => [{ leg: 0, wind: dir === null ? null : { direction: trueDeg(dir), speed: knotsToMps(knots(20)) }, reason: dir === null ? "no-forecast" : "ok", altitude: meters(900), timeMs: 0 }];
    const face = windEffect(pts, est(0), tas)!;
    expect(face.headwind).toBeCloseTo(knotsToMps(knots(20)), 2);
    expect(face.totalSeconds).toBeCloseTo((60.04 / 80) * 3600, -1);
    expect(face.extraSeconds).toBeGreaterThan(0);
    expect(windEffect(pts, est(180), tas)!.extraSeconds).toBeLessThan(0);
    expect(windEffect(pts, est(null), tas)).toBeNull();
  });
});
