import { Capacitor } from "@capacitor/core";

/**
 * Proposer d'installer le site comme une app (icône, plein écran), sur téléphone et tablette.
 * - Android (Chrome, Edge, Samsung…) : le navigateur annonce `beforeinstallprompt`, parfois après 30 s ; en attendant, la marche à suivre est écrite.
 * - iPhone, iPad : aucun moyen de lancer l'installation depuis la page, seule la marche à suivre est possible.
 */
export type InstallDevice = "ios" | "android";

/** Refus : on ne redemande pas avant 30 jours. */
export const SNOOZE_MS = 30 * 86_400_000;
export const INSTALL_KEY = "lim.install.v1";
const DONE = "installed";

/** Un iPad récent se présente comme un Mac : seul l'écran tactile le distingue. */
export function installDevice(userAgent: string, maxTouchPoints: number): InstallDevice | null {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ios";
  return /Android/.test(userAgent) ? "android" : null;
}

/** `saved` : « installed », ou la date du dernier refus (ms). */
export function shouldOfferInstall(saved: string | null, now: number): boolean {
  if (saved === DONE) return false;
  const at = Number(saved);
  return !(at > 0 && now >= at && now - at < SNOOZE_MS);
}

interface InstallPromptEvent extends Event { prompt(): Promise<unknown>; readonly userChoice: Promise<{ outcome: string }> }
let pending: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());
const save = (v: string) => { try { localStorage.setItem(INSTALL_KEY, v); } catch { /* stockage bloqué : la question reviendra */ } };

export const isInstalledApp = (): boolean => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Appareil où l'installation a un sens ici ; null dans l'app installée, l'APK, et sur l'ancienne adresse (elle installerait l'ancien site). */
export function installableDevice(): InstallDevice | null {
  if (Capacitor.isNativePlatform() || isInstalledApp() || location.hostname.endsWith("github.io")) return null;
  return installDevice(navigator.userAgent, navigator.maxTouchPoints);
}

export function installAsked(): boolean {
  try { return !shouldOfferInstall(localStorage.getItem(INSTALL_KEY), Date.now()); } catch { return true; }
}
export const snoozeInstall = (): void => save(String(Date.now()));

/** À appeler avant l'affichage : l'annonce du navigateur ne passe qu'une fois. */
export function watchInstall(): void {
  // Sur Android, l'app installée et le navigateur partagent leur mémoire : le site ouvert ensuite ne redemande plus.
  if (isInstalledApp()) save(DONE);
  window.addEventListener("beforeinstallprompt", (e) => {
    if (installableDevice() !== "android") return; // ordinateur : le navigateur garde son propre bouton
    e.preventDefault();
    pending = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => { save(DONE); pending = null; changed(); });
}

export const canPromptInstall = (): boolean => pending !== null;
export function onInstallChange(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }

/** Ouvre la fenêtre du navigateur ; vrai si l'utilisateur a accepté. Chaque annonce ne sert qu'une fois. */
export async function promptInstall(): Promise<boolean> {
  const e = pending;
  if (!e) return false;
  pending = null;
  try {
    await e.prompt();
    const ok = (await e.userChoice).outcome === "accepted";
    if (ok) save(DONE);
    return ok;
  } catch {
    return false;
  } finally {
    changed();
  }
}
