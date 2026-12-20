import { describe, expect, it } from "vitest";
import { gestureAxis, isPageSwipe, pinchZoom, zoomNotches } from "./mapGestures";

describe("gestes sur la carte", () => {
  it("un petit mouvement reste un appui, une diagonale n'est pas tranchée", () => {
    expect(gestureAxis(5, 8)).toBeNull();
    expect(gestureAxis(30, 30)).toBeNull();
  });
  it("sépare zoom et changement de page", () => {
    expect(gestureAxis(4, -30)).toBe("v");
    expect(gestureAxis(-30, 6)).toBe("h");
  });
  it("vers le haut zoome, vers le bas dézoome, cran par cran", () => {
    expect(zoomNotches(-39)).toBe(0);
    expect(zoomNotches(-40)).toBe(1);
    expect(zoomNotches(-110)).toBe(2);
    expect(zoomNotches(40)).toBe(-1);
    expect(Object.is(zoomNotches(10), 0)).toBe(true);
  });
  it("un glissement trop court ne change pas de page", () => {
    expect(isPageSwipe(44)).toBe(false);
    expect(isPageSwipe(-45)).toBe(true);
  });
  it("écarter les doigts deux fois plus = un niveau, avec des bornes", () => {
    expect(pinchZoom(8, 100, 200)).toBeCloseTo(9);
    expect(pinchZoom(17.5, 50, 800)).toBe(18);
    expect(pinchZoom(8, 0, 0)).toBe(8);
  });
});
