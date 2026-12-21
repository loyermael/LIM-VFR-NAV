import { describe, expect, it } from "vitest";
import { BackupError, buildBackup, parseBackup } from "./backup";

const ok = () => JSON.stringify(buildBackup({ routes: [{ id: "r1" }], aircraft: [{ id: "a1" }], tracks: [] }, { "lim.perf.v1": "{}" }, 5));

describe("sauvegarde", () => {
  it("aller-retour : ce qui est écrit est relu à l'identique", () => {
    const b = parseBackup(ok());
    expect(b.stores.routes).toEqual([{ id: "r1" }]);
    expect(b.stores.aircraft).toEqual([{ id: "a1" }]);
    expect(b.stores.tracks).toEqual([]);
    expect(b.local).toEqual({ "lim.perf.v1": "{}" });
    expect(b.createdAt).toBe(5);
  });
  it("n'annonce jamais des données ou des zones hors ligne restées sur l'autre appareil, même dans un ancien fichier", () => {
    const local = { "lim.datapack.v1": "{}", "lim.areas.v1": "[]", "lim.dataurl.v1": "https://x", "lim.notam.apiKey": "k", "lim.theme.v1": "night" };
    expect(parseBackup(JSON.stringify(buildBackup({ routes: [], aircraft: [], tracks: [] }, local, 1))).local).toEqual({ "lim.theme.v1": "night" });
  });
  it("sections absentes : vides ; réglages hors « lim.* » ou non textuels écartés", () => {
    const b = parseBackup(JSON.stringify({ format: "lim-vfr-nav-backup", version: 1, local: { "lim.x": "1", autre: "2", "lim.y": 3 } }));
    expect(b.stores.routes).toEqual([]);
    expect(b.local).toEqual({ "lim.x": "1" });
  });
  it.each([
    ["pas du json", "illisible"],
    [JSON.stringify({ format: "autre", version: 1 }), "pas une sauvegarde"],
    [JSON.stringify(null), "pas une sauvegarde"],
    [JSON.stringify({ format: "lim-vfr-nav-backup", version: 2 }), "version"],
    [JSON.stringify({ format: "lim-vfr-nav-backup", version: 1, stores: { routes: "x" } }), "invalide"],
    [JSON.stringify({ format: "lim-vfr-nav-backup", version: 1, stores: { routes: [{ nom: "sans id" }] } }), "identifiant"],
  ])("refuse %s", (text, msg) => {
    expect(() => parseBackup(text)).toThrow(BackupError);
    expect(() => parseBackup(text)).toThrow(msg);
  });
});

import { backupStatus } from "./backup";
describe("ancienneté de la dernière sauvegarde", () => {
  const now = Date.UTC(2026, 11, 20);
  it("jamais, récente, ancienne (plus de 30 jours)", () => {
    expect(backupStatus(null, now)).toEqual({ level: "never", days: null });
    expect(backupStatus(now - 3 * 86_400_000, now)).toEqual({ level: "ok", days: 3 });
    expect(backupStatus(now - 31 * 86_400_000, now)).toEqual({ level: "old", days: 31 });
  });
});
