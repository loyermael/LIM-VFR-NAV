import { expect, it } from "vitest";
import { waitForTap } from "./geoPermission";

it("la question de position attend l'appui du pilote, sauf si elle a déjà marché ici", () => {
  const g = (state: "granted" | "prompt" | "denied" | null, ready = true) => ({ state, ready });
  expect(waitForTap(g(null, false), true, false)).toBe(true); // état pas encore lu
  expect(waitForTap(g("prompt"), false, false)).toBe(true);
  expect(waitForTap(g("prompt"), false, true)).toBe(false);
  expect(waitForTap(g("prompt"), true, false)).toBe(false);
  expect(waitForTap(g("granted"), false, false)).toBe(false);
  expect(waitForTap(g("denied"), false, false)).toBe(false);
  expect(waitForTap(g(null), false, false)).toBe(false); // navigateur qui ne sait pas répondre
});
