import { describe, expect, it } from "vitest";
import { changesToApply, emptyDoc, hasChanges, mergeSync, parseSyncDoc, sameContent, SyncFormatError, TOMBSTONE_TTL_MS, type SyncDoc } from "./syncCore";

const NOW = Date.UTC(2026, 11, 20);
const doc = (over: Partial<SyncDoc> = {}): SyncDoc => ({ ...emptyDoc(NOW), ...over });
const r = (id: string, updatedAt: number) => ({ id, updatedAt });

describe("fusion de deux appareils", () => {
  it("réunit les enregistrements des deux côtés", () => {
    const m = mergeSync(doc({ routes: [r("a", 1)] }), doc({ routes: [r("b", 2)], aircraft: [r("x", 3)] }), NOW);
    expect(m.routes.map((x) => x.id)).toEqual(["a", "b"]);
    expect(m.aircraft.map((x) => x.id)).toEqual(["x"]);
  });
  it("pour un même identifiant, la version la plus récente gagne, dans les deux sens", () => {
    const a = doc({ routes: [r("a", 5)] }), b = doc({ routes: [r("a", 9)] });
    expect(mergeSync(a, b, NOW).routes[0]!.updatedAt).toBe(9);
    expect(mergeSync(b, a, NOW).routes[0]!.updatedAt).toBe(9);
  });
  it("une suppression plus récente que la dernière modification l'emporte ; une modification postérieure fait revivre l'enregistrement", () => {
    const withTomb = (t: number) => doc({ tombstones: { routes: { a: t }, aircraft: {} } });
    expect(mergeSync(doc({ routes: [r("a", NOW - 50)] }), withTomb(NOW - 20), NOW).routes).toEqual([]);
    const revived = mergeSync(doc({ routes: [r("a", NOW - 10)] }), withTomb(NOW - 20), NOW);
    expect(revived.routes.map((x) => x.id)).toEqual(["a"]);
    expect(revived.tombstones.routes["a"]).toBeUndefined();
  });
  it("les suppressions de plus de 90 jours sont purgées", () => {
    const old = doc({ tombstones: { routes: { a: NOW - TOMBSTONE_TTL_MS - 1000 }, aircraft: { b: NOW - 1000 } } });
    const m = mergeSync(old, doc(), NOW);
    expect(m.tombstones.routes).toEqual({});
    expect(m.tombstones.aircraft).toEqual({ b: NOW - 1000 });
  });
  it("réglages horodatés : le plus récent gagne", () => {
    const m = mergeSync(doc({ settings: { plan: { ts: 5, value: { v: "ancien" } } } }), doc({ settings: { plan: { ts: 9, value: { v: "récent" } }, loads: { ts: 1, value: {} } } }), NOW);
    expect(m.settings.plan).toEqual({ ts: 9, value: { v: "récent" } });
    expect(m.settings.loads).toBeDefined();
  });
  it("idempotent : fusionner un document avec lui-même ne change rien", () => {
    const d = doc({ routes: [r("a", 1), r("b", 2)], aircraft: [r("x", 3)] });
    expect(sameContent(mergeSync(d, d, NOW), d)).toBe(true);
  });
});

describe("ce qu'il faut appliquer sur l'appareil", () => {
  it("ajoute ce qui manque, remplace ce qui est plus ancien, retire ce qui est supprimé", () => {
    const local = doc({ routes: [r("a", NOW - 100), r("gone", NOW - 90)], aircraft: [r("x", NOW - 100)] });
    const remote = doc({ routes: [r("a", NOW - 50), r("n", NOW - 60)], aircraft: [r("x", NOW - 100)], tombstones: { routes: { gone: NOW - 10 }, aircraft: {} } });
    const merged = mergeSync(local, remote, NOW);
    const c = changesToApply(local, merged);
    expect(c.put.routes.map((x) => x.id).sort()).toEqual(["a", "n"]);
    expect(c.remove.routes).toEqual(["gone"]);
    expect(c.put.aircraft).toEqual([]);
    expect(hasChanges(c)).toBe(true);
  });
  it("rien à appliquer quand l'appareil est déjà à jour", () => {
    const d = doc({ routes: [r("a", 1)] });
    expect(hasChanges(changesToApply(d, mergeSync(d, d, NOW)))).toBe(false);
  });
});

describe("lecture d'un document reçu", () => {
  it("accepte un document valide et refuse le reste avec un message clair", () => {
    const ok = parseSyncDoc(JSON.stringify(doc({ routes: [r("a", 1)] })));
    expect(ok.routes).toHaveLength(1);
    expect(() => parseSyncDoc("pas du json")).toThrow(SyncFormatError);
    expect(() => parseSyncDoc(JSON.stringify({ format: "autre", version: 1 }))).toThrow(/pas une synchronisation/);
    expect(() => parseSyncDoc(JSON.stringify({ ...doc(), version: 2 }))).toThrow(/version/);
    expect(() => parseSyncDoc(JSON.stringify({ ...doc(), routes: [{ id: 3 }] }))).toThrow(/invalide/);
  });
});
