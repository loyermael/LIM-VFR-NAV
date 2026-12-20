import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { InfoTip } from "./ui/InfoTip";
import { useMemo, useState } from "react";
import {
  exportTrackGPX, exportTrackIGC, exportTrackKML, formatQuantity, fromSI, pointAt, trackStats, unitLabel, type Airfield, type TrackPoint, type UnitPrefs,
} from "@lim/core";
import { UnitField } from "./ui/UnitField";
import { Section } from "./Section";
import { t, type Key, type Lang } from "./i18n";
import { downloadFile, safeName } from "./download";
import { cdCancel, cdRemaining, cdStart, hms, swElapsed, swStart, swStop, STOPWATCH_ZERO, type Countdown, type Stopwatch } from "./timers";
import { fieldAt, flightOf, hoursMinutes, hundredths, isCustomName, minuteOf, planMatches, readableName, totals, utcHm, type Flight } from "./logbook";
import type { FlightAircraft, FlightPlanSnapshot, TrackRecord } from "./trackStore";

export interface ReplayState {
  readonly id: string;
  readonly t: number;
  readonly playing: boolean;
  readonly speed: number;
}
export const REPLAY_SPEEDS = [1, 2, 4, 8, 16, 32] as const;

interface TimersProps {
  lang: Lang;
  nowMs: number;
  sw: Stopwatch;
  onSw: (s: Stopwatch) => void;
  cd: Countdown;
  onCd: (c: Countdown) => void;
}

/** Page « Chronos » : compte à rebours avec alarme, et chronomètre. */
export function TimersTab(p: TimersProps) {
  const T = (k: Key) => t(p.lang, k);
  const [minutes, setMinutes] = useState<number | null>(p.cd.durationMs > 0 ? p.cd.durationMs / 60000 : null);
  const running = p.cd.endsAt !== null;
  return (
    <div className="navscreen fb">
      <div className="fb-two">
        <section className="fb-timer">
          <h3>{T("tm.countdown")}</h3>
          <div className="bigtime" role="timer">{hms(cdRemaining(p.cd, p.nowMs))}</div>
          {!running && (
            <>
              <div className="choices" role="group" aria-label={T("tm.minutes")}>
                {[5, 10, 15, 30].map((n) => (
                  <button key={n} aria-pressed={minutes === n} onClick={() => { setMinutes(n); p.onCd({ ...p.cd, durationMs: n * 60000 }); }}>{n} min</button>
                ))}
              </div>
              <UnitField label={T("tm.minutes")} unit="min" decimals={0} value={minutes} onCommit={(v) => { setMinutes(v); p.onCd({ ...p.cd, durationMs: v !== null && v > 0 ? Math.round(v * 60000) : 0 }); }} />
            </>
          )}
          {running
            ? <Button icon="square" onClick={() => p.onCd(cdCancel(p.cd))}>{T("tm.cancel")}</Button>
            : <Button role="primary" icon="play" disabled={p.cd.durationMs <= 0} onClick={() => p.onCd(cdStart(p.cd, p.nowMs))}>{T("tm.start")}</Button>}
          {!running && p.cd.durationMs <= 0 && <span className="muted">{T("tm.pick")}</span>}
        </section>
        <section className="fb-timer">
          <h3>{T("tm.stopwatch")}</h3>
          <div className="bigtime">{hms(swElapsed(p.sw, p.nowMs))}</div>
          <div className="choices">
            {p.sw.startedAt === null
              ? <Button icon="play" onClick={() => p.onSw(swStart(p.sw, p.nowMs))}>{T("tm.start")}</Button>
              : <Button icon="square" onClick={() => p.onSw(swStop(p.sw, p.nowMs))}>{T("tm.stop")}</Button>}
            <button onClick={() => p.onSw(STOPWATCH_ZERO)}>{T("tm.reset")}</button>
          </div>
        </section>
      </div>
      <InfoTip label={T("tm.alarmShort")} more={T("ui.more")}>{T("tm.alarmNote")}</InfoTip>
    </div>
  );
}

function Profile(p: { points: readonly TrackPoint[]; pick: (pt: TrackPoint) => number | null; unit: string; conv: (v: number) => number; cursorT: number | null; label: string }) {
  const W = 360, H = 90, L = 40, B = 14, T0 = 6, R = 6;
  const vals = p.points.map((pt) => p.pick(pt));
  const nums = vals.filter((v): v is number => v !== null).map(p.conv);
  if (p.points.length < 2 || nums.length < 2) return <p className="muted small">{p.label} : ---</p>;
  const lo = Math.min(...nums), hi = Math.max(...nums), span = hi - lo || 1;
  const t0 = (p.points[0] as TrackPoint).t, t1 = (p.points[p.points.length - 1] as TrackPoint).t;
  const sx = (tm: number) => L + ((tm - t0) / (t1 - t0 || 1)) * (W - L - R);
  const sy = (v: number) => H - B - ((v - lo) / span) * (H - B - T0);
  const step = Math.max(1, Math.floor(p.points.length / 400));
  const d = p.points
    .map((pt, i) => ({ pt, v: vals[i] as number | null, i }))
    .filter((o) => o.v !== null && o.i % step === 0)
    .map((o, k) => `${k === 0 ? "M" : "L"}${sx(o.pt.t).toFixed(1)} ${sy(p.conv(o.v as number)).toFixed(1)}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="balchart" role="img" aria-label={`${p.label} (${p.unit})`}>
      <path d={d} fill="none" stroke="var(--ink)" strokeWidth="1.5" />
      {p.cursorT !== null && <line x1={sx(p.cursorT)} y1={T0} x2={sx(p.cursorT)} y2={H - B} stroke="var(--signal)" strokeWidth="1.5" />}
      <text x={L - 4} y={T0 + 8} fontSize="12" fontFamily="var(--font-mono)" textAnchor="end" fill="var(--ink-muted)">{Math.round(hi)}</text>
      <text x={L - 4} y={H - B} fontSize="12" fontFamily="var(--font-mono)" textAnchor="end" fill="var(--ink-muted)">{Math.round(lo)}</text>
      <text x={L} y={H - 2} fontSize="12" fontFamily="var(--font-mono)" fill="var(--ink-muted)">{p.label} ({p.unit})</text>
    </svg>
  );
}

/** Barre de rejeu : lecture / pause, vitesse, curseur de temps. Utilisée dans le détail d'une trace et sur la carte. */
export function ReplayBar(p: { lang: Lang; track: TrackRecord; replay: ReplayState; onChange: (r: ReplayState) => void; onClose?: () => void }) {
  const T = (k: Key) => t(p.lang, k);
  const first = (p.track.points[0] as TrackPoint | undefined)?.t ?? p.track.startMs;
  const last = (p.track.points[p.track.points.length - 1] as TrackPoint | undefined)?.t ?? first;
  const r = p.replay;
  return (
    <div className="replaybar">
      <div className="choices">
        <button aria-pressed={r.playing} onClick={() => p.onChange({ ...r, playing: !r.playing, t: r.t >= last ? first : r.t })}>{r.playing ? T("tr.pause") : T("tr.play")}</button>
        {REPLAY_SPEEDS.map((s) => (
          <button key={s} aria-pressed={r.speed === s} onClick={() => p.onChange({ ...r, speed: s })}>×{s}</button>
        ))}
        {p.onClose && <button onClick={p.onClose}>{T("tr.closeReplay")}</button>}
      </div>
      <input type="range" min={first} max={last} step={1000} value={Math.min(Math.max(r.t, first), last)} aria-label={T("tr.cursor")} onChange={(e) => p.onChange({ ...r, t: Number(e.target.value), playing: false })} />
      <div className="mono small">{hms(r.t - first)} / {hms(last - first)}</div>
    </div>
  );
}

/** Tracé du vol et route prévue, dessinés à la bonne échelle, sans fond de carte (donc sans réseau). */
function TrackMap(p: { lang: Lang; flight: Flight; plan: FlightPlanSnapshot | null; from: string; to: string }) {
  const W = 360, H = 240, M = 40;
  const pts = p.flight.track.points;
  if (pts.length < 2) return null;
  const step = Math.max(1, Math.floor(pts.length / 600));
  const real = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  const all = [...real, ...(p.plan?.points ?? [])];
  const lats = all.map((q) => q.lat), lons = all.map((q) => q.lon);
  const la0 = Math.min(...lats), la1 = Math.max(...lats), lo0 = Math.min(...lons), lo1 = Math.max(...lons);
  const kx = Math.cos((((la0 + la1) / 2) * Math.PI) / 180);
  const k = Math.min((W - 2 * M) / Math.max((lo1 - lo0) * kx, 1e-4), (H - 2 * M) / Math.max(la1 - la0, 1e-4));
  const xy = (q: { lat: number; lon: number }): [number, number] => [W / 2 + (q.lon - (lo0 + lo1) / 2) * kx * k, H / 2 - (q.lat - (la0 + la1) / 2) * k];
  const path = (l: readonly { lat: number; lon: number }[]) => l.map((q, i) => { const [x, y] = xy(q); return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join(" ");
  const mark = (q: { lat: number; lon: number }, name: string, dy: 1 | -1) => {
    const [x, y] = xy(q);
    const end = x > W / 2;
    return (
      <g>
        <circle cx={x} cy={y} r="6" fill="var(--field)" stroke="var(--ink)" strokeWidth="3" />
        <text x={end ? Math.min(x + 10, W - 8) : Math.max(x - 10, 8)} y={dy > 0 ? y + 26 : y - 14} textAnchor={end ? "end" : "start"}>{name.length > 24 ? `${name.slice(0, 23)}…` : name}</text>
      </g>
    );
  };
  const a = p.flight.from ?? (pts[0] as TrackPoint), b = p.flight.to ?? (pts[pts.length - 1] as TrackPoint);
  const ya = xy(a)[1], yb = xy(b)[1];
  return (
    <div className="fb-map">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t(p.lang, "fb.mapAria")}>
        {p.plan && <path d={path(p.plan.points)} fill="none" stroke="var(--ink-muted)" strokeWidth="2" strokeDasharray="7 6" />}
        <path d={path(real)} fill="none" stroke="var(--data-figure)" strokeWidth="3.5" strokeLinejoin="round" />
        {mark(a, p.from, ya >= yb ? 1 : -1)}
        {(p.from !== p.to || Math.hypot(xy(a)[0] - xy(b)[0], ya - yb) > 20) && mark(b, p.to, ya >= yb ? -1 : 1)}
      </svg>
      <div className="fb-legend">
        <span><svg width="28" height="8" aria-hidden="true"><path d="M0 4H28" stroke="var(--data-figure)" strokeWidth="4" /></svg>{t(p.lang, "fb.real")}</span>
        {p.plan && <span><svg width="28" height="8" aria-hidden="true"><path d="M0 4H28" stroke="var(--ink-muted)" strokeWidth="2" strokeDasharray="7 6" /></svg>{t(p.lang, "fb.planned")}</span>}
      </div>
    </div>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
const regOf = (a: FlightAircraft | null | undefined) => (a ? a.registration || a.name : "");

/** Titre d'un vol : nom choisi par l'utilisateur, sinon terrains de départ et d'arrivée. */
export function flightTitle(lang: Lang, f: Flight, airfields: readonly Airfield[]): string {
  if (isCustomName(f.track.name)) return f.track.name;
  if (f.minutes === null) return t(lang, "fb.noTakeoff");
  const a = fieldAt(f.from, airfields), b = fieldAt(f.to, airfields);
  if (a && b && a.id === b.id) return `${readableName(a.name)} (${t(lang, "fb.local")})`;
  const unknown = t(lang, "fb.unknownField");
  return `${a ? readableName(a.name) : unknown} → ${b ? readableName(b.name) : unknown}`;
}
/** Sous-titre du vol ouvert : date UTC et avion. */
export function flightSubtitle(lang: Lang, f: Flight): string {
  const d = new Date(f.takeoffMs ?? f.track.startMs).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return [d, regOf(f.track.aircraft)].filter(Boolean).join(" · ");
}

interface LogbookProps {
  lang: Lang;
  nowMs: number;
  prefs: UnitPrefs;
  tracks: readonly TrackRecord[];
  activeId: string | null;
  recording: boolean;
  airfields: readonly Airfield[];
  aircraft: readonly FlightAircraft[];
  /** Vol ouvert, ou null pour la liste (le titre et « Retour » sont dans l'en-tête de la page). */
  selected: string | null;
  onSelect: (id: string | null) => void;
  replay: ReplayState | null;
  onReplay: (r: ReplayState | null) => void;
  onShowOnMap: () => void;
  onStartRec: () => void;
  onStopRec: () => void;
  onRemove: (id: string) => void;
  onUpdate: (id: string, patch: { name?: string; note?: string; aircraft?: FlightAircraft | null }) => void;
}

/** Page « Mes vols » : vol en cours, heures du mois et de l'année, liste, puis détail d'un vol. */
export function Logbook(p: LogbookProps) {
  const sel = p.selected === null ? undefined : p.tracks.find((x) => x.id === p.selected);
  return sel ? <FlightDetail key={sel.id} {...p} track={sel} /> : <FlightList {...p} />;
}

function FlightList(p: LogbookProps) {
  const T = (k: Key) => t(p.lang, k);
  const dist = (v: number) => `${formatQuantity("distance", p.prefs, v)} ${unitLabel("distance", p.prefs)}`;
  const locale = p.lang === "fr" ? "fr-FR" : "en-GB";
  const flights = useMemo(
    () => p.tracks.filter((x) => x.id !== p.activeId).map(flightOf).sort((a, b) => (b.takeoffMs ?? b.track.startMs) - (a.takeoffMs ?? a.track.startMs)),
    [p.tracks, p.activeId],
  );
  const titles = useMemo(() => new Map(flights.map((f) => [f.track.id, flightTitle(p.lang, f, p.airfields)])), [flights, p.airfields, p.lang]);
  const sums = totals(flights, p.nowMs);
  const current = p.recording ? p.tracks.find((x) => x.id === p.activeId) ?? null : null;
  const cur = current ? flightOf(current) : null;
  const curField = cur ? fieldAt(cur.from, p.airfields) : null;
  const groups = new Map<string, Flight[]>();
  for (const f of flights) {
    const m = new Date(f.takeoffMs ?? f.track.startMs).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
    groups.set(m, [...(groups.get(m) ?? []), f]);
  }
  // Traces de moins de 2 minutes (essais, redémarrages) : proposées au nettoyage, jamais supprimées d'office.
  const short = flights.filter((f) => f.traceSeconds < 120);
  const sumCell = (label: string, s: { flights: number; minutes: number }) => (
    <div><span>{label} · {s.flights} {T(s.flights === 1 ? "fb.flight1" : "fb.flightN")}</span><b>{hoursMinutes(s.minutes)}</b><i>{hundredths(s.minutes, p.lang)}</i></div>
  );
  const startBtn = <Button icon="play" onClick={p.onStartRec}>{T("fb.startManual")}</Button>;
  return (
    <div className="navscreen fb">
      {p.recording && (
        <section className="fb-live">
          <span><Icon name="plane" size={20} />{[T("fb.live"), regOf(current?.aircraft)].filter(Boolean).join(" · ")}{current?.simulated && ` · ${T("fb.sim")}`}</span>
          <b>{cur?.takeoffMs != null ? hoursMinutes(Math.max(0, minuteOf(p.nowMs) - minuteOf(cur.takeoffMs))) : "--"}</b>
          <ConfirmButton className="btn-flight" label={<><Icon name="square" size={20} />{T("tm.stop")}</>} confirmLabel={T("fb.stopConfirm")} onConfirm={p.onStopRec} />
          <small>{cur?.takeoffMs != null ? `${T("fb.takeoff")}${curField ? ` ${T("fb.from")} ${readableName(curField.name)}` : ""} ${T("fb.at")} ${utcHm(cur.takeoffMs)} UTC` : T("fb.waiting")}</small>
        </section>
      )}
      {flights.length === 0 && !p.recording && (
        <div className="emptybox"><h3>{T("fb.none")}</h3><p>{T("fb.noneText")}</p><div className="choices">{startBtn}</div></div>
      )}
      {flights.length > 0 && <div className="fb-sums">{sumCell(T("fb.month"), sums.month)}{sumCell(`${T("fb.year")} ${new Date(p.nowMs).getUTCFullYear()}`, sums.year)}</div>}
      {[...groups.entries()].map(([m, list]) => (
        <section key={m} className="fb-month">
          <h3>{m}</h3>
          <div className="fb-list">
            {list.map((f) => (
              <button key={f.track.id} onClick={() => p.onSelect(f.track.id)}>
                <span className="w">
                  <b>{titles.get(f.track.id)}</b>
                  <small>{[new Date(f.takeoffMs ?? f.track.startMs).toLocaleDateString(locale, { day: "numeric", month: "long", timeZone: "UTC" }), regOf(f.track.aircraft), dist(f.distance)].filter(Boolean).join(" · ")}</small>
                  {f.track.simulated && <em className="sim"><Icon name="info" size={16} />{T("fb.simNote")}</em>}
                  {!f.track.aircraft && !f.track.simulated && f.minutes !== null && <em><Icon name="diamond-alert" size={16} />{T("fb.pickAircraft")}</em>}
                  {f.minutes !== null && !f.landed && <em><Icon name="diamond-alert" size={16} />{T("fb.noLanding")}</em>}
                </span>
                <span className="h">{f.minutes === null ? <b>--</b> : <><b>{hoursMinutes(f.minutes)}</b><i>{hundredths(f.minutes, p.lang)}</i></>}</span>
                <Icon name="chevron-right" size={20} />
              </button>
            ))}
          </div>
        </section>
      ))}
      {flights.length > 0 && !p.recording && <div className="fb-foot"><InfoTip label={T("fb.auto")} more={T("ui.more")}>{T("tm.autoNote")}</InfoTip>{startBtn}</div>}
      <p className="muted small">{T("fb.note")}</p>
      {short.length > 0 && (
        <div className="choices">
          <ConfirmButton className="end" label={`${T("tr.clean")} (${short.length})`} confirmLabel={`${T("tr.cleanConfirm")} (${short.length})`} onConfirm={() => short.forEach((f) => p.onRemove(f.track.id))} />
        </div>
      )}
    </div>
  );
}

function FlightDetail(p: LogbookProps & { track: TrackRecord }) {
  const T = (k: Key) => t(p.lang, k);
  const { track } = p;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState(track.note ?? "");
  const toggle = (id: string) => setOpen((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const f = flightOf(track);
  const st = useMemo(() => trackStats(track.points), [track]);
  const first = (track.points[0] as TrackPoint | undefined)?.t ?? track.startMs;
  const base = safeName(track.name);
  const q = (kind: "distance" | "altitude" | "groundSpeed", v: number) => `${formatQuantity(kind, p.prefs, v)} ${unitLabel(kind, p.prefs)}`;
  const rp = p.replay && p.replay.id === track.id ? p.replay : null;
  const isOpen = (id: string) => open.has(id) || (id === "replay" && rp !== null);
  const fieldName = (pt: TrackPoint | null) => { const a = fieldAt(pt, p.airfields); return a ? readableName(a.name) : T("fb.unknownField"); };
  const plan = track.plan ?? null;
  const match = plan !== null && planMatches(plan, f);
  const planMin = match && plan.seconds !== null ? Math.round(plan.seconds / 60) : null;
  const dUnit = unitLabel("distance", p.prefs);
  const dNum = (v: number) => Math.round(fromSI("distance", p.prefs, v));
  const ac = track.aircraft ?? null;
  const options = ac && !p.aircraft.some((a) => a.id === ac.id) ? [ac, ...p.aircraft] : p.aircraft;
  return (
    <div className="navscreen fb">
      {track.simulated && <p className="muted">{T("fb.simNote")}</p>}
      {track.interrupted && <p className="error" role="alert">{T("tr.interrupted")}</p>}
      {(track.resumes ?? 0) > 0 && <p className="muted small">{T("tr.resumed")} : {track.resumes} × ({Math.round(track.gapSeconds ?? 0)} s {T("tr.gapUnit")})</p>}
      <div className="fb-two">
        <div className="fb-col">
          {f.minutes === null || f.takeoffMs === null || f.endMs === null
            ? <p className="muted">{T("fb.noTakeoffText")} {T("tr.duration")} : {hms(st.duration * 1000)}</p>
            : (
              <>
                <div className="fb-big"><span>{T("tm.flight")}</span><span>{T("fb.hundredths")}</span><b>{hoursMinutes(f.minutes)}</b><b>{hundredths(f.minutes, p.lang)}</b></div>
                <div className="statgrid">
                  <div className="statt"><span>{T("fb.takeoff")}</span><b className="mono">{utcHm(f.takeoffMs)} UTC</b></div>
                  <div className="statt"><span>{T(f.landed ? "fb.landing" : "fb.lastPoint")}</span><b className="mono">{utcHm(f.endMs)} UTC</b></div>
                </div>
              </>
            )}
          <TrackMap lang={p.lang} flight={f} plan={match ? plan : null} from={fieldName(f.from ?? track.points[0] ?? null)} to={f.minutes !== null && !f.landed ? T("fb.lastPoint") : fieldName(f.to ?? track.points[0] ?? null)} />
          <Button role="primary" icon="play" disabled={track.points.length < 2} onClick={() => { p.onReplay({ id: track.id, t: first, playing: true, speed: 4 }); p.onShowOnMap(); }}>{T("tr.replayMap")}</Button>
          {rp && (
            <Section plain id="replay" title={T("tr.replay")} ok open={isOpen("replay")} onToggle={toggle}>
              <ReplayBar lang={p.lang} track={track} replay={rp} onChange={p.onReplay} onClose={() => p.onReplay(null)} />
              {(() => { const c = pointAt(track.points, rp.t); return c ? <p className="mono small">{c.alt === null ? "---" : q("altitude", c.alt)} · {c.gs === null ? "---" : q("groundSpeed", c.gs)}</p> : null; })()}
            </Section>
          )}
        </div>
        <div className="fb-col">
          {f.minutes !== null && <h3>{T("fb.compare")}</h3>}
          {f.minutes === null ? null : match ? (
            <>
              <table className="fb-cmp">
                <thead><tr><th></th><th>{T("fb.plan")}</th><th>{T("fb.actual")}</th><th>{T("fb.gap")}</th></tr></thead>
                <tbody>
                  {planMin !== null && f.minutes !== null && <tr><td>{T("fb.time")}</td><td>{planMin} min</td><td>{f.minutes} min</td><td>{signed(f.minutes - planMin)} min</td></tr>}
                  <tr><td>{T("tr.distance")}</td><td>{dNum(plan.distanceM)} {dUnit}</td><td>{dNum(f.distance)} {dUnit}</td><td>{signed(dNum(f.distance) - dNum(plan.distanceM))} {dUnit}</td></tr>
                  {planMin !== null && f.minutes !== null && f.takeoffMs !== null && f.endMs !== null && <tr><td>{T("fb.arrival")}</td><td>{utcHm(f.takeoffMs + planMin * 60000)}</td><td>{utcHm(f.endMs)}</td><td>{signed(f.minutes - planMin)} min</td></tr>}
                </tbody>
              </table>
              {planMin === null ? <p className="muted small">{T("fb.noPlanTime")}</p> : !plan.withWind && <p className="muted small">{T("fb.noWind")}</p>}
            </>
          ) : (
            <p className="muted">{track.plan === undefined ? T("fb.oldFlight") : plan ? T("fb.otherRoute").replace("{route}", plan.routeName) : T("fb.noPlan")} {T("tr.distance")} : {q("distance", f.distance)}.</p>
          )}
          <label className="fb-field">
            <span>{T("tb.aircraft")}</span>
            <select value={ac?.id ?? ""} onChange={(e) => { const a = options.find((x) => x.id === e.target.value); p.onUpdate(track.id, { aircraft: a ? { id: a.id, name: a.name, registration: a.registration } : null }); }}>
              <option value="">{T("fb.chooseAircraft")}</option>
              {options.map((a) => <option key={a.id} value={a.id}>{[a.registration, a.name].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          <label className="fb-field">
            <span>{T("fb.notes")}</span>
            <textarea rows={2} value={note} placeholder={T("fb.notesHint")} onChange={(e) => { setNote(e.target.value); p.onUpdate(track.id, { note: e.target.value }); }} />
          </label>
          <div className="fb-sects">
            <Section plain id="profiles" title={T("fb.profiles")} ok open={isOpen("profiles")} onToggle={toggle}>
              <p className="mono small">{T("tr.maxAlt")} {st.maxAltitude === null ? "---" : q("altitude", st.maxAltitude)} · {T("tr.maxGs")} {st.maxGroundSpeed === null ? "---" : q("groundSpeed", st.maxGroundSpeed)}</p>
              <Profile points={track.points} pick={(pt) => pt.alt} unit={unitLabel("altitude", p.prefs)} conv={(v) => fromSI("altitude", p.prefs, v)} cursorT={rp?.t ?? null} label={T("tr.altitude")} />
              <Profile points={track.points} pick={(pt) => pt.gs} unit={unitLabel("groundSpeed", p.prefs)} conv={(v) => fromSI("groundSpeed", p.prefs, v)} cursorT={rp?.t ?? null} label={T("tr.speed")} />
            </Section>
            <Section plain id="export" title={T("tr.export")} ok open={isOpen("export")} onToggle={toggle}>
              <div className="choices">
                <button onClick={() => downloadFile(`${base}.gpx`, exportTrackGPX(track.name, track.points), "application/gpx+xml")}>GPX</button>
                <button onClick={() => downloadFile(`${base}.kml`, exportTrackKML(track.name, track.points), "application/vnd.google-earth.kml+xml")}>KML</button>
                <button onClick={() => downloadFile(`${base}.igc`, exportTrackIGC(track.points, { aircraftType: ac?.name ?? "", registration: ac?.registration ?? "" }), "text/plain")}>IGC</button>
              </div>
              <p className="muted small">{T("tr.igcNote")}</p>
            </Section>
            <Section plain id="rename" title={T("tr.rename")} ok open={isOpen("rename")} onToggle={toggle}>
              <label className="numfield">
                <span>{T("nav.name")}</span>
                <input className="field" defaultValue={track.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== track.name && p.onUpdate(track.id, { name: e.target.value.trim() })} />
              </label>
            </Section>
          </div>
          <div className="choices">
            <ConfirmButton label={T("nav.delete")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => { if (rp) p.onReplay(null); p.onRemove(track.id); p.onSelect(null); }} />
          </div>
        </div>
      </div>
    </div>
  );
}
