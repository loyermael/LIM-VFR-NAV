import { describe, expect, it } from "vitest";
import { allSummary, countryName, offlineSummary, packSummary } from "./DataPanel";
import type { PackCountry } from "./dataPack";

const ds = (id: string, title: string, live = false) => ({ id, title, updatedAt: "2026-12-01T00:00:00Z", maxAgeHours: 24, live, source: "", licence: "", files: [] });
const fr: PackCountry = { code: "fr", name: "France", datasets: [ds("aero", "Espaces"), ds("obs", "Obstacles"), ds("weather", "Météo", true)] };
const now = Date.parse("2026-12-21T00:00:00Z");

describe("packSummary", () => {
  it("rien d'installé", () => {
    expect(packSummary(fr, { countries: [], datasets: {} }, {}, now).state).toBe("none");
  });
  it("à jour, puis une donnée trop vieille ou manquante", () => {
    const fresh = { updatedAt: "2026-12-19T00:00:00Z" };
    expect(packSummary(fr, { countries: ["fr"], datasets: { aero: fresh, obs: fresh } as never }, {}, now)).toEqual({ state: "ok", stale: [] });
    expect(packSummary(fr, { countries: ["fr"], datasets: { aero: fresh, obs: { updatedAt: "2026-11-01T00:00:00Z" } } as never }, {}, now)).toEqual({ state: "warn", stale: ["Obstacles"] });
    expect(packSummary(fr, { countries: ["fr"], datasets: { aero: fresh } as never }, {}, now).stale).toEqual(["Obstacles"]);
  });
  it("téléchargement en cours ou échec", () => {
    const inst = { countries: ["fr"], datasets: {} };
    expect(packSummary(fr, inst, { aero: { state: "downloading", loaded: 1, total: 2, attempt: 1 } }, now).state).toBe("busy");
    expect(packSummary(fr, inst, { obs: { state: "error", message: "x" } }, now)).toEqual({ state: "error", stale: ["Obstacles"] });
  });
});

describe("plusieurs pays", () => {
  const es: PackCountry = { ...fr, code: "es", name: "Espagne" };
  const fresh = { updatedAt: "2026-12-19T00:00:00Z", checkedAt: 1 };
  const inst = { countries: ["fr", "es"], datasets: { aero: fresh, obs: fresh, "aero@es": fresh } };
  it("chaque pays est jugé sur ses propres données ; la bande nomme le pays en cause", () => {
    expect(packSummary(fr, inst, {}, now).state).toBe("ok");
    expect(packSummary(es, inst, {}, now)).toEqual({ state: "warn", stale: ["Obstacles"] });
    expect(allSummary([{ name: "France", sum: packSummary(fr, inst, {}, now) }, { name: "Espagne", sum: packSummary(es, inst, {}, now) }])).toEqual({ state: "warn", stale: ["Obstacles (Espagne)"] });
    expect(allSummary([])).toEqual({ state: "none", stale: [] });
  });
  it("un téléchargement espagnol ne marque pas la France", () => {
    expect(packSummary(fr, inst, { "aero@es": { state: "installing" } }, now).state).toBe("ok");
  });
  it("nom du pays selon la langue", () => {
    expect(countryName(es, "fr")).toBe("Espagne");
    expect(countryName(es, "en")).toBe("Spain");
  });
});

it("hors ligne : ce qui est installé est dit, avec la date la plus ancienne (hors météo)", () => {
  const at = (updatedAt: string) => ({ updatedAt, checkedAt: 1 });
  const datasets = { airspaces: at("2026-12-20T00:00:00Z"), "airspaces@es": at("2026-12-10T00:00:00Z"), weather: at("2026-01-01T00:00:00Z") };
  expect(offlineSummary({ countries: ["fr", "es"], datasets }, now)).toEqual({ countries: ["fr", "es"], oldest: "2026-12-10T00:00:00Z", stale: false });
  expect(offlineSummary({ countries: ["fr"], datasets: { airspaces: at("2026-11-01T00:00:00Z") } }, now)?.stale).toBe(true);
  expect(offlineSummary({ countries: [], datasets: { weather: at("2026-12-20T00:00:00Z") } }, now)).toBeNull();
});
