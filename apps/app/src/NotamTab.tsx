import { useMemo, useState } from "react";
import type { Airfield } from "@lim/core";
import { Answer } from "./ui/Answer";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { Icon, type IconName } from "./ui/Icon";
import { Source } from "./ui/Source";
import { t, type Key, type Lang } from "./i18n";
import { icaoAt, likelyAlternates, notamFirst, notamSubject, notamTitle, notamsAtAirfield, notamsForFlight, type Notam, type NotamRole, type NotamSet } from "./notam";
import { NOTAM_STALE_MS, fieldState, manualOf, notamCoverage } from "./notamSofia";
import type { RouteRecord } from "./routeEdit";
import { ageText, localTime } from "./wxFormat";

const two = (v: number) => String(v).padStart(2, "0");
const utc = (ms: number) => { const d = new Date(ms); return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${two(d.getUTCFullYear() % 100)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const soon = (ms: number, nowMs: number) => Math.abs(ms - nowMs) < 36 * 3_600_000;
/** « 4 janvier », avec l'année si la date est lointaine ; l'heure locale si c'est pour bientôt. Date UTC, comme le NOTAM : une fin le 31/12 à 23:59 UTC reste « 31 décembre ». */
const when = (ms: number, nowMs: number, lang: Lang) => {
  if (soon(ms, nowMs)) return localTime(ms, nowMs, lang);
  const s = new Date(ms).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { timeZone: "UTC", day: "numeric", month: "long", ...(Math.abs(ms - nowMs) > 300 * 86_400_000 ? { year: "numeric" } : {}) });
  return lang === "fr" ? s.replace(/^1 /, "1er ") : s;
};
export const notamAge = (atMs: number, nowMs: number) => { const m = Math.floor((nowMs - atMs) / 60_000); return m < 1 ? "< 1 min" : ageText(m); };
const ICON: Record<string, IconName> = { M: "runway", F: "info", L: "sun", O: "triangle-alert", R: "map", A: "layers", C: "radio", N: "radio", I: "radio", S: "radio", W: "triangle-alert", G: "radio", P: "route" };
const iconOf = (q: string): IconName => (q.slice(1, 3) === "FU" ? "fuel" : ICON[q[1] ?? ""] ?? "info");
const supOf = (text: string) => /SUP\s+(?:AIP\s+)?(\d+\/\d+)/.exec(text)?.[1] ?? null;

/** Un NOTAM : titre simple, validité, texte officiel ; toucher pour les dates, horaires, altitudes et le message brut. */
export function NotamRow({ lang, n, nowMs, place }: { lang: Lang; n: Notam; nowMs: number; place?: boolean }) {
  const T = (k: Key) => t(lang, k);
  const [open, setOpen] = useState(false);
  const levels = n.lowerText || n.upperText ? `${n.lowerText || "SFC"} → ${n.upperText || "UNL"}` : "";
  const sup = supOf(n.text);
  const sub = [
    place ? n.locations.join(" ") || n.fir : "",
    n.fromMs !== null && n.fromMs > nowMs ? T(soon(n.fromMs, nowMs) ? "notam.fromTime" : "notam.from").replace("{d}", when(n.fromMs, nowMs, lang)) : "",
    n.toMs === null ? T("notam.permanent") : T(soon(n.toMs, nowMs) ? "notam.untilTime" : "notam.until").replace("{d}", when(n.toMs, nowMs, lang)),
    levels,
    n.schedule ? T("notam.hoursCheck") : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className={`nt${notamFirst(n) ? " first" : ""}`}>
      <button className="nt-main" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={iconOf(n.qcode)} size={24} />
        <span><b>{notamTitle(n.qcode, lang)}</b><small>{sub}</small></span>
        <Icon name={open ? "chevron-up" : "chevron-down"} size={20} />
        <span className={`nt-text${open ? " all" : ""}`}>{n.text}</span>
      </button>
      {open && (
        <div className="nt-in">
          <dl>
            <dt>{T("notam.number")}</dt><dd className="mono">{n.id}</dd>
            <dt>{T("notam.valid")}</dt><dd>{n.fromMs !== null ? utc(n.fromMs) : "---"} → {n.toMs === null ? T("notam.perm") : utc(n.toMs)}{n.estimated ? " (EST)" : ""}</dd>
            {n.schedule && <><dt>{T("notam.hours")}</dt><dd>{n.schedule}</dd></>}
            {levels && <><dt>{T("notam.levels")}</dt><dd>{levels}</dd></>}
            {sup && <><dt>{T("notam.doc")}</dt><dd><a href="https://www.sia.aviation-civile.gouv.fr/" target="_blank" rel="noreferrer">{T("notam.supLink").replace("{n}", sup)}</a></dd></>}
          </dl>
          <details className="rawbox"><summary>{T("wx.raw")}</summary><pre className="wx-raw">{n.raw}</pre></details>
        </div>
      )}
    </div>
  );
}

const SHOWN = 5;
/** NOTAM d'un lieu : ceux à lire d'abord en tête ; au-delà de cinq, le reste (souvent des grues) est replié mais compté. */
function Rows(p: { lang: Lang; list: readonly Notam[]; nowMs: number; place?: boolean }) {
  const sorted = [...p.list].sort((a, b) => Number(notamFirst(b)) - Number(notamFirst(a)));
  const keep = sorted.length <= SHOWN + 1 ? sorted.length : Math.max(SHOWN, sorted.filter(notamFirst).length);
  const rows = (l: readonly Notam[]) => l.map((n) => <NotamRow key={n.id} lang={p.lang} n={n} nowMs={p.nowMs} place={p.place ?? false} />);
  const rest = sorted.slice(keep);
  return (
    <>
      {rows(sorted.slice(0, keep))}
      {rest.length > 0 && (
        <details className="nt-more">
          <summary>
            <span>{t(p.lang, rest.length === 1 ? "notam.other1" : "notam.otherN").replace("{n}", String(rest.length))}<small>{[...new Set(rest.map((n) => notamSubject(n.qcode, p.lang)))].slice(0, 4).join(", ")}</small></span>
            <Icon name="chevron-down" size={20} />
          </summary>
          {rows(rest)}
        </details>
      )}
    </>
  );
}

/** Pourquoi un terrain n'a pas de NOTAM sûrs : pas reçu, hors de France, ou inconnu de SOFIA. null = bien reçu. Jamais « rien à signaler ». */
export function fieldNote(set: NotamSet | null, icao: string): { key: Key; bad: boolean } | null {
  const s = fieldState(set, icao);
  return s === "ok" ? null : { key: s === "missing" ? "notam.fieldMissing" : s === "abroad" ? "notam.fieldAbroad" : "notam.fieldUnlisted", bad: s !== "unlisted" };
}

/** Onglet NOTAM (écran Route) : chargés tout seuls, rangés dans l'ordre du vol. Maquette : `design-notam.html`. */
export function NotamTab(p: {
  lang: Lang;
  route: RouteRecord | null;
  airfields: readonly Airfield[];
  set: NotamSet | null;
  nowMs: number;
  window: { startMs: number; endMs: number };
  busy: boolean;
  /** La dernière demande a échoué, au moins en partie. */
  failed: boolean;
  onRefresh: () => void;
  onDrawRoute: () => void;
  onOpenData: () => void;
  /** Analyse un texte et l'ajoute ; rend un message d'erreur ou null. */
  onImportText: (text: string) => Promise<string | null>;
  onClearManual: () => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const fill = (k: Key, v: Record<string, string | number>) => Object.entries(v).reduce((s, [a, b]) => s.replace(`{${a}}`, String(b)), T(k));
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const hasRoute = !!p.route && p.route.points.length > 0;
  const items = p.set?.items;
  // À la minute : inutile de refaire le calcul chaque seconde.
  const startMin = Math.floor(p.window.startMs / 60_000), endMin = Math.ceil(p.window.endMs / 60_000);
  const places = useMemo(() => {
    const pts = p.route?.points ?? [];
    const at = pts.map((x) => icaoAt(x.position, p.airfields));
    const dep = at[0] ?? null, arr = at.length > 1 ? at[at.length - 1] ?? null : null;
    return { dep, arr, via: [...new Set(at.slice(1, -1))].filter((i): i is string => !!i && i !== dep && i !== arr), alt: likelyAlternates(pts, p.airfields) };
  }, [p.route, p.airfields]);
  const relevant = useMemo(
    () => (p.route && p.route.points.length > 0 ? notamsForFlight(items ?? [], p.route.points, p.airfields, { startMs: startMin * 60_000, endMs: endMin * 60_000 }) : []),
    [items, p.route, p.airfields, startMin, endMin],
  );
  const name = (icao: string) => p.airfields.find((x) => x.icao === icao)?.name || icao;

  const card = (icao: string, role: Key, list: readonly Notam[]) => {
    const note = fieldNote(p.set, icao);
    const label = name(icao);
    return (
      <section className={`ntp${note?.bad ? " na" : list.some(notamFirst) ? " first" : ""}`} key={icao}>
        <div className="ntp-h"><h3>{label}{label !== icao && <small>{icao}</small>}</h3><span>{T(role)}</span></div>
        {note && <p className={note.bad ? "strong" : undefined}>{T(note.key)}</p>}
        {!note && list.length === 0 && <p>{T("notam.noneAd")}</p>}
        <Rows lang={p.lang} list={list} nowMs={p.nowMs} />
      </section>
    );
  };
  /** Départ ou arrivée posé hors d'un terrain connu. */
  const nowhere = (role: Key) => (
    <section className="ntp na"><div className="ntp-h"><h3>{T(role === "notam.role.dep" ? "notam.unknownDep" : "notam.unknownArr")}</h3><span>{T(role)}</span></div><p className="strong">{T("notam.unknownField")}</p></section>
  );
  const of = (role: NotamRole, icao?: string) => relevant.filter((r) => r.role === role && (!icao || r.notam.locations.includes(icao))).map((r) => r.notam);

  const own = [...new Set([places.dep, ...places.via, places.arr].filter((x): x is string => x !== null))];
  const cover = notamCoverage(p.set, own);
  /** Sans la liste des terrains, impossible de savoir d'où part le vol : à dire, sinon la page semble complète. */
  const noFields = p.airfields.length === 0;
  const atMs = hasRoute ? notamCoverage(p.set, [...own, ...places.alt]).atMs : p.set?.parts?.length ? p.set.importedAtMs : null;
  const stale = atMs !== null && p.nowMs - atMs > NOTAM_STALE_MS;
  const flight = relevant.filter((r) => r.role !== "alt" && r.role !== "wide");
  const wide = of("wide"), onRoute = of("route");
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const manual = manualOf(p.set);

  /** « À lire d'abord : piste (Villefranche), fréquence radio (Saint-Yan). » */
  const firstText = () => {
    const l = [...new Set(flight.filter((r) => notamFirst(r.notam)).map((r) => {
      const sub = notamSubject(r.notam.qcode, p.lang);
      const low = /^.[a-zà-ÿ]/.test(sub) ? sub.charAt(0).toLowerCase() + sub.slice(1) : sub;
      const icao = r.role === "route" ? undefined : own.find((i) => r.notam.locations.includes(i));
      return `${low} (${icao ? name(icao) : T("notam.role.route")})`;
    }))];
    return l.length === 0 ? "" : `${fill("notam.firstList", { l: l.slice(0, 3).join(", ") })}${l.length > 3 ? "…" : "."}`;
  };
  let answer;
  if (atMs === null) {
    answer = p.busy
      ? <Answer level="info" title={T("notam.loading")}>{T("notam.loadingText")}</Answer>
      : (
        <Answer level="bad" title={T(manual.length > 0 ? "notam.onlyManual" : "notam.notReceived")} action={<a className="filebtn has-icon" href="https://sofia-briefing.aviation-civile.gouv.fr/" target="_blank" rel="noreferrer"><Icon name="newspaper" size={20} />{T("notam.openSofia")}</a>}>
          {T(offline ? "notam.offline" : "notam.down")} {T("notam.unknown")}
        </Answer>
      );
  } else if (stale) {
    answer = <Answer level="bad" title={T("notam.tooOld")}>{fill("notam.tooOldText", { age: notamAge(atMs, p.nowMs) })}</Answer>;
  } else if (hasRoute && noFields) {
    answer = <Answer level="bad" title={T("notam.incomplete")} action={<Button icon="download" onClick={p.onOpenData}>{T("wxd.goData")}</Button>}>{T("notam.noFields")}</Answer>;
  } else if (hasRoute && (cover.missing.length > 0 || cover.noRegion)) {
    answer = <Answer level="bad" title={T("notam.incomplete")}>{fill("notam.incompleteText", { l: [...cover.missing.map(name), ...(cover.noRegion ? [T("notam.role.route")] : [])].join(", ") })}</Answer>;
  } else if (hasRoute && cover.toMs !== null && p.window.endMs > cover.toMs) {
    answer = <Answer level="caution" title={T("notam.tooFar")}>{fill("notam.tooFarText", { d: localTime(cover.toMs, p.nowMs, p.lang) })}</Answer>;
  } else if (hasRoute) {
    const first = firstText();
    answer = (
      <Answer level={first ? "caution" : "info"} title={flight.length === 0 ? T("notam.zeroFlight") : fill(flight.length === 1 ? "notam.nFlight1" : "notam.nFlight", { n: flight.length })}>
        {first || T("notam.readAll")}
      </Answer>
    );
  }
  const fresh = (
    <div className="wx-fresh">
      <span className={atMs === null || stale || p.failed ? "wx-old" : undefined}>
        {atMs === null ? T("notam.never") : fill("notam.fetched", { age: notamAge(atMs, p.nowMs) })}
        {p.failed && atMs !== null && !p.busy ? ` · ${T("notam.lastFailed")}` : ""}
      </span>
      <Button icon="refresh-cw" disabled={p.busy} aria-busy={p.busy} onClick={p.onRefresh}>{p.busy ? T("notam.fetching") : T("wxd.refresh")}</Button>
    </div>
  );
  const add = async (get: () => Promise<string> | string) => {
    const err = await p.onImportText(await get());
    if (!err) setText("");
    setMsg(err ? { ok: false, text: err } : { ok: true, text: T("notam.imported") });
  };
  const hand = (
    <details className="ntfold">
      <summary>
        <Icon name="clipboard-list" size={24} />
        <span>{T("notam.import")}<small>{manual.length > 0 ? fill("notam.manualN", { n: manual.length }) : T("notam.importHint")}</small></span>
        <Icon name="chevron-down" size={20} />
      </summary>
      <div className="ntfold-in">
        <textarea className="notam-paste" rows={4} value={text} placeholder={T("notam.paste")} aria-label={T("notam.paste")} onChange={(e) => setText(e.target.value)} />
        <div className="choices">
          <Button icon="scroll-text" disabled={text.trim() === ""} onClick={() => void add(() => text)}>{T("notam.analyse")}</Button>
          <label className="filebtn has-icon">
            <Icon name="upload" size={20} />{T("notam.file")}
            <input type="file" hidden accept=".txt,.text,.notam" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void add(() => f.text()); }} />
          </label>
          {manual.length > 0 && <ConfirmButton className="end" label={T("notam.clear")} confirmLabel={T("tr.confirmDelete")} onConfirm={p.onClearManual} />}
        </div>
        {msg && <p className={msg.ok ? "muted small" : "error"} role="status">{msg.text}</p>}
      </div>
    </details>
  );
  const foot = (
    <>
      <p className="src">{atMs === null ? T("notam.src") : fill("notam.srcAt", { d: localTime(atMs, p.nowMs, p.lang) })} {T("notam.srcNote")}</p>
      <Source text={T("src.briefing")} links={["SOFIA", "SIA"]} or={T("ui.or")} />
    </>
  );

  if (!hasRoute) {
    const q = query.trim().toLowerCase();
    const exact = (x: Airfield) => Number(x.icao?.toLowerCase() === q);
    const found = q.length < 2 ? [] : p.airfields
      .filter((x) => x.icao && (x.icao.toLowerCase().includes(q) || x.name.toLowerCase().includes(q)))
      .sort((a, b) => exact(b) - exact(a) || a.name.localeCompare(b.name)).slice(0, 5);
    return (
      <div className="navscreen notams">
        <div className="emptybox">
          <h3>{T("wxb.norouteTitle")}</h3>
          <p>{T("notam.noroute")}</p>
          <Button role="primary" icon="route" onClick={p.onDrawRoute}>{T("wxb.draw")}</Button>
        </div>
        {answer}
        {fresh}
        <h3>{T("notam.seeField")}</h3>
        <label className="wxsearch"><Icon name="search" size={20} /><input type="search" placeholder={T("wxm.search")} aria-label={T("wxm.search")} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        {q.length >= 2 && found.length === 0 && <p className="muted">{T("wxm.none")}</p>}
        {found.map((x) => card(x.icao!, "notam.field", notamsAtAirfield(items ?? [], x.icao, p.nowMs)))}
        {hand}
        {foot}
      </div>
    );
  }
  const round = places.dep !== null && places.dep === places.arr;
  return (
    <div className="navscreen notams">
      {answer}
      {fresh}
      {(atMs !== null || (manual.length > 0 && !p.busy)) && (
        <>
          <div className="ntcols">
            <div>
              {places.dep ? card(places.dep, round ? "notam.role.depArr" : "notam.role.dep", of("dep", places.dep)) : !noFields && nowhere("notam.role.dep")}
              {places.via.map((i) => card(i, "notam.role.via", of("via", i)))}
              <section className={`ntp${cover.noRegion ? " na" : onRoute.some(notamFirst) ? " first" : ""}`}>
                <div className="ntp-h"><h3>{T("notam.between")}</h3><span>{T("notam.within")}</span></div>
                {cover.noRegion ? <p className="strong">{T("notam.routeMissing")}</p> : onRoute.length === 0 && <p>{T("notam.noneRoute")}</p>}
                <Rows lang={p.lang} list={onRoute} nowMs={p.nowMs} place />
              </section>
            </div>
            <div>
              {places.arr ? !round && card(places.arr, "notam.role.arr", of("arr", places.arr)) : !noFields && p.route!.points.length > 1 && nowhere("notam.role.arr")}
              {places.alt.map((i) => card(i, "notam.role.alt", of("alt", i)))}
            </div>
          </div>
          {wide.length > 0 && (
            <details className="ntfold">
              <summary><Icon name="map" size={24} /><span>{fill("notam.wide", { n: wide.length })}<small>{T("notam.wideHint")}</small></span><Icon name="chevron-down" size={20} /></summary>
              {wide.map((n) => <NotamRow key={n.id} lang={p.lang} n={n} nowMs={p.nowMs} place />)}
            </details>
          )}
        </>
      )}
      {hand}
      {foot}
    </div>
  );
}
