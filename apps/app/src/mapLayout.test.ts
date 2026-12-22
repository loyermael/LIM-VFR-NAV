import { describe, expect, it } from "vitest";
import { mapControls, sheetCoversControls, vectorLabelOffset, vectorLabels } from "./mapLayout";

describe("boutons de carte au-dessus d'un panneau", () => {
  it("tout est visible sans panneau", () => expect(mapControls(null)).toBe("all"));
  it("réduit la colonne au lieu de couper un bouton", () => {
    expect(mapControls(384)).toBe("all");
    expect(mapControls(383)).toBe("center");
    expect(mapControls(192)).toBe("center");
    expect(mapControls(191)).toBe("none");
  });
  it("ne bouge rien quand le panneau est rangé à droite", () => {
    expect(sheetCoversControls(0, 0)).toBe(true);
    expect(sheetCoversControls(560, 0)).toBe(false);
  });
});

describe("repères de temps devant l'avion", () => {
  it("retire l'étiquette qui toucherait l'avion ou sa voisine du même côté", () => {
    expect(vectorLabels([60, 120, 300])).toEqual([true, true, true]);
    expect(vectorLabels([17, 34, 85])).toEqual([false, true, true]);
    expect(vectorLabels([30, 60, 70])).toEqual([false, true, true]);
    expect(vectorLabels([2, 4, 10])).toEqual([false, false, false]);
    expect(vectorLabels([])).toEqual([]);
  });
  it("pose l'étiquette à côté de la ligne, en alternant les côtés", () => {
    expect(vectorLabelOffset(0, 1)).toEqual([34, 0]);
    expect(vectorLabelOffset(0, -1)[0]).toBe(-34);
    expect(vectorLabelOffset(90, 1)).toEqual([0, 21]);
  });
});
