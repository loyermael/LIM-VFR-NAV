import { describe, expect, it } from "vitest";
import { docKey, pushRecent, replacedIds, type DocLite } from "./docLibrary";

const d = (id: string, name: string, addedAt: number, icao = "LFBI", kind: DocLite["kind"] = "vac"): DocLite => ({ id, name, kind, icao, addedAt });

describe("docLibrary", () => {
  it("rapproche deux éditions d'un même document", () => {
    expect(docKey(d("a", "LFBI VAC 2026-09", 1))).toBe(docKey(d("b", "LFBI VAC 2026-13", 2)));
    expect(docKey(d("a", "Données", 1))).not.toBe(docKey(d("b", "Atterrissage", 1)));
  });
  it("garde seulement la plus récente de chaque groupe", () => {
    const r = replacedIds([d("old", "VAC 09", 1), d("new", "VAC 13", 5), d("mid", "VAC 11", 3), d("other", "Données", 1)]);
    expect([...r].sort()).toEqual(["mid", "old"]);
  });
  it("ne touche pas aux documents sans terrain ni aux types différents", () => {
    expect(replacedIds([d("a", "Manuel", 1, ""), d("b", "Manuel", 2, "")]).size).toBe(0);
    expect(replacedIds([d("a", "Travaux", 1, "LFBI", "sup"), d("b", "Travaux", 2, "LFBI", "vac")]).size).toBe(0);
  });
  it("met le dernier document ouvert en tête, trois au plus", () => {
    expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(pushRecent(["a", "b", "c"], "d")).toEqual(["d", "a", "b"]);
  });
});

import { guessKind } from "./docStore";
describe("guessKind", () => {
  it("ne prend pas un mot comme « list » pour un terrain", () => {
    expect(guessKind("Check-list avion.pdf").icao).toBe("");
    expect(guessKind("LFBI VAC.pdf")).toEqual({ kind: "vac", icao: "LFBI" });
  });
});
