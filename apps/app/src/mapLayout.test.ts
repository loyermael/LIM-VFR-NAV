import { describe, expect, it } from "vitest";
import { mapControls, sheetCoversControls } from "./mapLayout";

describe("boutons de carte au-dessus d'un panneau", () => {
  it("tout est visible sans panneau", () => expect(mapControls(null)).toBe("all"));
  it("réduit la colonne au lieu de couper un bouton", () => {
    expect(mapControls(357)).toBe("view");
    expect(mapControls(320)).toBe("view");
    expect(mapControls(319)).toBe("center");
    expect(mapControls(192)).toBe("center");
    expect(mapControls(191)).toBe("none");
  });
  it("ne bouge rien quand le panneau est rangé à droite", () => {
    expect(sheetCoversControls(0, 0)).toBe(true);
    expect(sheetCoversControls(560, 0)).toBe(false);
  });
});
