import { useEffect, useState } from "react";

/** Autorisation de position donnée au site ; null si le navigateur ne sait pas le dire. */
export type GeoState = "granted" | "prompt" | "denied" | null;

/**
 * Autorisation actuelle, relue quand elle change et au retour dans l'app (l'utilisateur revient des réglages du téléphone).
 * `checks` augmente à chaque relecture : elle permet de réessayer une fois par retour, jamais en boucle.
 */
export function useGeoPermission(): { state: GeoState; checks: number } {
  const [geo, setGeo] = useState<{ state: GeoState; checks: number }>({ state: null, checks: 0 });
  useEffect(() => {
    let live = true;
    let perm: PermissionStatus | null = null;
    const read = () => { const p = perm; if (live && p) setGeo((g) => ({ state: p.state, checks: g.checks + 1 })); };
    const ask = async () => {
      try {
        const p = await navigator.permissions.query({ name: "geolocation" });
        perm?.removeEventListener("change", read);
        if (!live) return;
        perm = p;
        p.addEventListener("change", read);
        read();
      } catch { /* API absente : l'erreur du GPS suffit */ }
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
