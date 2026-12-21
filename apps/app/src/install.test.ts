import { describe, expect, it } from "vitest";
import { isDeviceKey } from "./backup";
import { INSTALL_KEY, SNOOZE_MS, installDevice, shouldOfferInstall } from "./install";

describe("proposer l'installation", () => {
  it("téléphones et tablettes seulement, iPad compris même s'il se présente comme un Mac", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
    expect(installDevice(mac, 5)).toBe("ios");
    expect(installDevice(mac, 0)).toBeNull();
    expect(installDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe("ios");
    expect(installDevice("Mozilla/5.0 (Linux; Android 15; SM-X700) Chrome/140.0", 5)).toBe("android");
    expect(installDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0", 10)).toBeNull();
  });
  it("jamais une fois installée ; après un refus, 30 jours de silence", () => {
    const now = 1_800_000_000_000;
    expect(shouldOfferInstall(null, now)).toBe(true);
    expect(shouldOfferInstall("installed", now)).toBe(false);
    expect(shouldOfferInstall(String(now - 1000), now)).toBe(false);
    expect(shouldOfferInstall(String(now - SNOOZE_MS), now)).toBe(true);
    expect(shouldOfferInstall("abîmé", now)).toBe(true);
  });
  it("reste hors des sauvegardes", () => expect(isDeviceKey(INSTALL_KEY)).toBe(true));
});
