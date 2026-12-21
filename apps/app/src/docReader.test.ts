import { describe, expect, it } from "vitest";
import { anchorScroll, clampZoom, fitWidth } from "./DocReader";

describe("lecteur de document", () => {
  it("ouvre en page entière : la page tient en hauteur et en largeur", () => {
    expect(fitWidth({ w: 1000, h: 716 }, { w: 595, h: 842 })).toBeCloseTo((700 * 595) / 842, 6);
    expect(fitWidth({ w: 316, h: 900 }, { w: 595, h: 842 })).toBe(300);
    expect(fitWidth({ w: 0, h: 900 }, { w: 595, h: 842 })).toBe(0);
  });
  it("garde le point visé immobile en zoomant", () => {
    expect(anchorScroll({ left: 0, top: 100 }, { x: 50, y: 50 }, 2)).toEqual({ left: 50, top: 250 });
    expect(anchorScroll({ left: 0, top: 0 }, { x: 50, y: 50 }, 0.5)).toEqual({ left: 0, top: 0 });
  });
  it("borne le zoom", () => {
    expect(clampZoom(20)).toBe(8);
    expect(clampZoom(0.1)).toBe(0.2);
  });
});
