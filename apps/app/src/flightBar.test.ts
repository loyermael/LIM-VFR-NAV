import { describe, expect, it } from "vitest";
import { arrivalMs, bottomBar, clockText, isBarSwipe, lineFields, nextFlightLatch } from "./flightBar";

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

describe("jeux de chiffres", () => {
  it("un glissement franc et horizontal change de jeu, pas un toucher ni un geste vertical", () => {
    expect(isBarSwipe(-120, 10)).toBe(true);
    expect(isBarSwipe(120, 10)).toBe(true);
    expect(isBarSwipe(8, 2)).toBe(false);
    expect(isBarSwipe(60, 80)).toBe(false);
  });
  it("heures UTC et locale", () => {
    const ms = new Date(2026, 5, 1, 9, 5).getTime();
    expect(clockText(ms, false)).toBe("09:05");
    expect(clockText(Date.UTC(2026, 5, 1, 7, 4), true)).toBe("07:04");
  });
  it("arrivée : point visé puis branches suivantes à la vitesse du moment ; rien sans vitesse", () => {
    expect(arrivalMs(1000, 600, 50, 30_000)).toBe(1000 + 1_200_000);
    expect(arrivalMs(0, null, 50, 0)).toBeNull();
    expect(arrivalMs(0, 10, null, 0)).toBeNull();
    expect(arrivalMs(0, 10, 0, 0)).toBeNull();
    expect(arrivalMs(0, 10, 8, 0)).toBeNull();
  });
});
