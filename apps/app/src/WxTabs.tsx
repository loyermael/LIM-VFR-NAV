import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { Answer, type AnswerLevel } from "./ui/Answer";
import { InfoTip } from "./ui/InfoTip";
import { Source } from "./ui/Source";
import { useMemo, useState } from "react";
import {
  ageMinutes, distance, formatQuantity, latestMetarByStation, METAR_STALE_MINUTES, nmToMeters, nauticalMiles, sigmetsAlongRoute, stationsNearRoute, tafForTime, tafStatus, unitLabel,
  type Conditions, type LatLon, type Metar, type Taf, type UnitPrefs,
} from "@lim/core";
import { t, type Key, type Lang } from "./i18n";
import type { RouteRecord } from "./routeEdit";
import type { MetarSet, SigmetSet, TafSet } from "./wxData";
import { ageText, ceilingShort, conditionsText, hazardLabel, levelsText, localTime, phenomenaText, stationName, temperatureText, visibilityText, windText } from "./wxFormat";
import { assessStation, DATASET_STALE_MIN, passageMs, uncoveredEnds, worseLevel, wxStart, type StationWx, type WxLevel } from "./wxRoute";

const FIELD_WX_M = nmToMeters(nauticalMiles(40));
const CORRIDOR_M = nmToMeters(nauticalMiles(25));

export interface WxCommon {
  lang: Lang;
  prefs: UnitPrefs;
  route: RouteRecord | null;
  gps: LatLon | null;
  nowMs: number;
  metars: MetarSet | null;
  tafs: TafSet | null;
  sigmets: SigmetSet | null;
  /** Branches du log (longueur m, durée s) ; null tant que la vitesse propre est inconnue : pas d'heure de passage. */
  legs: readonly { distance: number; seconds: number }[] | null;
  /** Débuts des codes de terrain des pays installés (« LF », « LE »). */
  homePrefixes: readonly string[];
  /** Relance le téléchargement automatique des données (Données → Pays). */
  onRefresh: () => void;
  refreshing: boolean;
  onOpenData: () => void;
  /** Passe sur la carte en mode tracé. */
  onDrawRoute: () => void;
  onOpenAircraft: () => void;
  onOpenStations: () => void;
}

const LEVEL_ICON = { ok: "circle-check", mid: "diamond-alert", bad: "triangle-alert", na: "info", old: "info" } as const;
const LEVEL_KEY: Record<WxLevel, Key> = { ok: "wxr2.ok", mid: "wxr2.mid", bad: "wxr2.bad", na: "wxr2.na", old: "wxr2.old" };
const ANSWER: Record<WxLevel, AnswerLevel> = { ok: "ok", mid: "caution", bad: "bad", na: "info", old: "caution" };

/** Import de fichiers à la main : un secours, rangé dans Données. */
export function WxImport(p: { lang: Lang; busy: boolean; problems: string[]; onImport: (files: File[]) => void }) {
  const T = (k: Key) => t(p.lang, k);
  return (
    <>
      <label className="filebtn">
        {T("wxd.import")}
        <input type="file" hidden multiple accept=".json" disabled={p.busy} onChange={(e) => { p.onImport(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </label>
      <p className="muted small">{T("wxd.help")}</p>
      {p.problems.map((m, i) => <p className="error" role="alert" key={i}>{T("wxd.problem")} — {m}</p>)}
    </>
  );
}

/** Âge des METAR et TAF reçus (le plus ancien des deux), en minutes ; null sans données. */
function datasetAge(p: WxCommon): number | null {
  const sets = [p.metars, p.tafs].filter((s) => s !== null);
  return sets.length === 0 ? null : ageMinutes(Math.min(...sets.map((s) => s.meta.fetchedAtMs)), p.nowMs);
}

function Fresh({ p, age }: { p: WxCommon; age: number }) {
  const T = (k: Key) => t(p.lang, k);
  return (
    <div className="wx-fresh">
      <span className={age > DATASET_STALE_MIN ? "wx-old" : undefined}>{T("wxd.fetched").replace("{age}", ageText(age))}</span>
      <Button icon="refresh-cw" disabled={p.refreshing} aria-busy={p.refreshing} onClick={p.onRefresh}>{p.refreshing ? T("dp.checking") : T("wxd.refresh")}</Button>
    </div>
  );
}

function NoData({ p }: { p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  return <Answer level="info" title={T("wxd.none")} action={<Button role="primary" onClick={p.onOpenData}>{T("wxd.goData")}</Button>} />;
}

function Values({ c, p }: { c: Conditions; p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  return (
    <span className="wxv">
      <span><small>{T("wxr2.ceiling")}</small><b>{ceilingShort(c, p.lang)}</b></span>
      <span><small>{T("wxm.vis")}</small><b>{visibilityText(c.visibility)}</b></span>
      <span><small>{T("wxm.wind")}</small><b>{windText(c, p.prefs)}</b></span>
    </span>
  );
}

/** Deux-points : précédé d'une espace en français seulement. */
const colon = (lang: Lang) => (lang === "fr" ? " :" : ":");

interface StationItem { id: string; name: string; lat: number; lon: number; metar: Metar | null; tafs: readonly Taf[] }

/** Stations connues par leur METAR ou leur TAF (certaines n'ont que l'un des deux). */
function useStationItems(p: WxCommon): StationItem[] {
  return useMemo(() => {
    const metars = latestMetarByStation(p.metars?.items ?? []), tafs = new Map<string, Taf[]>();
    for (const x of p.tafs?.items ?? []) tafs.set(x.station, [...(tafs.get(x.station) ?? []), x]);
    return [...new Set([...metars.keys(), ...tafs.keys()])].flatMap((id) => {
      const metar = metars.get(id) ?? null, own = tafs.get(id) ?? [];
      const s = metar ?? own[0];
      return s ? [{ id, name: stationName(s.name), lat: s.lat, lon: s.lon, metar, tafs: own }] : [];
    });
  }, [p.metars, p.tafs]);
}

/** Phrase d'une dégradation possible : « Par moments : plafond 400 ft… », « Vers 14:00 : … ». */
function worseText(x: StationWx["worse"][number], p: WxCommon): string {
  const T = (k: Key) => t(p.lang, k);
  const head = x.kind === "CHANGE" ? T("wxr2.alsoChange") : x.probability !== null ? T("wxr2.prob").replace("{n}", String(x.probability)) : T("wxr2.tempo");
  return `${head}${colon(p.lang)} ${conditionsText(x.conditions, p.prefs, p.lang, false)}`;
}

/** Un terrain : heure de passage, état, trois valeurs ; toucher ouvre l'observé, le prévu et les messages bruts. */
function StationCard({ s, taf, wx, atMs, sub, old, opened = false, p }: { opened?: boolean; s: StationItem; taf: Taf | null; wx: StationWx; atMs: number | null; sub: string; old: boolean; p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  const [open, setOpen] = useState(opened);
  const level: WxLevel = old ? "old" : wx.level;
  const time = (ms: number) => localTime(ms, p.nowMs, p.lang);
  const when = atMs ?? p.nowMs;
  const seen = s.metar ? T("wxr2.observedAt").replace("{h}", time(s.metar.observedAt)) : "";
  const base = wx.shown ? phenomenaText(wx.shown.weather, p.lang) : "";
  return (
    <div className={`wxs lv-${level}`}>
      <button type="button" className="wxs-main" aria-expanded={open} onClick={() => setOpen(!open)}>
        {atMs !== null && <span className="wxs-h">{time(atMs)}</span>}
        <span className="wxs-n"><b>{s.name}</b><small>{s.id}{sub && ` · ${sub}`}</small></span>
        <span className="wxs-st"><Icon name={LEVEL_ICON[level]} size={20} />{T(LEVEL_KEY[level])}</span>
        {wx.shown ? <Values c={wx.shown} p={p} /> : <span className="wxs-line">{T("wxr2.nothing")}</span>}
        {wx.source === "metar" && <span className="wxs-line"><Icon name="info" size={20} />{wx.outOfRange ? T("wxr2.outOfRange") : T("wxr2.observedOnly")} {seen}</span>}
        {base && <span className="wxs-line">{base.charAt(0).toUpperCase() + base.slice(1)}</span>}
        {wx.worse.slice(0, 2).map((x, i) => <span key={i} className={`wxs-line strong lv-${x.level}`}><Icon name={LEVEL_ICON[x.level]} size={20} />{worseText(x, p)}</span>)}
        {wx.observedWorse && s.metar && <span className="wxs-line strong lv-bad"><Icon name="triangle-alert" size={20} />{seen}{colon(p.lang)} {conditionsText(s.metar.conditions, p.prefs, p.lang, false)}</span>}
      </button>
      {open && (
        <div className="wxs-in">
          {s.metar && (
            <>
              <h4>{seen} <span className={ageMinutes(s.metar.observedAt, p.nowMs) > METAR_STALE_MINUTES ? "wx-old" : "muted small"}>({ageText(ageMinutes(s.metar.observedAt, p.nowMs))})</span></h4>
              <Values c={s.metar.conditions} p={p} />
              <p>{[phenomenaText(s.metar.conditions.weather, p.lang), `${T("wxm.temp")} ${temperatureText(s.metar.temperature, s.metar.dewpoint)}`, s.metar.qnh === null ? "" : `QNH ${formatQuantity("pressure", p.prefs, s.metar.qnh)} ${unitLabel("pressure", p.prefs)}`].filter(Boolean).join(" · ")}</p>
            </>
          )}
          {taf ? (
            <>
              <h4>{T("wxr2.forecast")}{tafStatus(taf, p.nowMs) === "expired" && <span className="wx-old"> ({T("wxt.expired")})</span>}</h4>
              <div className="wxper">
                {taf.periods.map((x, i) => (
                  <div key={i} className={when >= x.from && when < x.to ? "on" : undefined}>
                    <span className="mono">{time(x.from)} – {time(x.to)}</span>
                    <span>
                      {x.change !== null && <b>{x.change === "BECMG" ? T("wxr2.becoming") : x.probability !== null ? T("wxr2.prob").replace("{n}", String(x.probability)) : T("wxr2.tempo")}</b>}
                      {conditionsText(x.conditions, p.prefs, p.lang, true) || T("wxr2.seeRaw")}
                      {x.notDecoded && <em>{T("wxr2.seeRaw")}</em>}
                    </span>
                  </div>
                ))}
              </div>
              <p className="muted small">{T(atMs === null ? "wxr2.markNow" : "wxr2.mark")}</p>
            </>
          ) : <p>{T("wxr2.noTaf")}</p>}
          <h4>{T("wxr2.raw")}</h4>
          {s.metar && <pre className="wx-raw">{s.metar.raw}</pre>}
          {taf && <pre className="wx-raw">{taf.raw}</pre>}
        </div>
      )}
    </div>
  );
}

function Foot({ p }: { p: WxCommon }) {
  const T = (k: Key) => t(p.lang, k);
  return (
    <>
      <InfoTip label={T("wxr2.help")} more={T("ui.more")}><p>{T("wxr2.helpText")}</p></InfoTip>
      <Source text={T("wxs.src")} links={["Aeroweb", "SOFIA"]} or={T("ui.or")} />
    </>
  );
}

/** Onglet « Ma route » : chaque terrain jugé à l'heure où tu y passes. */
export function RouteWxTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const route = p.route;
  const items = useStationItems(p);
  const near = useMemo(() => (route && route.points.length > 0 ? stationsNearRoute(route, items, CORRIDOR_M, 12) : []), [route, items]);
  const ends = useMemo(() => (route ? uncoveredEnds(route.points, near.map((n) => n.station), CORRIDOR_M) : []), [route, near]);
  const start = wxStart(route?.departureMs ?? null, p.nowMs);
  // Vitesse inconnue : 3 h, comme pour les NOTAM.
  const endMs = start.startMs + (p.legs ? p.legs.reduce((s, l) => s + l.seconds, 0) : 3 * 3600) * 1000;
  // À la minute : inutile de refaire le calcul chaque seconde.
  const minute = Math.floor(start.startMs / 60_000), endMinute = Math.ceil(endMs / 60_000);
  const sigmets = useMemo(
    () => (route && route.points.length >= 2 && p.sigmets ? sigmetsAlongRoute(route, p.sigmets.items, minute * 60_000, endMinute * 60_000) : []),
    [route, p.sigmets, minute, endMinute],
  );
  const age = datasetAge(p);

  if (!route || route.points.length === 0) {
    return (
      <div className="navscreen">
        <div className="emptybox">
          <h3>{T("wxb.norouteTitle")}</h3>
          <p>{T("wxb.noroute")}</p>
          <Button role="primary" icon="route" onClick={p.onDrawRoute}>{T("wxb.draw")}</Button>
        </div>
        <Button icon="search" onClick={p.onOpenStations}>{T("wxr2.seeStation")}</Button>
      </div>
    );
  }
  if (age === null) return <div className="navscreen"><NoData p={p} /></div>;

  const old = age > DATASET_STALE_MIN;
  const list = near.map((n) => {
    const atMs = p.legs ? passageMs(start.startMs, n.along as number, p.legs) : start.startMs;
    const taf = tafForTime(n.station.tafs, atMs);
    return { s: n.station, taf, atMs, wx: assessStation(n.station.metar, taf, atMs, p.nowMs) };
  });
  const worst = list.reduce<WxLevel>((l, x) => worseLevel(l, x.wx.level), "ok");
  const first = list.find((x) => x.wx.level === worst);
  const at = (x: (typeof list)[number]) => `${x.s.name}${p.legs ? ` ${T("wxr2.around")} ${localTime(x.atMs, p.nowMs, p.lang)}` : ""}`;
  const gaps = ends.map((e) => T(e === "start" ? "wxr2.gapStart" : "wxr2.gapEnd")).join(" ");
  const more = list.filter((x) => x.wx.level === worst).length - 1;
  const reason = first && (first.wx.worse[0] && first.wx.worse[0].level === worst ? worseText(first.wx.worse[0], p) : first.wx.observedWorse && first.s.metar ? `${T("wxr2.observedAt").replace("{h}", localTime(first.s.metar.observedAt, p.nowMs, p.lang))}${colon(p.lang)} ${conditionsText(first.s.metar.conditions, p.prefs, p.lang, false)}` : first.wx.shown ? conditionsText(first.wx.shown, p.prefs, p.lang, false) : "");
  const capital = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const also = more > 0 ? ` ${T(more === 1 ? "wxr2.more1" : "wxr2.moreN").replace("{n}", String(more))}` : "";

  let answer;
  if (old) {
    answer = <Answer level="bad" title={T("wxr2.tooOld")}>{T("wxr2.tooOldText").replace("{age}", ageText(age))}{worst === "bad" && first ? ` ${T("wxr2.wasBad").replace("{s}", first.s.name)}` : ""}</Answer>;
  } else if (list.length === 0) {
    answer = <Answer level="info" title={T("wxr2.noneNear")}>{T("wxr2.noneNearText")}</Answer>;
  } else if (worst === "bad" || worst === "mid") {
    answer = <Answer level={ANSWER[worst]} title={`${T(LEVEL_KEY[worst])} ${T("wxr2.at")} ${first ? at(first) : ""}`}>{reason ? `${capital(reason)}.` : ""}{also} {gaps}</Answer>;
  } else if (worst === "ok" && gaps === "" && p.legs) {
    answer = <Answer level="ok" title={T("wxr2.allOk")}>{T("wxr2.allOkText").replace("{n}", String(list.length))}</Answer>;
  } else {
    const n = list.filter((x) => x.wx.level !== "ok").length;
    answer = <Answer level="info" title={T("wxr2.incomplete")}>{n > 0 ? T(n === 1 ? "wxr2.naCount1" : "wxr2.naCount").replace("{n}", String(n)) : ""} {gaps}</Answer>;
  }
  return (
    <div className="navscreen">
      {answer}
      {!p.legs && <Answer level="caution" title={T("wxr2.noSpeed")} action={<Button onClick={p.onOpenAircraft}>{T("wxr2.chooseAircraft")}</Button>}>{T("wxr2.noSpeedText")}</Answer>}
      {start.kind === "past" && <p className="wx-old">{T("wxr2.past")}</p>}
      {sigmets.map((x) => (
        <details className="wxsig" key={x.sigmet.id}>
          <summary><Icon name="cloud-lightning" size={24} /><span><b>{T("wxr2.sigmet")}{colon(p.lang)} {p.lang === "fr" ? hazardLabel(x.sigmet.hazard).toLowerCase() : x.sigmet.hazard}</b>{localTime(x.sigmet.validFrom, p.nowMs, p.lang)} – {localTime(x.sigmet.validTo, p.nowMs, p.lang)} · {levelsText(x.sigmet.base, x.sigmet.top)} · {T(x.vertical === "inside" ? "wxs.inside" : x.vertical === "outside" ? "wxs.outside" : "wxs.unknown")}</span></summary>
          <pre className="wx-raw">{x.sigmet.raw}</pre>
        </details>
      ))}
      <Fresh p={p} age={age} />
      <div className="wxcards">{list.map((x) => <StationCard key={x.s.id} s={x.s} taf={x.taf} wx={x.wx} atMs={p.legs ? x.atMs : null} sub="" old={old} p={p} />)}</div>
      {sigmets.length === 0 && <p className="muted small">{T(!p.sigmets ? "wxr2.sigmetMissing" : ageMinutes(p.sigmets.meta.fetchedAtMs, p.nowMs) > DATASET_STALE_MIN ? "wxr2.sigmetOld" : "wxb.noSigmet")}</p>}
      <Foot p={p} />
    </div>
  );
}

/** Météo d'un terrain touché sur la carte : la sienne, sinon celle du terrain le plus proche (à moins de 40 NM), dit clairement. */
export function FieldWeather(p: WxCommon & { icao: string | null; position: LatLon }) {
  const T = (k: Key) => t(p.lang, k);
  const items = useStationItems(p);
  const age = datasetAge(p);
  const found = useMemo(() => {
    const own = items.find((s) => s.id === p.icao);
    if (own) return { s: own, dist: null };
    const near = items.map((s) => ({ s, dist: distance(p.position, { lat: s.lat, lon: s.lon }) as number })).sort((a, b) => a.dist - b.dist)[0];
    return near && near.dist <= FIELD_WX_M ? near : null;
  }, [items, p.icao, p.position]);
  if (age === null) return <NoData p={p} />;
  const old = age > DATASET_STALE_MIN;
  const taf = found && tafForTime(found.s.tafs, p.nowMs);
  return (
    <div className="fieldwx">
      {old && <Answer level="bad" title={T("wxr2.tooOld")}>{T("wxr2.tooOldText").replace("{age}", ageText(age))}</Answer>}
      {!found ? <p>{T("ad.noMetar")}</p> : (
        <>
          {found.dist !== null && <p className="strong">{T("ad.wxNear")}</p>}
          <StationCard key={found.s.id} opened s={found.s} taf={taf} wx={assessStation(found.s.metar, taf, p.nowMs, p.nowMs)} atMs={null} sub={found.dist === null ? "" : `${formatQuantity("distance", p.prefs, found.dist)} ${unitLabel("distance", p.prefs)}`} old={old} p={p} />
        </>
      )}
      <Fresh p={p} age={age} />
      <Foot p={p} />
    </div>
  );
}

/** Onglet « Terrains » : la météo de maintenant, n'importe où. */
export function StationsTab(p: WxCommon) {
  const T = (k: Key) => t(p.lang, k);
  const [query, setQuery] = useState("");
  const items = useStationItems(p);
  const age = datasetAge(p);
  const anchor = p.gps ?? p.route?.points[0]?.position ?? null;
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const withDist = items.map((s) => ({ s, dist: anchor ? (distance(anchor, { lat: s.lat, lon: s.lon }) as number) : null }));
    const found = q !== "" ? withDist.filter(({ s }) => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) : anchor ? withDist : withDist.filter(({ s }) => p.homePrefixes.some((x) => s.id.startsWith(x)));
    return found.sort((a, b) => (a.dist !== null && b.dist !== null ? a.dist - b.dist : a.s.id.localeCompare(b.s.id))).slice(0, q !== "" ? 20 : 8);
  }, [items, q, anchor?.lat, anchor?.lon]); // eslint-disable-line react-hooks/exhaustive-deps
  if (age === null) return <div className="navscreen"><NoData p={p} /></div>;
  const old = age > DATASET_STALE_MIN;
  return (
    <div className="navscreen">
      <label className="wxsearch"><Icon name="search" size={20} /><input type="search" placeholder={T("wxm.search")} aria-label={T("wxm.search")} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {old && <Answer level="bad" title={T("wxr2.tooOld")}>{T("wxr2.tooOldText").replace("{age}", ageText(age))}</Answer>}
      <Fresh p={p} age={age} />
      <h3>{T(q !== "" ? "wxm.results" : p.gps ? "wxm.nearMe" : anchor ? "wxm.nearStart" : "wxm.first")}</h3>
      {shown.length === 0 && <p className="muted">{T("wxm.none")}</p>}
      <div className="wxcards">
        {shown.map(({ s, dist }) => ({ s, dist, taf: tafForTime(s.tafs, p.nowMs) })).map(({ s, dist, taf }) => <StationCard key={s.id} s={s} taf={taf} wx={assessStation(s.metar, taf, p.nowMs, p.nowMs)} atMs={null} sub={dist === null ? "" : `${formatQuantity("distance", p.prefs, dist)} ${unitLabel("distance", p.prefs)}`} old={old} p={p} />)}
      </div>
      <Foot p={p} />
    </div>
  );
}
