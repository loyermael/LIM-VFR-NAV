import { describe, expect, it } from "vitest";
import { NIGHT_LAND, nightHex, nightPixels, nightValue } from "./mapNight";

const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

describe("carte de nuit", () => {
  it("le blanc du jour devient la couleur du sol", () => expect(nightHex("#ffffff")).toBe(NIGHT_LAND));
  it("les textes et limites d'espaces restent lisibles (4,5:1) sur le sol et sur la mer", () => {
    for (const c of ["#1b3f9a", "#e8412a", "#e0202a", "#e8202a", "#1f7a3a", "#222222", "#3a3a3a", "#8c8c8c", "#1d46a6", "#1a1a2e", "#c8183a"])
      for (const bg of [NIGHT_LAND, nightHex("#cfe8f4")]) expect(contrast(nightHex(c), bg), `${c} sur ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it("les textes restent lisibles sur les teintes de relief et les forêts", () => {
    for (const bg of ["#fffce6", "#fff4cf", "#ffeaaa", "#ffe1a5", "#fccc93", "#eaf6fd", "#e2eedd"])
      for (const c of ["#1b3f9a", "#e8412a", "#222222"]) expect(contrast(nightHex(c), nightHex(bg)), `${c} sur ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it("garde la teinte : bleu reste bleu, rouge reste rouge", () => {
    const ch = (h: string) => [1, 3, 5].map((i) => parseInt(nightHex(h).slice(i, i + 2), 16)) as [number, number, number];
    const blue = ch("#1b3f9a"), red = ch("#e8412a");
    expect(blue[2]).toBeGreaterThan(blue[0]);
    expect(red[0]).toBeGreaterThan(red[1]);
    expect(red[0]).toBeGreaterThan(red[2]);
  });
  it("convertit les couleurs dans une expression sans toucher au reste", () => {
    expect(nightValue(["match", ["get", "sty"], "ca", "#ffffff", 12, "ce", "#ffffff"])).toEqual(["match", ["get", "sty"], "ca", NIGHT_LAND, 12, "ce", NIGHT_LAND]);
  });
  it("garde la transparence des symboles", () => {
    expect([...nightPixels(new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 128]))]).toEqual([0x1b, 0x22, 0x26, 0, 0x1b, 0x22, 0x26, 128]);
  });
});
