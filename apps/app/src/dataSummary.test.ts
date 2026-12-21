import { describe, expect, it } from "vitest";
import { packSummary } from "./DataPanel";
import type { PackCountry } from "./dataPack";

const ds = (id: string, title: string, live = false) => ({ id, title, updatedAt: "2026-12-01T00:00:00Z", maxAgeHours: 24, live, source: "", licence: "", files: [] });
const fr: PackCountry = { code: "fr", name: "France", datasets: [ds("aero", "Espaces"), ds("obs", "Obstacles"), ds("weather", "Météo", true)] };
const now = Date.parse("2026-12-21T00:00:00Z");

describe("packSummary", () => {
  it("rien d'installé", () => {
    expect(packSummary(fr, { country: null, datasets: {} }, {}, now).state).toBe("none");
  });
  it("à jour, puis une donnée trop vieille ou manquante", () => {
    const fresh = { updatedAt: "2026-12-19T00:00:00Z" };
    expect(packSummary(fr, { country: "fr", datasets: { aero: fresh, obs: fresh } as never }, {}, now)).toEqual({ state: "ok", stale: [] });
    expect(packSummary(fr, { country: "fr", datasets: { aero: fresh, obs: { updatedAt: "2026-11-01T00:00:00Z" } } as never }, {}, now)).toEqual({ state: "warn", stale: ["Obstacles"] });
    expect(packSummary(fr, { country: "fr", datasets: { aero: fresh } as never }, {}, now).stale).toEqual(["Obstacles"]);
  });
  it("téléchargement en cours ou échec", () => {
    const inst = { country: "fr", datasets: {} };
    expect(packSummary(fr, inst, { aero: { state: "downloading", loaded: 1, total: 2, attempt: 1 } }, now).state).toBe("busy");
    expect(packSummary(fr, inst, { obs: { state: "error", message: "x" } }, now)).toEqual({ state: "error", stale: ["Obstacles"] });
  });
});
