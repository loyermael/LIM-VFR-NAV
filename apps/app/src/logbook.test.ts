import { describe, expect, it } from "vitest";
import type { Airfield, TrackPoint } from "@lim/core";
import { fieldAt, flightOf, flightTimes, hoursMinutes, hundredths, isCustomName, planMatches, readableName, totals, utcHm } from "./logbook";
import type { FlightPlanSnapshot, TrackRecord } from "./trackStore";

const T0 = Date.UTC(2026, 11, 20, 13, 0, 0);
/** Un point toutes les 10 s : vitesses en m/s ; avance vers l'est. */
const pts = (speeds: (number | null)[], t0 = T0): TrackPoint[] => speeds.map((gs, i) => ({ t: t0 + i * 10_000, lat: 46, lon: 4 + i * 0.001, alt: 300, gs, trk: 90 }));
const tr = (points: TrackPoint[], over: Partial<TrackRecord> = {}): TrackRecord => ({ id: "a", name: "Vol 2026-12-20 13:00 UTC", startMs: T0, endMs: null, takeoffMs: null, landingMs: null, interrupted: false, points, ...over });
const s = (n: number) => T0 + n * 1000;
const field = (id: string, lat: number, lon: number) => ({ id, name: id, icao: id, position: { lat, lon }, runways: [] }) as unknown as Airfield;

describe("temps de vol", () => {
  it("garde les heures de l'enregistreur quand il les a", () => {
    expect(flightTimes(tr(pts([3, 40, 40, 3]), { takeoffMs: s(10), landingMs: s(30) }))).toEqual({ takeoffMs: s(10), endMs: s(30), landed: true });
  });
  it("enregistrement manuel : retrouve décollage et atterrissage, sans le roulage", () => {
    expect(flightTimes(tr(pts([2, 5, 40, 45, 45, 40, 5, 3, 0])))).toEqual({ takeoffMs: s(20), endMs: s(60), landed: true });
  });
  it("un ralentissement en vol n'est pas l'atterrissage final", () => {
    expect(flightTimes(tr(pts([40, 40, 5, 40, 40, 4]))).endMs).toBe(s(50));
  });
  it("trace coupée en l'air : dernier point, marqué non posé", () => {
    expect(flightTimes(tr(pts([40, 40, 40])))).toEqual({ takeoffMs: s(0), endMs: s(20), landed: false });
  });
  it("vitesse inconnue à la fin : ne prouve pas l'atterrissage", () => {
    expect(flightTimes(tr(pts([40, 40, null]))).landed).toBe(false);
  });
  it("essai au sol ou trace vide : aucun vol", () => {
    expect(flightOf(tr(pts([2, 5, 3]))).minutes).toBeNull();
    expect(flightOf(tr([])).minutes).toBeNull();
  });
  it("durée = différence des heures affichées", () => {
    const f = flightOf(tr(pts([40, 40]), { takeoffMs: Date.UTC(2026, 11, 20, 13, 4, 29), landingMs: Date.UTC(2026, 11, 20, 13, 31, 31) }));
    expect([utcHm(f.takeoffMs as number), utcHm(f.endMs as number), f.minutes]).toEqual(["13:04", "13:32", 28]);
  });
});

describe("écriture des heures", () => {
  it("heures et minutes, centièmes", () => {
    expect([0, 28, 30, 66, 172].map(hoursMinutes)).toEqual(["0 h 00", "0 h 28", "0 h 30", "1 h 06", "2 h 52"]);
    expect([0, 28, 30, 66, 172].map((m) => hundredths(m, "fr"))).toEqual(["0,00 h", "0,47 h", "0,50 h", "1,10 h", "2,87 h"]);
    expect(hundredths(66, "en")).toBe("1.10 h");
  });
});

describe("totaux", () => {
  const fl = (id: string, startMs: number, min: number, over: Partial<TrackRecord> = {}) => flightOf(tr(pts([40, 40], startMs), { id, takeoffMs: startMs, landingMs: startMs + min * 60_000, ...over }));
  it("mois et année, additionnés en minutes ; simulation et essai au sol exclus", () => {
    const l = [
      fl("a", T0, 28), fl("b", T0 + 3_600_000, 28), fl("c", Date.UTC(2026, 10, 2, 9), 28), fl("d", Date.UTC(2025, 11, 20, 9), 60),
      fl("sim", T0, 90, { simulated: true }), flightOf(tr(pts([2, 2]), { id: "sol" })),
    ];
    expect(totals(l, T0)).toEqual({ month: { flights: 2, minutes: 56 }, year: { flights: 3, minutes: 84 } });
    expect(hundredths(84, "fr")).toBe("1,40 h"); // trois arrondis additionnés feraient 1,41
  });
  it("le mois est celui du décollage en UTC", () => {
    expect(totals([fl("x", Date.UTC(2026, 10, 30, 23, 50), 20)], T0).month.flights).toBe(0);
  });
});

describe("terrains et route prévue", () => {
  const f = flightOf(tr(pts([40, 40, 40, 40, 3]), { takeoffMs: s(0), landingMs: s(40) }));
  const plan = (...p: [number, number][]): FlightPlanSnapshot => ({ routeName: "r", distanceM: 1, seconds: 60, withWind: true, points: p.map(([lat, lon]) => ({ name: "", lat, lon })) });
  it("terrain le plus proche à moins de 3 km, sinon inconnu", () => {
    expect(fieldAt(f.from, [field("LOIN", 46, 4.02), field("PRES", 46, 4.01)])?.id).toBe("PRES");
    expect(fieldAt(f.from, [field("TROP", 46.1, 4)])).toBeNull();
    expect(fieldAt(null, [field("PRES", 46, 4)])).toBeNull();
  });
  it("compare seulement si les deux bouts correspondent", () => {
    expect(planMatches(plan([46, 4], [46, 4.004]), f)).toBe(true);
    expect(planMatches(plan([46, 4], [47, 4]), f)).toBe(false); // déroutement
    expect(planMatches(plan([47, 4], [46, 4]), f)).toBe(false); // route d'un autre vol
    expect(planMatches(plan(), f)).toBe(false);
  });
  it("nom de terrain lisible", () => {
    expect(["VILLEFRANCHE TARARE", "SAINT-YAN", "ÉPINAL MIRECOURT", "Mâcon"].map(readableName)).toEqual(["Villefranche Tarare", "Saint-Yan", "Épinal Mirecourt", "Mâcon"]);
  });
  it("nom automatique ou choisi", () => {
    expect(isCustomName("Vol 2026-12-20 13:00 UTC")).toBe(false);
    expect(isCustomName("Vol avec Papa")).toBe(true);
  });
});
