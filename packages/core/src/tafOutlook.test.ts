import { describe, expect, it } from "vitest";
import { mergeConditions, parseAwcTafs, tafForTime, tafOutlook, type Taf } from "./weather";

const H = 3600;
const T0 = 1_797_746_400; // 20/12/2026 06:00Z
const ms = (h: number) => (T0 + h * H) * 1000;
const p = (from: number, to: number, o: Record<string, unknown> = {}) => ({ timeFrom: T0 + from * H, timeTo: T0 + to * H, timeBec: null, fcstChange: null, probability: null, wdir: 200, wspd: 10, wgst: null, visib: "6+", vertVis: null, wxString: null, notDecoded: null, clouds: [{ cover: "BKN", base: 4000, type: null }], ...o });
const taf = (...fcsts: unknown[]): Taf => parseAwcTafs([{ icaoId: "LFXX", name: "X", lat: 45, lon: 3, issueTime: T0, validTimeFrom: T0, validTimeTo: T0 + 24 * H, rawTAF: "TAF", fcsts }]).items[0] as Taf;

describe("tafForTime", () => {
  const mk = (issuedAt: number, validFrom: number, validTo: number) => ({ issuedAt, validFrom, validTo }) as Taf;
  const old = mk(1, 10, 20), next = mk(2, 18, 30), amended = mk(3, 18, 30);
  it("le TAF en vigueur, pas celui qui n'a pas commencé", () => {
    expect(tafForTime([next, old], 15)).toBe(old);
    expect(tafForTime([old, next], 19)).toBe(next);
    expect(tafForTime([old, next, amended], 25)).toBe(amended);
  });
  it("rien ne couvre l'heure : le dernier émis", () => {
    expect(tafForTime([old, next], 40)).toBe(next);
    expect(tafForTime([], 1)).toBeNull();
  });
});

describe("tafOutlook", () => {
  it("hors validité : rien n'est inventé", () => {
    expect(tafOutlook(taf(p(0, 24)), ms(25))).toBeNull();
    expect(tafOutlook(taf(p(0, 24)), ms(-1))).toBeNull();
  });
  it("un TEMPO sans visibilité (« PROB40 TEMPO BKN002 ») garde sa gravité", () => {
    const o = tafOutlook(taf(p(0, 24), p(6, 10, { fcstChange: "TEMPO", probability: 40, visib: "", wdir: null, wspd: null, clouds: [{ cover: "BKN", base: 200, type: null }] })), ms(8));
    expect(o?.base.conditions.category).toBe("VFR");
    expect(o?.others).toHaveLength(1);
    expect(o?.others[0]).toMatchObject({ kind: "TEMPO", probability: 40, conditions: { category: "LIFR" } });
  });
  it("un BECMG qui commence avec la période de base la remplace", () => {
    const t = taf(p(0, 24, { clouds: [{ cover: "BKN", base: 800, type: null }] }), p(0, 24, { fcstChange: "BECMG", timeBec: T0 + 3 * H }));
    expect(tafOutlook(t, ms(10))).toMatchObject({ base: { change: "BECMG" }, others: [] });
    // évolution en cours : l'ancien temps reste possible
    expect(tafOutlook(t, ms(1))?.others).toMatchObject([{ kind: "CHANGE", conditions: { category: "IFR" } }]);
  });
  it("marge de 30 min autour du passage", () => {
    const t = taf(p(0, 24), p(10, 12, { fcstChange: "TEMPO", visib: 0.5, wxString: "FG" }));
    expect(tafOutlook(t, ms(9.4))?.others).toHaveLength(0);
    expect(tafOutlook(t, ms(9.6))?.others).toHaveLength(1);
    expect(tafOutlook(t, ms(12.4))?.others).toHaveLength(1);
    expect(tafOutlook(t, ms(12.6))?.others).toHaveLength(0);
  });
  it("lit les cumulonimbus", () => {
    expect(taf(p(0, 24, { clouds: [{ cover: "SCT", base: 2500, type: "CB" }] })).periods[0]?.conditions.clouds[0]?.type).toBe("CB");
  });
  it("mergeConditions : le vent seul ne change ni le plafond ni la visibilité", () => {
    const t = taf(p(0, 24), p(0, 24, { fcstChange: "TEMPO", visib: "", clouds: [], wspd: 30, wgst: 45 }));
    const [a, b] = [t.periods[0]!.conditions, t.periods[1]!.conditions];
    expect(mergeConditions(a, b)).toMatchObject({ ceiling: a.ceiling, visibility: a.visibility, category: "VFR", windSpeed: b.windSpeed });
  });
});
