import { describe, expect, it } from "vitest";

// Les bloqueurs de publicité cachent les éléments dont la classe ressemble à « ad… » (adbtn, adcenter, adinfo, ad-head…) :
// le menu des aérodromes était ouvert mais invisible. Pour un aérodrome, écrire « field… ».
const files = import.meta.glob(["./**/*.tsx", "./**/*.css"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const ALLOWED = new Set(["addrow"]);
const suspect = (c: string) => /(^|[-_])ads?($|[-_])|^ad[a-z]/i.test(c) && !ALLOWED.has(c);

describe("noms de classes et bloqueurs de publicité", () => {
  it("reconnaît les noms à risque", () => {
    expect(["adbtn", "admenu", "ad-head", "notam-ad", "ads"].every(suspect)).toBe(true);
    expect(["fieldmenu", "head", "badge", "addrow", "load"].some(suspect)).toBe(false);
  });
  it("aucun n'est utilisé", () => {
    expect(Object.keys(files).length).toBeGreaterThan(20);
    const bad: string[] = [];
    for (const [path, src] of Object.entries(files)) {
      const names = path.endsWith(".css")
        ? [...src.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!)
        : [...src.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].flatMap((m) => (m[1] ?? m[2] ?? "").split(/[^\w-]+/));
      for (const n of names) if (suspect(n)) bad.push(`${path} : ${n}`);
    }
    expect(bad).toEqual([]);
  });
});
