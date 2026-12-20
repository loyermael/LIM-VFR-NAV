import { useEffect, useState } from "react";
import { CREDIT_MS, OSM_COPYRIGHT_URL } from "../mapCredits";

/** Crédit des cartes : quelques secondes au démarrage ou au changement de fond (donner `key={text}`), puis il disparaît. */
export function MapCredit({ text }: { text: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setShown(false), CREDIT_MS);
    return () => clearTimeout(id);
  }, []);
  return shown && text ? <a className="mapcredit" href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{text}</a> : null;
}
