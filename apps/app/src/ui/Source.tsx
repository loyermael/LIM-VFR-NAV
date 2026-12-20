const LINKS = {
  SIA: "https://www.sia.aviation-civile.gouv.fr/",
  SOFIA: "https://sofia-briefing.aviation-civile.gouv.fr/",
  Aeroweb: "https://aviation.meteo.fr/",
} as const;

/** Une seule ligne en bas d'écran : d'où viennent les données et où trouver l'information officielle. */
export function Source(p: { text: string; links: readonly (keyof typeof LINKS)[]; or: string }) {
  return (
    <p className="src">
      {p.text}{" "}
      {p.links.map((k, i) => <span key={k}>{i > 0 && ` ${p.or} `}<a href={LINKS[k]} target="_blank" rel="noreferrer">{k}</a></span>)}
    </p>
  );
}
