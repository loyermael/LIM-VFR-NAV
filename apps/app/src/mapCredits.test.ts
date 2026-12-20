import { describe, expect, it } from "vitest";
import { AERO_ATTRIBUTION, IGN_ATTRIBUTION } from "./baseMaps";
import { CREDIT_MS, mapCredits } from "./mapCredits";

describe("crédits des cartes", () => {
  it("cite la source de chaque carte affichée", () => {
    expect(mapCredits({ base: "aero", relief: false }, false)).toEqual([AERO_ATTRIBUTION]);
    expect(mapCredits({ base: "plan", relief: true }, false)).toEqual([IGN_ATTRIBUTION]);
    expect(mapCredits({ base: "aero", relief: true }, true)).toEqual([AERO_ATTRIBUTION, IGN_ATTRIBUTION, "© RainViewer"]);
    expect(mapCredits({ base: "none", relief: false }, false)).toEqual([]);
  });
  it("cite OpenStreetMap et reste affiché au moins 5 s", () => {
    expect(AERO_ATTRIBUTION).toContain("OpenStreetMap");
    expect(CREDIT_MS).toBeGreaterThanOrEqual(5000);
  });
});
