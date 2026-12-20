import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Button } from "./ui/Button";
import { formatQuantity, fromSI, toSI, unitLabel, type Airspace, type NavLog, type RouteHit, type RouteSegment, type UnitPrefs } from "@lim/core";
import { Icon } from "./ui/Icon";
import { Answer } from "./ui/Answer";
import { InfoTip } from "./ui/InfoTip";
import { Source } from "./ui/Source";
import { t, type Key, type Lang } from "./i18n";
import { periodStatus, sortAirspacesTopDown } from "./aeroGeo";
import { isGroundRelative, limitToMeters, niceStep, positionAlong, profileTop, routeProfilePoints } from "./spacesProfile";
import type { RouteRecord } from "./routeEdit";

const ZOOMS = [1, 1.5, 2, 3, 4, 6];
const stepZoom = (z: number, dir: 1 | -1) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))] ?? 1;

type Status = "inside" | "unknown" | "outside";
const ICON = { inside: "triangle-alert", unknown: "diamond-alert", outside: "circle-check" } as const;
const STATUS_KEY: Record<Status, Key> = { inside: "sp.inside", unknown: "sp.unknown", outside: "sp.outside" };

/** Un bloc par TRAVERSÉE d'espace (un espace traversé deux fois donne deux blocs), de son entrée à sa sortie. */
function Profile(p: { hits: RouteHit[]; route: RouteRecord; prefs: UnitPrefs; T: (k: Key) => string; zx: number; zy: number; cursorM: number | null; aircraftM: number | null; onCursor: (d: number | null, how?: "go" | "soft") => void; showOutside: boolean }) {
  const { hits, prefs, T } = p;
  const pts = routeProfilePoints(p.route.points);
  const total = pts[pts.length - 1]?.d ?? 0;
  const alts = pts.map((x) => x.alt).filter((a): a is number => a !== null);
  const aU = (m: number) => fromSI("altitude", prefs, m);
  const routeMaxDisp = alts.length ? aU(Math.max(...alts)) : 0;
  const topDisp = profileTop(routeMaxDisp, prefs.altitude === "ft" ? 8000 : 2500);
  const topM = toSI("altitude", prefs, topDisp);
  const stepDisp = niceStep(topDisp, 5 * p.zy);

  // Zoom : le dessin grandit (marges et textes gardent leur taille), le cadre défile.
  const W = 800 * p.zx, H = 320 * p.zy, L = 52, R = 12, Tm = 30, B = 30;
  const pw = W - L - R, ph = H - Tm - B;
  const X = (m: number) => L + (total === 0 ? 0 : (m / total) * pw);
  const Y = (m: number) => Tm + ph - (Math.min(Math.max(m, 0), topM) / topM) * ph;

  // Traversées à dessiner : par défaut seulement celles où l'altitude est dans l'espace ou à vérifier (les autres sont au-dessus ou en dessous de la route).
  const drawn = hits
    .flatMap((h) => h.segments.map((s, i) => ({ h, s, key: `${h.airspace.id}-${i}` })))
    .filter((x) => (p.showOutside || x.s.vertical !== "outside") && limitToMeters(x.h.airspace.lower) < topM)
    .sort((a, b) => (b.s.exit - b.s.entry) * (limitToMeters(b.h.airspace.upper) - limitToMeters(b.h.airspace.lower)) - (a.s.exit - a.s.entry) * (limitToMeters(a.h.airspace.upper) - limitToMeters(a.h.airspace.lower)));
  // Noms : on ne pose pas un nom sur un autre (même zone du dessin) ; les espaces les plus hauts sont servis d'abord.
  const placed: { x1: number; x2: number; y: number }[] = [];
  const labelOf = new Map<string, string>();
  [...drawn].sort((a, b) => limitToMeters(b.h.airspace.upper) - limitToMeters(a.h.airspace.upper)).forEach(({ h, s, key }) => {
    const a = h.airspace;
    const x1 = X(s.entry), x2 = X(s.exit), y = Y(Math.min(limitToMeters(a.upper), topM)) + 13;
    const hh = Y(limitToMeters(a.lower)) - Y(Math.min(limitToMeters(a.upper), topM));
    if (x2 - x1 <= 56 || hh <= 16) return;
    const maxCh = Math.floor((x2 - x1 - 8) / 6.2);
    const full = a.icaoClass ? `${a.name} · ${a.icaoClass}` : a.name;
    const text = full.length > maxCh ? `${full.slice(0, maxCh - 1)}…` : full;
    const bx2 = x1 + 5 + text.length * 6.2;
    if (placed.some((q) => Math.abs(q.y - y) < 12 && q.x1 < bx2 && x1 + 5 < q.x2)) return;
    placed.push({ x1: x1 + 5, x2: bx2, y });
    labelOf.set(key, text);
  });
  const dU = (m: number) => fromSI("distance", prefs, m);
  const distStep = niceStep(dU(total), 5 * p.zx);
  const xTicks: number[] = [];
  for (let v = 0; v <= dU(total) + 1e-9; v += distStep) xTicks.push(v);
  const yTicks: number[] = [];
  for (let v = 0; v <= topDisp + 1e-9; v += stepDisp) yTicks.push(v);
  const polyline = pts.filter((x) => x.alt !== null).map((x) => `${X(x.d)},${Y(x.alt as number)}`).join(" ");

  const pick = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0 || total === 0) return;
    const d = ((((e.clientX - r.left) / r.width) * W - L) / pw) * total;
    p.onCursor(Math.min(total, Math.max(0, d)), e.type === "pointerdown" || e.buttons > 0 || e.pointerType !== "mouse" ? "go" : "soft");
  };
  const cur = p.cursorM;
  return (
    <svg className="sp-svg" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => p.onCursor(null)} viewBox={`0 0 ${W} ${H}`} style={{ width: `${p.zx * 100}%`, minWidth: 560 * p.zx }} role="img" aria-label={T("sp.profileAria")}>
      <defs>
        <pattern id="sp-gnd" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="2" /></pattern>
      </defs>
      {yTicks.map((v) => (
        <g key={v}>
          <line className="sp-grid" x1={L} x2={W - R} y1={Y(toSI("altitude", prefs, v))} y2={Y(toSI("altitude", prefs, v))} />
          <text className="sp-tick" x={L - 6} y={Y(toSI("altitude", prefs, v)) + 4} textAnchor="end">{v.toLocaleString("fr-FR")}</text>
        </g>
      ))}
      <text className="sp-tick" x={L - 6} y={Tm - 18} textAnchor="end">{unitLabel("altitude", prefs)}</text>
      {drawn.map(({ h, s, key }) => {
        const a = h.airspace;
        const lo = limitToMeters(a.lower), up = Math.min(limitToMeters(a.upper), topM);
        const x1 = X(s.entry), x2 = X(s.exit), y1 = Y(up), y2 = Y(lo);
        const dashed = isGroundRelative(a.lower) || isGroundRelative(a.upper) || s.vertical === "unknown";
        const w = Math.max(2, x2 - x1), hh = Math.max(2, y2 - y1);
        return (
          <g key={key} className={`sp-box ${s.vertical}${cur !== null && cur >= s.entry && cur <= s.exit ? " at" : ""}`}>
            <title>{`${a.name} — ${a.typeLabel}${a.icaoClass ? ` ${p.T("sp.class")} ${a.icaoClass}` : ""} — ${a.upper.label} / ${a.lower.label}`}</title>
            <rect x={x1} y={y1} width={w} height={hh} strokeDasharray={dashed ? "6 3" : undefined} />
            {labelOf.has(key) && <text x={x1 + 5} y={y1 + 13}>{labelOf.get(key)}</text>}
          </g>
        );
      })}
      <rect className="sp-ground" x={L} y={Y(0)} width={pw} height={B - 14} fill="url(#sp-gnd)" />
      <line className="sp-base" x1={L} x2={W - R} y1={Y(0)} y2={Y(0)} />
      {polyline && <polyline className="sp-route" points={polyline} />}
      {pts.map((q, i) => (
        <g key={i}>
          <line className="sp-wpt" x1={X(q.d)} x2={X(q.d)} y1={Tm - 8} y2={Y(0)} />
          <circle className="sp-dot" cx={X(q.d)} cy={Tm - 10} r="4" />
          {(i === 0 || i === pts.length - 1) && (
            <text className="sp-wname" x={i === 0 ? X(q.d) + 8 : X(q.d) - 8} y={Tm - 14} textAnchor={i === 0 ? "start" : "end"}>{p.route.points[i]?.name ?? ""}</text>
          )}
        </g>
      ))}
      {p.aircraftM !== null && (
        <g className="sp-ac"><line x1={X(p.aircraftM)} x2={X(p.aircraftM)} y1={Tm - 8} y2={Y(0)} /><path d={`M${X(p.aircraftM)} ${Tm - 4} l-6 -10 h12 z`} /></g>
      )}
      {cur !== null && (
        <g className="sp-cursor" pointerEvents="none">
          <line x1={X(cur)} x2={X(cur)} y1={Tm - 8} y2={Y(0)} />
          <circle cx={X(cur)} cy={Tm - 10} r="5" />
        </g>
      )}
      {xTicks.map((v) => <text key={v} className="sp-tick" x={L + (total === 0 ? 0 : (toSI("distance", prefs, v) / total) * pw)} y={H - 8} textAnchor="middle">{v}</text>)}
      <text className="sp-tick" x={W - R} y={H - 8} textAnchor="end">{unitLabel("distance", prefs)}</text>
    </svg>
  );
}

function Card(p: { at: boolean; onGo: () => void; showStatus: boolean; hit: RouteHit; prefs: UnitPrefs; nowMs: number; minutes: number | null; T: (k: Key) => string }) {
  const { hit: h, prefs, T } = p;
  const a: Airspace = h.airspace;
  /** Distances arrondies à l'unité, sauf quand l'entrée et la sortie tomberaient sur le même nombre. */
  const span = (sg: RouteSegment) => {
    const a1 = fromSI("distance", prefs, sg.entry), b1 = fromSI("distance", prefs, sg.exit);
    const dec = Math.round(a1) === Math.round(b1) ? 1 : 0;
    return `${T("sp.from")} ${a1.toFixed(dec)} ${T("sp.to")} ${b1.toFixed(dec)} ${du}`;
  };
  const du = unitLabel("distance", prefs);
  const st = periodStatus(a, p.nowMs);
  const f0 = a.frequencies[0];
  const status = h.vertical as Status;
  return (
    <button type="button" className={`sp-card ${status}${p.at ? " at" : ""}`} onClick={p.onGo} aria-current={p.at || undefined}>
      <div className="sp-ct">
        <b>{a.name}</b>
        <span className="sp-big">{a.lower.label} → {a.upper.label}</span>
      </div>
      <div className="sp-cd">
        {a.typeLabel}{a.icaoClass ? ` · ${T("sp.class")} ${a.icaoClass}` : ""}{st === null ? "" : ` · ${T(st === "upcoming" ? "navasp.upcoming" : st === "ended" ? "navasp.ended" : "navasp.current")}`}
        {p.showStatus && <span className={`sp-st ${status}`}><Icon name={ICON[status]} size={16} />{T(STATUS_KEY[status])}</span>}
      </div>
      <div className="sp-cf">
        {h.segments.map((sg: RouteSegment, i: number) => <span key={i}>{i > 0 && " · "}{span(sg)}{p.showStatus && h.segments.length > 1 && ` (${T(STATUS_KEY[sg.vertical as Status]).toLowerCase()})`}</span>)}
        {p.minutes !== null && <span> · ≈ {p.minutes} min</span>}
      </div>
      {f0 && <div className="sp-cf"><span>{T("sp.freq")}</span> <b className="mono">{f0.mhz}</b> {f0.name}</div>}
      {(a.byNotam || a.onRequest) && <div className="sp-cf warn">{T("navasp.activation")}</div>}
    </button>
  );
}

export function SpacesTab(p: {
  lang: Lang;
  prefs: UnitPrefs;
  route: RouteRecord | null;
  /** Espaces traversés, dans l'ordre de rencontre (calcul commun avec le log). */
  hits: RouteHit[];
  hasAero: boolean;
  navLog: NavLog | null;
  nowMs: number;
  exportedAtMs: number | null;
  /** Curseur partagé avec la carte : distance le long de la route (m), ou null. */
  cursorM: number | null;
  onCursor: (d: number | null, how?: "go" | "soft") => void;
  /** Position de l'avion projetée sur la route (m), ou null. */
  aircraftM: number | null;
  /** Ouvre la liste des points pour saisir les altitudes manquantes. */
  onFillAltitudes: () => void;
}): ReactNode {
  const T = (k: Key) => t(p.lang, k);
  const { route, hits } = p;
  const [zx, setZx] = useState(1);
  const [zy, setZy] = useState(1);
  const [showOutside, setShowOutside] = useState(false);
  if (!route || route.points.length < 2) return <div className="sp-page"><p className="muted">{T("navlog.needPoints")}</p></div>;
  if (!p.hasAero) return <div className="sp-page"><p className="muted">{T("navasp.needData")}</p></div>;
  /** Une altitude manque : les calculs reprennent celle du point voisin, donc aucune conclusion rassurante n'est permise. */
  const altMissing = route.points.some((x) => x.altitude === null);
  const sorted = sortAirspacesTopDown(hits.map((h) => ({ ...h, lower: h.airspace.lower, upper: h.airspace.upper })));
  const rel = sorted.filter((h) => h.vertical !== "outside") as unknown as RouteHit[];
  const out = sorted.filter((h) => h.vertical === "outside") as unknown as RouteHit[];
  const count = (v: Status) => hits.filter((h) => h.vertical === v).length;
  const totalSec = p.navLog ? ((p.navLog.totals.timeWithWind ?? p.navLog.totals.timeNoWind) as number) : null;
  const totalM = p.navLog ? (p.navLog.totals.distance as number) : null;
  const minutes = (h: RouteHit) => (totalSec !== null && totalM ? Math.max(1, Math.round(((h.segments.reduce((a, sg) => a + (sg.exit - sg.entry), 0) / totalM) * totalSec) / 60)) : null);
  const here = p.cursorM !== null ? positionAlong(route.points, p.cursorM) : null;
  const atCursor = p.cursorM === null ? [] : sorted.flatMap((h) => {
    const sg = h.segments.find((x) => p.cursorM! >= x.entry && p.cursorM! <= x.exit);
    return sg && (showOutside || sg.vertical !== "outside") ? [{ h, vertical: sg.vertical as Status }] : [];
  });
  const readout = here && p.cursorM !== null ? (
    <>
      <b>{formatQuantity("distance", p.prefs, p.cursorM)} {unitLabel("distance", p.prefs)}</b>
      {here.alt !== null && <span> · {T("sp.routeAlt")} {formatQuantity("altitude", p.prefs, here.alt)} {unitLabel("altitude", p.prefs)}</span>}
      <div className="sp-here">
        {atCursor.length === 0 ? T("sp.noneHere") : atCursor.map(({ h, vertical }) => (
          <span key={h.airspace.id} className={`sp-hc ${vertical}`}><Icon name={ICON[vertical]} size={16} />{h.airspace.name}{h.airspace.icaoClass ? ` · ${h.airspace.icaoClass}` : ""} <i>{h.airspace.upper.label} / {h.airspace.lower.label}</i></span>
        ))}
      </div>
    </>
  ) : null;
  const exported = p.exportedAtMs !== null ? new Date(p.exportedAtMs).toLocaleDateString(p.lang === "fr" ? "fr-FR" : "en-GB") : null;
  const nIn = count("inside"), nUnk = count("unknown");
  const fill = altMissing ? <Button role="primary" icon="pencil" onClick={p.onFillAltitudes}>{T("sp.fillAlt")}</Button> : undefined;
  const n = (k: Key, v: number) => T(k).replace("{n}", String(v));
  const why = altMissing ? T("sp.altMissing") : T("sp.groundUnknown");
  const answer = nIn > 0
    ? <Answer level="bad" title={nIn === 1 ? T("sp.insideOne") : n("sp.insideN", nIn)} action={fill}>{nUnk > 0 ? `${n("sp.plusCheck", nUnk)} ${why}` : altMissing ? why : undefined}</Answer>
    : nUnk > 0
      ? <Answer level="caution" title={nUnk === 1 ? T("sp.toCheckOne") : n("sp.toCheckN", nUnk)} action={fill}>{why}</Answer>
      : altMissing
        ? <Answer level="caution" title={T("sp.altIncomplete")} action={fill}>{why}</Answer>
        : <Answer level="ok" title={T("sp.clear")}>{n("sp.clearSub", hits.length)}</Answer>;
  const mixed = nIn > 0 && nUnk > 0;
  /** Carte d'espace : surlignée quand le curseur est dedans ; un appui y amène la carte et la coupe. */
  const cardNav = (h: RouteHit) => ({
    at: p.cursorM !== null && h.segments.some((s) => p.cursorM! >= s.entry && p.cursorM! <= s.exit),
    onGo: () => { const s = h.segments[0]; if (s) p.onCursor((s.entry + s.exit) / 2, "go"); },
  });
  return (
    <div className="sp-page">
      {hits.length === 0 ? (
        <p className="muted">{T("navasp.none")}</p>
      ) : (
        <>
          {answer}
          <section className="sp-sec">
            <h3>{T("sp.profile")}</h3>
            <div className="sp-zoom" role="group" aria-label={T("sp.zoom")}>
              <span className="sp-zl">{T("sp.zoomDist")}</span>
              <Button size="touch" icon="minus" aria-label={`${T("sp.zoomOut")} ${T("sp.zoomDist")}`} disabled={zx <= 1} onClick={() => setZx(stepZoom(zx, -1))} />
              <b className="sp-zv">×{zx}</b>
              <Button size="touch" icon="plus" aria-label={`${T("sp.zoomIn")} ${T("sp.zoomDist")}`} disabled={zx >= ZOOMS[ZOOMS.length - 1]!} onClick={() => setZx(stepZoom(zx, 1))} />
              <span className="sp-zl">{T("sp.zoomAlt")}</span>
              <Button size="touch" icon="minus" aria-label={`${T("sp.zoomOut")} ${T("sp.zoomAlt")}`} disabled={zy <= 1} onClick={() => setZy(stepZoom(zy, -1))} />
              <b className="sp-zv">×{zy}</b>
              <Button size="touch" icon="plus" aria-label={`${T("sp.zoomIn")} ${T("sp.zoomAlt")}`} disabled={zy >= ZOOMS[ZOOMS.length - 1]!} onClick={() => setZy(stepZoom(zy, 1))} />
              {(zx > 1 || zy > 1) && <Button size="touch" icon="rotate-ccw" onClick={() => { setZx(1); setZy(1); }}>{T("sp.zoomReset")}</Button>}
            </div>
            <div className="sp-profile"><Profile hits={hits} route={route} prefs={p.prefs} T={T} zx={zx} zy={zy} cursorM={p.cursorM} aircraftM={p.aircraftM} onCursor={p.onCursor} showOutside={showOutside} /></div>
            <label className="sp-toggle"><input type="checkbox" checked={showOutside} onChange={(e) => setShowOutside(e.target.checked)} />{T("sp.showOutside")}</label>
            {readout ? <div className="sp-readout" aria-live="polite">{readout}</div> : (
              <div className="sp-readout sp-legend">
                <span><svg width="22" height="10" aria-hidden="true"><line x1="0" x2="22" y1="5" y2="5" className="sp-route" /></svg>{T("sp.legendRoute")}</span>
                <span className="inside"><Icon name="triangle-alert" size={16} />{T("sp.legendInside")}</span>
                <span className="unknown"><Icon name="diamond-alert" size={16} />{T("sp.legendUnknown")}</span>
                <span className="outside"><Icon name="circle-check" size={16} />{T("sp.legendOutside")}</span>
              </div>
            )}
            <InfoTip label={T("sp.method")} more={T("ui.more")}><p>{T("sp.note")}</p><p>{T("sp.layersNote")}</p></InfoTip>
          </section>
          <section className="sp-sec">
            {rel.length > 0 && <h3>{T("sp.topDown")}</h3>}
            <div className="sp-list">{rel.map((h) => <Card {...cardNav(h)} showStatus={mixed} key={h.airspace.id} hit={h} prefs={p.prefs} nowMs={p.nowMs} minutes={minutes(h)} T={T} />)}</div>
            {out.length > 0 && (
              <details className="sp-fold">
                <summary>{out.length} {T("navasp.outsideGroup")}</summary>
                <div className="sp-list">{out.map((h) => <Card {...cardNav(h)} showStatus={false} key={h.airspace.id} hit={h} prefs={p.prefs} nowMs={p.nowMs} minutes={minutes(h)} T={T} />)}</div>
              </details>
            )}
          </section>
          <Source text={`${T("sp.source")}${exported ? `, ${T("sp.export")} ${exported}` : ""}. ${T("src.official")}`} links={["SIA"]} or={T("ui.or")} />
        </>
      )}
    </div>
  );
}
