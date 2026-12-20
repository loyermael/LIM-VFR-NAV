import { Button } from "./ui/Button";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./ui/Icon";
import { Answer } from "./ui/Answer";
import { localTime, ageText } from "./wxFormat";
import { windEffect } from "./wxRoute";
import {
  formatQuantity, initialBearing, legWindsFromForecasts, unitLabel, windComponents,
  type LatLon, type LegWindEstimate, type UnitPrefs, type WindForecast,
} from "@lim/core";
import { t, type Key, type Lang } from "./i18n";
import { Section } from "./Section";
import { windKey, WIND_STALE_MS } from "./windClient";
import type { RouteRecord } from "./routeEdit";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const hourLabel = (ms: number) => `${pad(new Date(ms).getUTCHours())}Z`;

interface WindsProps {
  lang: Lang;
  prefs: UnitPrefs;
  route: RouteRecord | null;
  gps: LatLon | null;
  tasMps: number | null;
  nowMs: number;
  forecasts: ReadonlyMap<string, WindForecast>;
  busy: boolean;
  error: string | null;
  onLoad: (points: LatLon[]) => void;
  /** Applique les vents estimés aux branches de la route. */
  onApply: (estimates: LegWindEstimate[]) => void;
  /** Départ retenu (maintenant si l'heure prévue est dépassée). */
  startMs: number;
  onFillAltitudes: () => void;
  onOpenAircraft: () => void;
}

/** Onglet « Vents » : tableau des 18 niveaux de pression sur 24 h en un point, et vents de la route issus du modèle. */
export function WindsTab(p: WindsProps) {
  const [openTable, setOpenTable] = useState(false);
  const T = (k: Key) => t(p.lang, k);
  const points = useMemo(() => (p.route?.points ?? []).map((pt) => ({ id: pt.id, label: pt.name, position: pt.position })), [p.route]);
  const [selected, setSelected] = useState<string>("gps");
  const choice = selected === "gps" ? (p.gps ? { label: T("wxw.gps"), position: p.gps } : null) : (points.find((x) => x.id === selected) ?? null);
  const fallback = choice ?? points[0] ?? (p.gps ? { label: T("wxw.gps"), position: p.gps } : null);
  const forecast = fallback ? (p.forecasts.get(windKey(fallback.position.lat, fallback.position.lon)) ?? null) : null;

  const allPoints = (): LatLon[] => {
    const set = new Map<string, LatLon>();
    if (fallback) set.set(windKey(fallback.position.lat, fallback.position.lon), fallback.position);
    for (const x of points) set.set(windKey(x.position.lat, x.position.lon), x.position);
    return [...set.values()];
  };

  // Colonnes : une toutes les 3 h sur 24 h.
  const cols = useMemo(() => {
    if (!forecast) return [] as number[];
    const out: number[] = [];
    for (let i = 0; i < forecast.times.length && i <= 24; i += 3) out.push(i);
    return out;
  }, [forecast]);

  const spd = (ms: number | null) => (ms === null ? "—" : formatQuantity("groundSpeed", p.prefs, ms));
  const cell = (dir: number | null, speed: number | null, under: boolean) =>
    under ? "—" : dir === null || speed === null ? "—" : `${pad(Math.round(dir) % 360, 3)}/${spd(speed)}`;
  const altShown = (m: number | null) => (m === null ? "—" : formatQuantity("altitude", p.prefs, m));

  // Vents de la route : estimation par branche.
  const estimates = useMemo(() => {
    if (!p.route || p.route.points.length < 2 || p.tasMps === null) return null;
    const fcs = p.route.points.map((pt) => p.forecasts.get(windKey(pt.position.lat, pt.position.lon)) ?? null);
    return legWindsFromForecasts(p.route.points, fcs, p.startMs, p.tasMps as never);
  }, [p.route, p.forecasts, p.tasMps, Math.floor(p.startMs / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps

  const reasonText = (r: LegWindEstimate["reason"]) =>
    r === "no-altitude" ? T("wxw.needAlt") : r === "no-forecast" ? T("wxw.noforecast") : T("wxw.outofrange");

  const ageMin = forecast ? Math.floor((p.nowMs - forecast.fetchedAt) / 60_000) : null;
  const stale = forecast ? p.nowMs - forecast.fetchedAt > WIND_STALE_MS : false;

  // Chargement à l'ouverture de l'onglet : une seule fois par jeu de points, seulement si une prévision manque ou a vieilli.
  const wanted = allPoints();
  const missing = wanted.some((x) => { const f = p.forecasts.get(windKey(x.lat, x.lon)); return !f || p.nowMs - f.fetchedAt > WIND_STALE_MS; });
  const key = points.map((x) => windKey(x.position.lat, x.position.lon)).join("|");
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (points.length === 0 || p.busy || !missing || asked.current === key) return;
    asked.current = key;
    p.onLoad(wanted);
  }, [key, missing, p.busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const [applied, setApplied] = useState(false);
  const got = points.map((x) => p.forecasts.get(windKey(x.position.lat, x.position.lon))?.fetchedAt).filter((x): x is number => x !== undefined);
  const oldest = got.length ? Math.min(...got) : null;
  const effect = p.route && estimates && p.tasMps !== null ? windEffect(p.route.points, estimates, p.tasMps) : null;
  const kt = (ms: number) => `${formatQuantity("groundSpeed", p.prefs, Math.abs(ms) as never)} ${unitLabel("groundSpeed", p.prefs)}`;
  const minutes = effect ? Math.round(effect.extraSeconds / 60) : 0;
  const noAlt = estimates !== null && estimates.some((e) => e.reason === "no-altitude");
  const duration = effect ? Math.round(effect.totalSeconds / 60) : 0;
  const flight = `${T("wxw.flight")} ${duration < 60 ? `${duration} min` : `${Math.floor(duration / 60)} h ${pad(duration % 60)}`}`;
  const face = (head: number) => (Math.abs(head) < 1 ? T("wxw.side") : <><small>{T(head > 0 ? "wxw.head" : "wxw.tail")}</small><span className="nw">{kt(head)}</span></>);

  return (
    <div className="navscreen">
      {points.length < 2 ? <Answer level="info" title={T("wxb.norouteTitle")}>{T("wxw.noPoint")}</Answer>
        : p.tasMps === null ? <Answer level="caution" title={T("wxr2.noSpeed")} action={<Button role="primary" onClick={p.onOpenAircraft}>{T("wxr2.chooseAircraft")}</Button>}>{T("wxw.needTas")}</Answer>
        : noAlt ? <Answer level="caution" title={T("wxw.altTitle")} action={<Button role="primary" icon="pencil" onClick={p.onFillAltitudes}>{T("sp.fillAlt")}</Button>}>{T("wxw.altText")}</Answer>
        : effect ? (
          <Answer level="info" title={Math.abs(effect.headwind) < 1 ? T("wxw.calm") : `${T(effect.headwind > 0 ? "wxw.headAvg" : "wxw.tailAvg")} ${kt(effect.headwind)}`}>
            {flight}{minutes === 0 ? ` ${T("wxw.same")}` : `${T(minutes > 0 ? "wxw.longer" : "wxw.shorter").replace("{n}", String(Math.abs(minutes)))}`}
          </Answer>
        ) : p.busy ? <p className="muted" role="status">{T("wxw.loading")}</p>
        : <Answer level="caution" title={T("wxw.partial")}>{T("wxw.partialText")}</Answer>}
      {p.error && <p className="error" role="alert">{T("wxw.error")} — {p.error}</p>}
      {fallback && (
        <div className="wx-fresh">
          <span className={oldest !== null && p.nowMs - oldest > WIND_STALE_MS ? "wx-old" : undefined}>{oldest === null ? T("wxw.none") : T("wxw.received").replace("{age}", ageText(Math.max(0, Math.floor((p.nowMs - oldest) / 60_000))))}</span>
          <Button icon="refresh-cw" disabled={p.busy} aria-busy={p.busy} onClick={() => { setApplied(false); p.onLoad(wanted); }}>{p.busy ? T("wxw.loading") : T("wxd.refresh")}</Button>
        </div>
      )}

      {p.route && estimates && estimates.length > 0 && !noAlt && (
        <>
          <table className="wxwt">
            <thead><tr><th>{T("wxw.leg")}</th><th>{T("wxm.wind")}</th><th>{T("wxw.effect")}</th></tr></thead>
            <tbody>
              {estimates.map((e) => {
                const from = p.route!.points[e.leg]!, to = p.route!.points[e.leg + 1]!;
                return (
                  <tr key={e.leg}>
                    <td><b>{to.name}</b><small>{altShown(e.altitude as number | null)} {unitLabel("altitude", p.prefs)} · {localTime(e.timeMs, p.nowMs, p.lang)}</small></td>
                    {e.wind ? (
                      <>
                        <td><span className="wxarrow" style={{ transform: `rotate(${e.wind.direction - 90}deg)` }}><Icon name="arrow-left" size={20} /></span><span className="nw">{pad(Math.round(e.wind.direction) % 360, 3)}° {kt(e.wind.speed)}</span></td>
                        <td>{face(windComponents(initialBearing(from.position, to.position), e.wind).headwind)}</td>
                      </>
                    ) : <td colSpan={2}>{reasonText(e.reason)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {applied
            ? <p className="stat-good" role="status"><Icon name="circle-check" size={20} /> {T("wxw.applied")}</p>
            : <Button role="primary" icon="circle-check" disabled={!estimates.some((e) => e.wind !== null)} onClick={() => { p.onApply(estimates); setApplied(true); }}>{T("wxw.apply")}</Button>}
        </>
      )}
      <Section plain id="table" title={T("wxw.tableTitle")} ok open={openTable} onToggle={() => setOpenTable(!openTable)}>
      {(points.length > 0 || p.gps) && (
        <>
          <h3>{T("wxw.at")}</h3>
          <div className="choices">
            {p.gps && <button aria-pressed={selected === "gps"} onClick={() => setSelected("gps")}>{T("wxw.gps")}</button>}
            {points.map((x, i) => (
              <button key={x.id} aria-pressed={selected === x.id} onClick={() => setSelected(x.id)}>{i + 1} · {x.label}</button>
            ))}
          </div>
        </>
      )}
      {forecast && (
        <>
          <p className={stale ? "error" : "muted small"}>
            {T("wxw.age")} {ageMin === null ? "" : ageText(ageMin)}
            {stale ? ` — ${T("wxw.stale")}` : ""}
          </p>
          <div className="tablewrap">
            <table className="navlog">
              <thead>
                <tr>
                  <th>{T("wxw.level")}</th>
                  <th>{unitLabel("altitude", p.prefs)}</th>
                  {cols.map((i) => <th key={i}>{hourLabel(forecast.times[i] as number)}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...forecast.levels].reverse().map((lv) => {
                  const h0 = lv.height[0] ?? null;
                  const under = h0 !== null && h0 <= forecast.elevation + 10;
                  return (
                    <tr key={lv.hpa} className={under ? "under" : undefined}>
                      <td>{lv.hpa} hPa</td>
                      <td>{altShown(h0)}</td>
                      {cols.map((i) => (
                        <td key={i}>{cell(lv.direction[i] ?? null, lv.speed[i] ?? null, (lv.height[i] ?? 0) <= forecast.elevation + 10)}</td>
                      ))}
                    </tr>
                  );
                })}
                <tr>
                  <td>{T("wxw.surface")}</td>
                  <td>{altShown(forecast.elevation + 10)}</td>
                  {cols.map((i) => <td key={i}>{cell(forecast.surface.direction[i] ?? null, forecast.surface.speed[i] ?? null, false)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">{T("wxw.legend")} ({unitLabel("groundSpeed", p.prefs)}, °V) · {T("wxw.attribution")}</p>
        </>
      )}

      </Section>
      <p className="src">{T("wxw.model")}</p>
    </div>
  );
}
