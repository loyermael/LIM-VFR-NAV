import { describe, expect, it } from "vitest";
import { bottomBar, lineFields, nextFlightLatch } from "./flightBar";

describe("bandeau de vol", () => {
  it("complet sur la carte, une ligne ailleurs en vol, rien ailleurs au sol", () => {
    expect(bottomBar(true, false)).toBe("grid");
    expect(bottomBar(true, true)).toBe("grid");
    expect(bottomBar(false, true)).toBe("line");
    expect(bottomBar(false, false)).toBe("none");
  });
  it("ligne de vol : prochain point, distance et altitude ; sans point visé, vitesse, route et altitude", () => {
    expect(lineFields(true)).toEqual(["wpt", "dist", "alt"]);
    expect(lineFields(false)).toEqual(["gs", "trk", "alt"]);
  });
  it("reste en vol quand le GPS se perd, devient faible ou ne donne plus de vitesse", () => {
    expect(nextFlightLatch(true, false, "lost", 0)).toBe(true);
    expect(nextFlightLatch(true, false, "stale", 5)).toBe(true);
    expect(nextFlightLatch(true, false, "ok", null)).toBe(true);
  });
  it("se termine avec un GPS correct et une vitesse faible ; ne démarre pas sans vol", () => {
    expect(nextFlightLatch(true, false, "ok", 3)).toBe(false);
    expect(nextFlightLatch(false, false, "lost", null)).toBe(false);
    expect(nextFlightLatch(false, true, "ok", 45)).toBe(true);
  });
});
