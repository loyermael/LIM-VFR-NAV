import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { Answer } from "./ui/Answer";
import { InfoTip } from "./ui/InfoTip";
import { Source } from "./ui/Source";
import { useMemo, useState, type ReactNode } from "react";
import { ageMinutes, distance, formatQuantity, latestMetarByStation, latestTafByStation, METAR_STALE_MINUTES, nmToMeters, nauticalMiles, sigmetsAlongRoute, stationsNearRoute, tafPeriodsAt, tafStatus, unitLabel, type Conditions, type LatLon, type Metar, type Taf, type TafPeriod, type UnitPrefs, type Sigmet } from "@lim/core";
import { t, type Key, type Lang } from "./i18n";
import type { RouteRecord } from "./routeEdit";
import type { MetarSet, SigmetSet, TafSet } from "./wxData";
import {
  ageText, cloudsText, ceilingText, hazardLabel, levelsText, temperatureText, utcDateTime, utcRange, utcTime, visibilityText, windText, stationName, worstCategory, type CategoryEntry,
} from "./wxFormat";

/** Données au-delà de cet âge : l'ensemble est à actualiser (les messages eux-mêmes se périment plus vite). JUGÉ. */
const DATASET_STALE_MIN = 180;
const CORRIDOR_NM = 25;

export interface WxCommon {
  lang: Lang;
  prefs: UnitPrefs;
  route: RouteRecord | null;
  gps: LatLon | null;
  nowMs: number;
  metars: MetarSet | null;
  tafs: TafSet | null;
  sigmets: SigmetSet | null;
  /** Fenêtre du vol (ms UTC) : départ prévu et arrivée estimée. */
  window: { startMs: number; endMs: number };
  problems: string[];
  busy: boolean;
  onImport: (files: File[]) => void;
  /** Relance le téléchargement automatique des données (Données → Pays). */
  onRefresh: () => void;
  refreshing: boolean;
  onOpenData: () => void;
  /** Passe sur la carte en mode tracé. */
  onDrawRoute: () => void;
}

const CAT_ICON = { VFR: "circle-check", MVFR: "diamond-alert", IFR: "triangle-alert", LIFR: "triangle-alert" } as const;
/** Catégorie de vol : forme + couleur + mot (VFR ● vert, MVFR ◆ orange, IFR ▲ rouge). */
export const Category = ({ c }: { c: Conditions["category"] }) => (
  <span className={`cat cat-${c ?? "none"}`}>{c && c in CAT_ICON && <Icon name={CAT_ICON[c as keyof typeof CAT_ICON]} size={16} />}{c ?? "?"}</span>
);

/** État des données météo (âge, actualisation) ; l'import de fichiers n'est plus qu'un secours replié. */
export function WxSource(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const sets = [p.metars, p.tafs, p.sigmets].filter((s) => s !== null);
  const oldest = sets.length ? Math.min(...sets.map((s) => s.meta.fetchedAtMs)) : null;
  const age = oldest === null ? null : ageMinutes(oldest, p.nowMs);
  return (
    <div className="wx-source">
      {sets.length === 0 ? (
        <>
          <p className="muted">{T("wxd.none")}</p>
          <div className="choices"><Button role="primary" onClick={p.onOpenData}>{T("wxd.goData")}</Button></div>
        </>
      ) : (
        <div className="wx-fresh">
          <span className={age !== null && age > DATASET_STALE_MIN ? "wx-old" : undefined}>{T("wxd.fetched")} {age === null ? "—" : ageText(age)}</span>
          <Button icon="refresh-cw" disabled={p.refreshing} aria-busy={p.refreshing} onClick={p.onRefresh}>{p.refreshing ? T("dp.checking") : T("wxd.refresh")}</Button>
        </div>
      )}
      <details className="rawbox">
        <summary>{T("wxd.manual")}</summary>
        <label className="filebtn">
          {T("wxd.import")}
          <input type="file" hidden multiple accept=".json" disabled={p.busy} onChange={(e) => { p.onImport(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
        <p className="muted small">{T("wxd.help")}</p>
      </details>
      {p.problems.map((m, i) => <p className="error" role="alert" key={i}>{T("wxd.problem")} — {m}</p>)}
    </div>
  );
}

/** Pire condition des messages près de la route, en gros. Jamais de vert si un message est périmé ou sans catégorie. */
function WorstAnswer({ entries, count, p }: { entries: CategoryEntry[]; count: string; p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  const w = worstCategory(entries);
  if (!w) return null;
  const extra = [count, w.stale > 0 ? T("wxm.nOld").replace("{n}", String(w.stale)) : "", w.unknown > 0 ? T("wxm.nUnknown").replace("{n}", String(w.unknown)) : ""].filter(Boolean).join(", ");
  return (
    <Answer level={w.ok ? "ok" : w.category === "IFR" || w.category === "LIFR" ? "bad" : "caution"} title={w.ok ? T("wxm.allVfr") : `${T("wxm.worst")} ${w.category}`}>
      {w.ok ? "" : `${w.station} · `}{extra}
    </Answer>
  );
}

/** Station sur une ligne (code, nom, état), à toucher pour ouvrir le détail. */
function StationRow(p: { code: string; name: string; marks: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="wxrow" open={p.open}>
      <summary><b className="mono">{p.code}</b><span className="wxrow-n">{stationName(p.name)}</span><span className="wxrow-m">{p.marks}</span></summary>
      <div className="wxrow-in">{p.children}</div>
    </details>
  );
}
const Age = ({ min }: { min: number }) => <span className={min > METAR_STALE_MINUTES ? "wx-old" : "muted small"}>{ageText(min)}</span>;

/** Stations à afficher : recherche, sinon près de la route, sinon près de la position GPS, sinon les premières. */
function useStations<S extends { station: string; name: string; lat: number; lon: number }>(
  all: readonly S[], p: WxCommon, query: string,
): { list: { s: S; dist: number | null }[]; title: Key } {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q !== "") {
      const hit = all.filter((s) => s.station.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)).slice(0, 30);
      return { list: hit.map((s) => ({ s, dist: null })), title: "wxm.results" as Key };
    }
    if (p.route && p.route.points.length > 0) {
      const near = stationsNearRoute(p.route, all, nmToMeters(nauticalMiles(CORRIDOR_NM)), 12);
      return { list: near.map((n) => ({ s: n.station, dist: n.distance as number })), title: "wxm.nearRoute" as Key };
    }
    if (p.gps) {
      const here = p.gps;
      const sorted = all.map((s) => ({ s, dist: distance(here, { lat: s.lat, lon: s.lon }) as number })).sort((a, b) => a.dist - b.dist).slice(0, 12);
      return { list: sorted, title: "wxm.nearMe" as Key };
    }
    return { list: all.filter((s) => s.station.startsWith("LF")).sort((a, b) => a.station.localeCompare(b.station)).slice(0, 20).map((s) => ({ s, dist: null })), title: "wxm.first" as Key };
  }, [all, p.route, p.gps, query]);
}

/** Bloc d'observation ou de prévision du briefing : étiquette + heure (+ état), puis valeurs en lignes libellé / valeur. */
function WxObs({ tag, when, cat, stale, staleText, c, p }: { tag: string; when: string; cat: Conditions["category"]; stale?: boolean; staleText?: string; c: Conditions; p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  return (
    <div className="wx-obs">
      <div className="wx-obs-head">
        <span className="wx-tag">{tag}</span>
        <span className="mono small">{when}</span>
        <Category c={cat} />
        {stale && <span className="stat-caution lc-stat"><Icon name="diamond-alert" size={16} />{staleText}</span>}
      </div>
      <dl className="wx-dl">
        <div><dt>{T("wxm.wind")}</dt><dd>{windText(c, p.prefs)}</dd></div>
        <div><dt>{T("wxm.vis")}</dt><dd>{visibilityText(c.visibility)}</dd></div>
        <div><dt>{T("wxm.clouds")}</dt><dd>{cloudsText(c.clouds)}</dd></div>
        {c.weather && <div><dt>{T("wxm.wx")}</dt><dd>{c.weather}</dd></div>}
      </dl>
    </div>
  );
}

function MetarCard({ m, p, dist, open }: { m: Metar; p: WxCommon; dist: number | null; open: boolean }) {
  const T = (k: Key) => t(p.lang, k);
  const c = m.conditions;
  const age = ageMinutes(m.observedAt, p.nowMs);
  return (
    <StationRow code={m.station} name={m.name} open={open} marks={<><Age min={age} /><Category c={c.category} /></>}>
      <div className="muted small">
        {m.special ? "SPECI · " : ""}{utcDateTime(m.observedAt)}{dist !== null ? ` · ${formatQuantity("distance", p.prefs, dist)} ${unitLabel("distance", p.prefs)}` : ""}
      </div>
      <dl className="wx-dl">
        <div><dt>{T("wxm.wind")}</dt><dd>{windText(c, p.prefs)}</dd></div>
        <div><dt>{T("wxm.vis")}</dt><dd>{visibilityText(c.visibility)}</dd></div>
        <div><dt>{T("wxm.clouds")}</dt><dd>{cloudsText(c.clouds)} · {T("wxm.ceiling")} {ceilingText(c)}</dd></div>
        {c.weather && <div><dt>{T("wxm.wx")}</dt><dd>{c.weather}</dd></div>}
        <div><dt>{T("wxm.temp")}</dt><dd>{temperatureText(m.temperature, m.dewpoint)}</dd></div>
        <div><dt>QNH</dt><dd>{m.qnh === null ? "—" : `${formatQuantity("pressure", p.prefs, m.qnh)} ${unitLabel("pressure", p.prefs)}`}</dd></div>
      </dl>
      <details className="rawbox"><summary>{t(p.lang, "wx.raw")}</summary><pre className="wx-raw">{m.raw}</pre></details>
    </StationRow>
  );
}

function SearchBox({ p, value, onChange }: { p: WxCommon; value: string; onChange: (v: string) => void }) {
  return <input className="field" style={{ textAlign: "left", width: "100%" }} placeholder={t(p.lang, "wxm.search")} aria-label={t(p.lang, "wxm.search")} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function MetarTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const [q, setQ] = useState("");
  const latest = useMemo(() => [...latestMetarByStation(p.metars?.items ?? []).values()], [p.metars]);
  const { list, title } = useStations(latest, p, q);
  return (
    <div className="navscreen">
      {title === "wxm.nearRoute" && (
        <WorstAnswer p={p} count={`${list.length} METAR ${T("wxm.nearRoute").toLowerCase()}`} entries={list.map(({ s }) => ({ station: s.station, category: s.conditions.category, stale: ageMinutes(s.observedAt, p.nowMs) > METAR_STALE_MINUTES }))} />
      )}
      <WxSource {...p} />
      {p.metars && (
        <>
          <SearchBox p={p} value={q} onChange={setQ} />
          <h3>{T(title)}</h3>
          {list.length === 0 && <p className="muted small">{T("wxm.none")}</p>}
          <div className="wxrows">{list.map(({ s, dist }) => <MetarCard key={s.station} m={s} p={p} dist={dist} open={list.length === 1} />)}</div>
          <InfoTip label={T("wxm.catHelp")} more={T("ui.more")}>{T("wxm.categoryNote")}</InfoTip>
          <Source text={T("src.briefing")} links={["Aeroweb", "SOFIA"]} or={T("ui.or")} />
        </>
      )}
    </div>
  );
}

const periodLine = (per: TafPeriod, p: WxCommon) => {
  const c = per.conditions;
  return `${windText(c, p.prefs)} · ${visibilityText(c.visibility)} · ${cloudsText(c.clouds)}${c.weather ? ` · ${c.weather}` : ""}`;
};

function TafCard({ taf, p, open }: { taf: Taf; p: WxCommon; open: boolean }) {
  const T = (k: Key) => t(p.lang, k);
  const status = tafStatus(taf, p.nowMs);
  const now = tafPeriodsAt(taf, p.window.startMs);
  return (
    <StationRow code={taf.station} name={taf.name} open={open} marks={<>{status !== "valid" && <span className="wx-old">{T(status === "expired" ? "wxt.expired" : "wxt.future")}</span>}{now.base && <Category c={now.base.conditions.category} />}</>}>
      <div className={status === "expired" ? "error" : "muted small"}>
        {utcDateTime(taf.validFrom)} → {utcDateTime(taf.validTo)} · {T(status === "valid" ? "wxt.valid" : status === "expired" ? "wxt.expired" : "wxt.future")}
      </div>
      <table className="navlog">
        <tbody>
          {taf.periods.map((per, i) => {
            const active = p.window.startMs >= per.from && p.window.startMs < per.to;
            return (
              <tr key={i} className={active ? "now" : undefined}>
                <td>{utcRange(per.from, per.to)}</td>
                <td>{per.change ?? "—"}{per.probability !== null ? ` ${per.probability}%` : ""}</td>
                <td className="legname" style={{ whiteSpace: "normal" }}>{periodLine(per, p)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">{T("wxt.nowNote")}</p>
      <details className="rawbox"><summary>{t(p.lang, "wx.raw")}</summary><pre className="wx-raw">{taf.raw}</pre></details>
    </StationRow>
  );
}

export function TafTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const [q, setQ] = useState("");
  const latest = useMemo(() => [...latestTafByStation(p.tafs?.items ?? []).values()], [p.tafs]);
  const { list, title } = useStations(latest, p, q);
  return (
    <div className="navscreen">
      <WxSource {...p} />
      {p.tafs && (
        <>
          <SearchBox p={p} value={q} onChange={setQ} />
          <h3>{T(title)}</h3>
          {list.length === 0 && <p className="muted small">{T("wxm.none")}</p>}
          <div className="wxrows">{list.map(({ s }) => <TafCard key={s.station} taf={s} p={p} open={list.length === 1} />)}</div>
          <Source text={T("src.briefing")} links={["Aeroweb", "SOFIA"]} or={T("ui.or")} />
        </>
      )}
    </div>
  );
}

/** Un SIGMET concerne « ma zone » si l'un de ses polygones passe à moins de 400 NM de la route ou de la position. */
function sigmetNearby(s: Sigmet, anchors: readonly LatLon[]): boolean {
  if (anchors.length === 0) return true;
  const R = 400 * 1852;
  return s.areas.some((ring) => {
    const lons = ring.map((v) => v[0]), lats = ring.map((v) => v[1]);
    const inBox = (a: LatLon) => a.lon >= Math.min(...lons) && a.lon <= Math.max(...lons) && a.lat >= Math.min(...lats) && a.lat <= Math.max(...lats);
    return anchors.some((a) => inBox(a) || ring.some((v) => distance(a, { lat: v[1], lon: v[0] } as LatLon) < R));
  });
}

export function SigmetTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const [all, setAll] = useState(false);
  const items = p.sigmets?.items ?? [];
  const onRoute = useMemo(
    () => (p.route && p.route.points.length >= 2 ? sigmetsAlongRoute(p.route, items, p.window.startMs, p.window.endMs) : []),
    [p.route, items, p.window],
  );
  const routeIds = new Set(onRoute.map((x) => x.sigmet.id));
  const active = items.filter((s) => s.validTo >= p.nowMs);
  const anchors: LatLon[] = [...(p.route?.points.map((x) => x.position) ?? []), ...(p.gps ? [p.gps] : [])];
  const nearby = active.filter((s) => routeIds.has(s.id) || sigmetNearby(s, anchors));
  const shown = (all ? active : nearby).slice().sort((a, b) => Number(routeIds.has(b.id)) - Number(routeIds.has(a.id)));
  return (
    <div className="navscreen">
      <WxSource {...p} />
      {p.sigmets && (
        <>
          <h3>{all ? T("wxs.allTitle") : T("wxs.nearTitle")} ({shown.length})</h3>
          {anchors.length === 0 && !all && <p className="muted small">{T("wxs.noAnchor")}</p>}
          {shown.length === 0 && <p className="muted small">{T("wxs.none")}</p>}
          {shown.map((s) => (
            <div className={`wx-card kind-meteo${routeIds.has(s.id) ? " onroute" : ""}`} key={s.id}>
              <div className="wx-head">
                <Icon name="cloud-lightning" size={16} className="kind-icon" />
                <b>{hazardLabel(s.hazard)}</b>{s.qualifier ? ` ${s.qualifier}` : ""} <span className="muted small">{s.firName}</span>
                {routeIds.has(s.id) && <span className="badge">{T("wxs.onroute")}</span>}
              </div>
              <div className="muted small">
                {utcDateTime(s.validFrom)} → {utcDateTime(s.validTo)} · {levelsText(s.base, s.top)}
              </div>
              <details className="rawbox"><summary>{T("wx.raw")}</summary><pre className="wx-raw">{s.raw}</pre></details>
            </div>
          ))}
          {active.length > nearby.length && (
            <div className="choices">
              <button onClick={() => setAll(!all)}>{all ? T("wxs.onlyNear") : `${T("wxs.showAll")} (${active.length})`}</button>
            </div>
          )}
          <Source text={T("wxs.src")} links={["Aeroweb", "SOFIA"]} or={T("ui.or")} />
        </>
      )}
    </div>
  );
}

export function BriefingTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const route = p.route;
  const metarBy = useMemo(() => latestMetarByStation(p.metars?.items ?? []), [p.metars]);
  const tafBy = useMemo(() => latestTafByStation(p.tafs?.items ?? []), [p.tafs]);
  const stations = useMemo(
    () => (route && route.points.length > 0 ? stationsNearRoute(route, [...metarBy.values()], nmToMeters(nauticalMiles(CORRIDOR_NM)), 10) : []),
    [route, metarBy],
  );
  const sig = useMemo(
    () => (route && route.points.length >= 2 && p.sigmets ? sigmetsAlongRoute(route, p.sigmets.items, p.window.startMs, p.window.endMs) : []),
    [route, p.sigmets, p.window],
  );
  /** METAR et TAF à l'heure du départ (période de base et évolutions temporaires) des stations près de la route. */
  const entries: CategoryEntry[] = stations.flatMap((n) => {
    const m = n.station;
    const taf = tafBy.get(m.station);
    const at = taf ? tafPeriodsAt(taf, p.window.startMs) : null;
    return [
      { station: m.station, category: m.conditions.category, stale: ageMinutes(m.observedAt, p.nowMs) > METAR_STALE_MINUTES },
      ...(at?.base ? [{ station: `${m.station} (TAF)`, category: at.base.conditions.category, stale: false }] : []),
      // Une évolution temporaire sans catégorie (vent seul, par exemple) n'apprend rien : on ne la compte pas.
      ...(at?.overlays ?? []).filter((x) => x.conditions.category !== null).map((x) => ({ station: `${m.station} (TAF ${x.change})`, category: x.conditions.category, stale: false })),
    ];
  });
  const noRoute = !route || route.points.length === 0;
  const hasData = p.metars !== null || p.tafs !== null || p.sigmets !== null;
  return (
    <div className="navscreen">
      {noRoute && (
        <div className="emptybox">
          <h3>{T("wxb.norouteTitle")}</h3>
          <p>{T("wxb.noroute")}</p>
          <Button role={hasData ? "primary" : "secondary"} icon="pencil" onClick={p.onDrawRoute}>{T("wxb.draw")}</Button>
        </div>
      )}
      {!noRoute && <WorstAnswer p={p} entries={entries} count={`${stations.length} METAR ${T("wxm.nearRoute").toLowerCase()}`} />}
      <WxSource {...p} />
      {!noRoute && (
        <>
          <h3>{route.name} · {utcDateTime(p.window.startMs)} → {utcDateTime(p.window.endMs)}</h3>
          <h3>{T("wxb.stations")} (≤ {CORRIDOR_NM} NM)</h3>
          {!p.metars && <p className="muted small">{T("wxd.none")}</p>}
          {p.metars && stations.length === 0 && <p className="muted small">{T("wxm.none")}</p>}
          <div className="wxrows">
          {stations.map((n) => {
            const m = n.station;
            const taf = tafBy.get(m.station);
            const at = taf ? tafPeriodsAt(taf, p.window.startMs) : null;
            const per = at?.base ?? null;
            const temporary = at?.overlays ?? [];
            /** La ligne montre le pire du TAF à cette heure, évolutions temporaires comprises. */
            const tafWorst = worstCategory([per, ...temporary].filter((x) => x !== null).map((x) => ({ station: m.station, category: x.conditions.category, stale: false })))?.category ?? null;
            return (
              <StationRow key={m.station} code={m.station} name={m.name} open={stations.length === 1} marks={<><Age min={ageMinutes(m.observedAt, p.nowMs)} /><Category c={m.conditions.category} />{per && <><small>TAF</small><Category c={tafWorst} /></>}</>}>
                <div className="muted small">
                  {formatQuantity("distance", p.prefs, n.along)} {unitLabel("distance", p.prefs)} {T("wxb.alongRoute")} · {formatQuantity("distance", p.prefs, n.distance)} {unitLabel("distance", p.prefs)} {T("wxb.offRoute")}
                </div>
                {(() => {
                  const age = ageMinutes(m.observedAt, p.nowMs);
                  return <WxObs tag="METAR" when={`${utcTime(m.observedAt)} · ${ageText(age)}`} cat={m.conditions.category} stale={age > METAR_STALE_MINUTES} staleText={T("wxm.old")} c={m.conditions} p={p} />;
                })()}
                {taf && per && <WxObs tag="TAF" when={utcRange(per.from, per.to)} cat={per.conditions.category} stale={tafStatus(taf, p.nowMs) === "expired"} staleText={T("wxt.expired")} c={per.conditions} p={p} />}
                {taf && temporary.map((x, i) => <WxObs key={i} tag={`TAF ${x.change}${x.probability !== null ? ` ${x.probability} %` : ""}`} when={utcRange(x.from, x.to)} cat={x.conditions.category} c={x.conditions} p={p} />)}
                {taf && !per && <div className="muted small">TAF : {T("wxb.noPeriod")}</div>}
                {!taf && <div className="muted small">TAF : {T("wxb.noTaf")}</div>}
              </StationRow>
            );
          })}
          </div>
          <h3>{T("wxb.sigmets")}</h3>
          {!p.sigmets && <p className="muted small">{T("wxd.none")}</p>}
          {p.sigmets && sig.length === 0 && <p className="muted small">{T("wxb.noSigmet")}</p>}
          {sig.map((x) => (
            <div className="wx-card onroute" key={x.sigmet.id}>
              <div className="wx-head">
                <b>{hazardLabel(x.sigmet.hazard)}</b> <span className="muted small">{x.sigmet.firName}</span>
                <span className="badge">{T(x.vertical === "inside" ? "wxs.inside" : x.vertical === "outside" ? "wxs.outside" : "wxs.unknown")}</span>
              </div>
              <div className="muted small">{utcDateTime(x.sigmet.validFrom)} → {utcDateTime(x.sigmet.validTo)} · {levelsText(x.sigmet.base, x.sigmet.top)}</div>
            </div>
          ))}
          <Source text={T("wxs.src")} links={["Aeroweb", "SOFIA"]} or={T("ui.or")} />
        </>
      )}
    </div>
  );
}
