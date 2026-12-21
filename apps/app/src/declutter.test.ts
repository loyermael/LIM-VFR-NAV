import { describe, expect, it } from "vitest";
import { parseOpenAipAirfields, parseOpenAipAirspaces } from "@lim/core";
import { airfieldLevel, airspaceLevel, detailLevel } from "./declutter";

const asp = (type: number, icaoClass: number, size: number, over: Record<string, unknown> = {}) => parseOpenAipAirspaces([{
  _id: `${type}-${icaoClass}-${size}`, name: "Z TEST", type, icaoClass, geometry: { type: "Polygon", coordinates: [[[2, 45], [2 + size, 45], [2 + size, 45 + size], [2, 45 + size], [2, 45]]] },
  lowerLimit: { value: 0, unit: 1, referenceDatum: 0 }, upperLimit: { value: 65, unit: 6, referenceDatum: 2 }, ...over,
}]).items[0]!;

describe("carte allégée", () => {
  it("à l'échelle du vol, tout est dessiné", () => {
    expect(detailLevel(7.6)).toBe(2);
    expect(detailLevel(12)).toBe(2);
    expect(detailLevel(7.59)).toBe(1);
    expect(detailLevel(5)).toBe(0);
  });
  it("de loin : grands espaces contrôlés et très grandes zones réglementées", () => {
    expect(airspaceLevel(asp(7, 3, 1))).toBe(0);
    expect(airspaceLevel(asp(1, 8, 1.5))).toBe(0);
    expect(airspaceLevel(asp(7, 3, 0.3))).toBe(1);
    expect(airspaceLevel(asp(1, 8, 0.5))).toBe(1);
  });
  it("petites zones, planeurs et SIV : seulement à l'échelle du vol", () => {
    expect(airspaceLevel(asp(1, 8, 0.05))).toBe(2);
    expect(airspaceLevel(asp(21, 8, 1))).toBe(2);
    expect(airspaceLevel(asp(33, 8, 2))).toBe(2);
  });
  it("terrains : les longues pistes en dur d'abord, les terrains sans code en dernier", () => {
    const apt = (icaoCode: string | undefined, length: number, comp: number) => parseOpenAipAirfields([{ _id: "t", name: "T", icaoCode, type: 2, geometry: { type: "Point", coordinates: [2, 46] }, runways: [{ designator: "09", trueHeading: 90, dimension: { length: { value: length, unit: 0 }, width: { value: 30, unit: 0 } }, surface: { composition: [comp], mainComposite: comp } }] }]).items[0]!;
    expect(airfieldLevel(apt("LFXX", 2800, 0))).toBe(0);
    expect(airfieldLevel(apt("LFXX", 1200, 0))).toBe(1);
    expect(airfieldLevel(apt("LFXX", 800, 2))).toBe(2);
    expect(airfieldLevel(apt(undefined, 2800, 0))).toBe(2);
  });
});
