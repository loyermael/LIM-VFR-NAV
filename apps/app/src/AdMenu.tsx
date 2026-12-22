import type { ReactNode } from "react";
import { Button } from "./ui/Button";
import { Icon, type IconName } from "./ui/Icon";
import { NotamRow, fieldNote, notamAge } from "./NotamTab";
import type { Notam, NotamSet } from "./notam";
import { NOTAM_STALE_MS, notamCoverage } from "./notamSofia";
import type { Airfield, UnitPrefs } from "@lim/core";
import { airfieldDetails } from "./aeroGeo";
import { t, type Key, type Lang } from "./i18n";
import type { DocRecord } from "./docStore";

/** Ce que montre le panneau d'un terrain : une seule chose à la fois. */
export type FieldView = "info" | "notam" | "weather";

/** Menu rond autour d'un terrain touché sur la carte : Direct, Infos, NOTAM, Route, Météo, VAC (sens horaire). */
export function AdMenu(p: {
  lang: Lang;
  airfield: Airfield;
  x: number;
  y: number;
  /** « download » : publiée, pas encore sur l'appareil ; « search » : liste des cartes pas encore lue ; « none » : pas de carte publiée. */
  vacState: "shown" | "hidden" | "uncalibrated" | "download" | "search" | "none";
  onDirect: () => void;
  /** NOTAM en vigueur sur ce terrain : nombre affiché sur le bouton (0 : rien, la page dit si c'est « aucun » ou « non reçu »). */
  notamCount: number;
  onView: (v: FieldView) => void;
  onVac: () => void;
  onAddToRoute: () => void;
  onClose: () => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const items: { key: string; label: string; icon: IconName; action: () => void; on?: boolean; off?: boolean; primary?: boolean }[] = [
    { key: "direct", label: T("ad.direct"), icon: "navigation", action: p.onDirect, primary: true },
    { key: "info", label: T("ad.info"), icon: "info", action: () => p.onView("info") },
    { key: "notam", label: p.notamCount > 0 ? `NOTAM (${p.notamCount})` : "NOTAM", icon: "scroll-text", action: () => p.onView("notam") },
    { key: "route", label: T("ad.route"), icon: "map-pin-plus", action: p.onAddToRoute },
    { key: "weather", label: T("ad.weather"), icon: "cloud", action: () => p.onView("weather") },
    { key: "vac", label: p.vacState === "none" ? T("ad.vacNoChart") : p.vacState === "download" ? T("ad.vacDownload") : p.vacState === "search" ? T("ad.vacSearch") : p.vacState === "shown" ? T("ad.vacHide") : T("ad.vac"), icon: p.vacState === "download" ? "download" : "map", action: p.onVac, on: p.vacState === "shown", off: p.vacState === "none" },
  ];
  return (
    <div className="fieldmenu" style={{ left: p.x, top: p.y }} role="menu" aria-label={`${p.airfield.icao ?? p.airfield.name}`}>
      <button className="fieldmenu-center" onClick={p.onClose} aria-label={T("close")}>{p.airfield.icao ?? "AD"}</button>
      {items.map((it, i) => (
        <button
          key={it.key}
          role="menuitem"
          className={`fieldmenu-btn fieldmenu-pos${i}${it.on ? " on" : ""}${it.off ? " dim" : ""}${it.primary ? " fieldmenu-main" : ""}`}
          onClick={it.action}
        >
          <span className="fieldmenu-icon"><Icon name={it.icon} size={24} /></span>
          <span className="fieldmenu-label">{it.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Panneau d'un terrain : Infos (pistes, fréquences, VAC), NOTAM ou Météo, selon le bouton touché. */
export function AdInfo(p: {
  lang: Lang;
  prefs: UnitPrefs;
  airfield: Airfield;
  exportedAtMs: number | null;
  nowMs: number;
  view: FieldView;
  /** Contenu de la vue Météo. */
  weather: ReactNode;
  docs: readonly DocRecord[];
  /** NOTAM en vigueur sur ce terrain (déjà filtrés), et le jeu complet (ce qui a été reçu, et quand). */
  notams: readonly Notam[];
  notamSet: NotamSet | null;
  onDirect: () => void;
  onOpenDoc: (id: string) => void;
  onClose: () => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const a = p.airfield;
  const d = airfieldDetails(a, p.prefs, p.exportedAtMs);
  const docs = p.docs.filter((x) => a.icao && x.icao === a.icao);
  const keys = ["Altitude", "Pistes", "Fréquences", "Accès"].filter((k) => d[k] !== undefined);
  return (
    <aside className="sheet fieldinfo" aria-label={a.icao ?? a.name}>
      <header>
        <h2>{a.icao ? `${a.icao} · ` : ""}{a.name}</h2>
        <div className="sheethead-actions">
          <Button role="primary" icon="navigation" onClick={p.onDirect}>{T("ad.direct")}</Button>
          <Button size="prep" icon="x" aria-label={T("close")} onClick={p.onClose} />
        </div>
      </header>
      {p.view === "info" && <dl>
        {keys.map((k) => (
          <div key={k} className={k === "Pistes" ? "kind-piste" : undefined}>
            <dt>{k === "Pistes" ? <Icon name="runway" size={16} /> : k === "Fréquences" ? <Icon name="radio" size={16} /> : k === "Altitude" ? <Icon name="mountain" size={16} /> : null}{k}</dt>
            <dd>
              {k === "Pistes" || k === "Fréquences"
                ? (d[k] ?? "").split(" · ").map((line, j) => <span key={j} className={line.includes("★") ? "dd-line dd-main" : "dd-line"}>{line.includes("★") ? <>{line.replace("★", "").trim()} <Icon name="star" size={16} filled /></> : line}</span>)
                : d[k]}
            </dd>
          </div>
        ))}
      </dl>}

      {p.view === "weather" && <><h3 className="h-icon"><Icon name="cloud" size={16} />{T("ad.weather")}</h3>{p.weather}</>}

      {p.view === "notam" && <h3 className="h-icon"><Icon name="scroll-text" size={16} />NOTAM{p.notams.length > 0 ? ` (${p.notams.length})` : ""}</h3>}
      {p.view === "notam" && (() => {
        const icao = p.airfield.icao;
        const note = icao ? fieldNote(p.notamSet, icao) : null;
        const at = icao && !note ? notamCoverage(p.notamSet, [icao]).atMs : null;
        return (
          <>
            {p.notams.length > 0 && <div className="ntlist">{p.notams.map((n) => <NotamRow key={n.id} lang={p.lang} n={n} nowMs={p.nowMs} />)}</div>}
            <p className={at !== null && p.nowMs - at > NOTAM_STALE_MS ? "wx-old" : "muted small"}>
              {note ? T(note.key) : at === null ? T("notam.fieldUnlisted") : `${p.notams.length === 0 ? `${T("notam.noneAd")} ` : ""}${T("notam.fetched").replace("{age}", notamAge(at, p.nowMs))} (SOFIA).`}
            </p>
          </>
        );
      })()}

      {p.view === "info" && <>
      <h3 className="h-icon"><Icon name="map" size={16} />{T("ad.vacTitle")}</h3>
      {docs.length === 0 && <p className="muted small">{T("ad.noVac")}</p>}
      {docs.map((x) => (
        <button className="row" key={x.id} onClick={() => p.onOpenDoc(x.id)}>
          {x.name}{x.georef ? ` · ${T("dc.geo.badge")}` : ""}
        </button>
      ))}
      </>}
    </aside>
  );
}
