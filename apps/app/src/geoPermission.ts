import { useEffect, useState } from "react";

/** Autorisation de position donnée au site ; null si le navigateur ne sait pas le dire. */
export type GeoState = "granted" | "prompt" | "denied" | null;

const OK_KEY = "lim.geo.ok.v1";
/** La position a déjà marché ici : l'app peut la relancer seule à l'ouverture. */
export function geoWorked(): boolean { try { return localStorage.getItem(OK_KEY) === "1"; } catch { return false; } }
export function saveGeoWorked(ok: boolean): void { try { if (ok) localStorage.setItem(OK_KEY, "1"); else localStorage.removeItem(OK_KEY); } catch { /* stockage bloqué */ } }

/**
 * Faut-il attendre l'appui du pilote avant de demander la position ? Oui tant que la question n'a jamais été posée : lancée sans appui,
 * certains téléphones l'ignorent en silence, et l'appui suivant n'ouvre alors plus aucune fenêtre.
 */
export const waitForTap = (geo: { state: GeoState; ready: boolean }, worked: boolean, asked: boolean): boolean => !geo.ready || (geo.state === "prompt" && !worked && !asked);

/**
 * Autorisation actuelle, relue quand elle change et au retour dans l'app (l'utilisateur revient des réglages du téléphone).
 * `checks` augmente à chaque relecture : elle permet de réessayer une fois par retour, jamais en boucle.
 */
export function useGeoPermission(): { state: GeoState; checks: number; ready: boolean } {
  const [geo, setGeo] = useState<{ state: GeoState; checks: number; ready: boolean }>({ state: null, checks: 0, ready: false });
  useEffect(() => {
    let live = true;
    let perm: PermissionStatus | null = null;
    const read = () => { const p = perm; if (live && p) setGeo((g) => ({ state: p.state, checks: g.checks + 1, ready: true })); };
    const ask = async () => {
      try {
        const p = await navigator.permissions.query({ name: "geolocation" });
        perm?.removeEventListener("change", read);
        if (!live) return;
        perm = p;
        p.addEventListener("change", read);
        read();
      } catch { if (live) setGeo((g) => (g.ready ? g : { ...g, ready: true })); /* API absente : l'erreur du GPS suffit */ }
    };
    const back = () => { if (document.visibilityState === "visible") void ask(); };
    void ask();
    document.addEventListener("visibilitychange", back);
    return () => { live = false; perm?.removeEventListener("change", read); document.removeEventListener("visibilitychange", back); };
  }, []);
  return geo;
}

/** Demande la position depuis un appui (certains téléphones n'affichent la question qu'ainsi). Faux si c'est refusé. */
export const askPosition = (): Promise<boolean> => new Promise((done) => {
  if (!("geolocation" in navigator)) { done(false); return; }
  // Un délai dépassé ou un signal absent n'est pas un refus.
  navigator.geolocation.getCurrentPosition(() => done(true), (e) => done(e.code !== e.PERMISSION_DENIED), { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 });
});
