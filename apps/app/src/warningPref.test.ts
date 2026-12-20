import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSecretKey } from "./backup";
import { WARNING_KEY, loadWarningHidden, saveWarningHidden } from "./warningPref";

describe("avertissement de démarrage", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
  });
  it("affiché par défaut, masqué sur demande, réaffichable", () => {
    expect(loadWarningHidden()).toBe(false);
    saveWarningHidden(true);
    expect(loadWarningHidden()).toBe(true);
    saveWarningHidden(false);
    expect(loadWarningHidden()).toBe(false);
  });
  it("affiché si le stockage est bloqué", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("bloqué"); } });
    expect(loadWarningHidden()).toBe(false);
  });
  it("reste hors des sauvegardes", () => expect(isSecretKey(WARNING_KEY)).toBe(true));
});
