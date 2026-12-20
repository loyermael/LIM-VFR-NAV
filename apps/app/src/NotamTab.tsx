import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { Answer } from "./ui/Answer";
import { Source } from "./ui/Source";
import { ConfirmButton } from "./ui/ConfirmButton";
import { useMemo, useState } from "react";
import { airspacesAlongRoute, type Airfield, type Airspace } from "@lim/core";
import { t, type Key, type Lang } from "./i18n";
import { icaoAt, likelyAlternates, notamSubject, notamsForFlight, type Notam, type NotamRole, type NotamSet } from "./notam";
import type { RouteRecord } from "./routeEdit";

const KEY_STORAGE = "lim.notam.apiKey";
const readKey = () => { try { return localStorage.getItem(KEY_STORAGE) ?? ""; } catch { return ""; } };
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ") + "Z";
const ageText = (ms: number, now: number) => {
  const h = Math.max(0, Math.round((now - ms) / 3_600_000));
  return h < 1 ? "< 1 h" : h < 48 ? `${h} h` : `${Math.round(h / 24)} j`;
};

/** Carte d'un NOTAM (utilisée dans l'onglet NOTAM et dans la fiche d'un terrain). */
export function NotamCard({ lang, n, role }: { lang: Lang; n: Notam; role: NotamRole | null }) {
  const T = (k: Key) => t(lang, k);
  const roleLabel: Record<NotamRole, Key> = { dep: "notam.role.dep", arr: "notam.role.arr", via: "notam.role.via", alt: "notam.role.alt", route: "notam.role.route", other: "notam.role.other" };
  return (
    <div className="wx-card kind-notam">
      <div className="wx-head">
        <Icon name="scroll-text" size={16} className="kind-icon" />
        <b>{n.id}</b> <span className="muted small">{n.locations.join(" ") || n.fir}</span>
        {role && <span className="badge">{T(roleLabel[role])}</span>}
      </div>
      <div className="small"><b>{notamSubject(n.qcode)}</b></div>
      <p className="notam-text">{n.text}</p>
      <div className="muted small">
        {n.fromMs !== null ? utc(n.fromMs) : "---"} → {n.toMs === null ? T("notam.perm") : utc(n.toMs)}{n.estimated ? " (EST)" : ""}
        {n.schedule ? ` · ${n.schedule}` : ""}
        {n.lowerText || n.upperText ? ` · ${n.lowerText || "SFC"} → ${n.upperText || "UNL"}` : ""}
      </div>
      <details className="rawbox"><summary>{T("wx.raw")}</summary><pre className="wx-raw">{n.raw}</pre></details>
    </div>
  );
}

/** Clé du service NOTAM (Réglages › Connexions). Elle reste sur l'appareil et n'est envoyée qu'à ce service. */
export function NotamKeyPanel(p: { lang: Lang }) {
  const T = (k: Key) => t(p.lang, k);
  const [key, setKey] = useState(readKey);
  const save = (v: string) => { setKey(v); try { localStorage.setItem(KEY_STORAGE, v); } catch { /* stockage bloqué */ } };
  return (
    <div>
      <h3>{T("notam.api")}</h3>
      <label className="numfield">
        <span>{T("notam.apiKey")}</span>
        <input className="field mono" type="password" autoComplete="off" value={key} onChange={(e) => save(e.target.value)} />
      </label>
      <p className="muted small">{T("notam.keyStays")} {T("notam.apiHelp")}</p>
    </div>
  );
}

/**
 * Onglet NOTAM (écran Route) : import d'un texte NOTAM, récupération par API avec sa propre clé, puis NOTAM du vol rangés par groupes :
 * terrain de départ, terrain d'arrivée, autres points posés sur un terrain, dégagements probables, dangers sur la route.
 */
export function NotamTab(p: {
  lang: Lang;
  route: RouteRecord | null;
  airfields: readonly Airfield[];
  /** Espaces aériens (zones réglementées, activités…) pour lister les zones que la route peut rencontrer. */
  airspaces: readonly Airspace[];
  set: NotamSet | null;
  nowMs: number;
  window: { startMs: number; endMs: number };
  /** Analyse un texte et l'ajoute ; rend un message d'erreur ou null. */
  onImportText: (text: string, source: string) => Promise<string | null>;
  /** Interroge le service avec la clé ; rend un message d'erreur ou null. */
  onFetchApi: (key: string) => Promise<string | null>;
  onClear: () => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const [text, setText] = useState("");
  const key = readKey().trim();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const items = p.set?.items ?? [];
  const relevant = useMemo(
    () => (p.route && p.route.points.length > 0 ? notamsForFlight(items, p.route.points, p.airfields, p.window) : []),
    [items, p.route, p.airfields, p.window],
  );
  const others = useMemo(() => {
    const ids = new Set(relevant.map((r) => r.notam.id));
    return items.filter((n) => !ids.has(n.id) && (n.toMs === null || n.toMs >= p.nowMs));
  }, [items, relevant, p.nowMs]);

  const run = async (fn: () => Promise<string | null>, okText: string) => {
    setBusy(true);
    setMsg(null);
    const err = await fn();
    setMsg(err ? { ok: false, text: err } : { ok: true, text: okText });
    setBusy(false);
  };

  const adName = (icao: string | null) => (icao ? (p.airfields.find((x) => x.icao === icao)?.name ?? "") : "");
  const depIcao = p.route && p.route.points[0] ? icaoAt(p.route.points[0].position, p.airfields) : null;
  const arrIcao = p.route && p.route.points.length > 1 ? icaoAt(p.route.points[p.route.points.length - 1]!.position, p.airfields) : null;
  const alternates = useMemo(() => (p.route ? likelyAlternates(p.route.points, p.airfields) : []), [p.route, p.airfields]);
  const pts = p.route?.points ?? [];
  const sameAd = !!depIcao && depIcao === arrIcao;
  const viaIcaos = useMemo(() => {
    const out: string[] = [];
    for (const pt of pts.slice(1, -1)) { const i = icaoAt(pt.position, p.airfields); if (i && i !== depIcao && i !== arrIcao && !out.includes(i)) out.push(i); }
    return out;
  }, [pts, p.airfields, depIcao, arrIcao]);
  /** Zones traversées par la route qui peuvent faire l'objet d'un NOTAM (réglementées, dangereuses, activités). */
  const zones = useMemo(() => {
    if (!p.route || p.route.points.length < 2) return [] as Airspace[];
    const seen = new Set<string>();
    return airspacesAlongRoute(p.route, p.airspaces.filter((a) => a.group === "restricted" || a.group === "activity"))
      .map((h) => h.airspace)
      .filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)));
  }, [p.route, p.airspaces]);
  /** Un import ne couvre pas forcément tous les terrains : on dit « aucun dans l'import », jamais « rien à signaler ». */
  const emptyMark = () => (p.set ? <span className="muted small">{T("notam.none")}</span> : null);
  const adRow = (role: NotamRole, icao: string) => {
    const list = relevant.filter((r) => r.role === role && r.notam.locations.includes(icao));
    if (list.length === 0) {
      return <p className="notam-empty" key={`${role}-${icao}`}><b>{icao}</b> <span className="muted small">{adName(icao)}</span> {emptyMark()}</p>;
    }
    return (
      <div className="notam-field" key={`${role}-${icao}`}>
        <div className="notam-field-head"><b>{icao}</b> <span className="muted small">{adName(icao)}</span></div>
        {list.length === 0 ? <p className="muted small">{T("notam.none")}</p> : list.map((r) => <NotamCard key={r.notam.id} lang={p.lang} n={r.notam} role={r.role} />)}
      </div>
    );
  };
  const routeNotams = relevant.filter((r) => r.role === "route");

  const stale = p.set !== null && p.nowMs - p.set.importedAtMs > 24 * 3_600_000;
  const hasRoute = !!p.route && p.route.points.length > 0;
  const n = (k: Key, v: number) => T(k).replace("{n}", String(v));
  const answer = p.set === null
    ? <Answer level="caution" title={T("notam.noneImported")}>{T("notam.unknown")}</Answer>
    : (
      <Answer level={stale ? "caution" : "info"} title={!hasRoute ? n("notam.nImported", items.length) : relevant.length > 0 ? n("notam.nFlight", relevant.length) : T("notam.zeroFlight")}>
        {hasRoute && `${n("notam.nImported", items.length)}, `}{T("notam.received")} {utc(p.set.importedAtMs)} ({ageText(p.set.importedAtMs, p.nowMs)}){stale ? ` : ${T("notam.stale")}` : ""}
      </Answer>
    );
  const importBox = (
    <>
      {p.set && <h3>{T("notam.import")}</h3>}
      <textarea className="notam-paste" rows={4} value={text} placeholder={T("notam.paste")} aria-label={T("notam.paste")} onChange={(e) => setText(e.target.value)} />
      <div className="choices">
        <Button role="primary" icon="scroll-text" disabled={busy || text.trim() === ""} onClick={() => void run(async () => { const r = await p.onImportText(text, "texte"); if (!r) setText(""); return r; }, T("notam.imported"))}>{T("notam.analyse")}</Button>
        <label className="filebtn has-icon">
          <Icon name="upload" size={20} />{T("notam.file")}
          <input type="file" hidden accept=".txt,.text,.notam" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => p.onImportText(await f.text(), f.name), T("notam.imported")); }} />
        </label>
        {key !== "" && <Button icon="download" disabled={busy || !hasRoute} onClick={() => void run(() => p.onFetchApi(key), T("notam.imported"))}>{busy ? T("notam.fetching") : T("notam.fetch")}</Button>}
        {p.set && <ConfirmButton className="end" label={T("notam.clear")} confirmLabel={T("tr.confirmDelete")} onConfirm={p.onClear} />}
      </div>
      {msg && <p className={msg.ok ? "muted small" : "error"} role="status">{msg.text}</p>}
      {key === "" && <p className="src">{T("notam.autoHint")}</p>}
    </>
  );
  const zoneRows = zones.map((z) => (
    <div className="inforow" key={z.id}><span><b>{z.name}</b></span><small>{z.typeLabel} · {z.lower.label} → {z.upper.label}</small></div>
  ));
  /** Sans import, une seule liste de terrains : l'alerte est déjà en haut, elle n'est pas répétée. */
  const plain = (
    <>
      {(depIcao || arrIcao || viaIcaos.length > 0 || alternates.length > 0) && (
        <>
          <h3>{T("notam.ads")}</h3>
          <div className="infolist">
            {([
              ...(depIcao ? [[depIcao, T("notam.role.dep")]] : []),
              ...(arrIcao && !sameAd ? [[arrIcao, T("notam.role.arr")]] : []),
              ...viaIcaos.map((i) => [i, T("notam.role.via")]),
              ...alternates.map((i) => [i, T("notam.role.alt")]),
            ] as [string, string][]).map(([i, role]) => <div className="inforow" key={`${i}-${role}`}><span><b className="mono">{i}</b> {adName(i)}</span><small>{role}</small></div>)}
          </div>
        </>
      )}
      {zones.length > 0 && (
        <details className="acc">
          <summary>{zones.length} {T("notam.zones")}<Icon name="chevron-down" size={20} /></summary>
          {zoneRows}
        </details>
      )}
    </>
  );
  const groups = (
    <>
      {hasRoute && (
        <>
          {depIcao && (
            <section className="notam-group">
              <h3>{T(sameAd ? "notam.group.depArr" : "notam.group.dep")}</h3>
              {adRow("dep", depIcao)}
            </section>
          )}
          {!sameAd && arrIcao && (
            <section className="notam-group">
              <h3>{T("notam.group.arr")}</h3>
              {adRow("arr", arrIcao)}
            </section>
          )}
          {viaIcaos.length > 0 && (
            <section className="notam-group">
              <h3>{T("notam.group.via")}</h3>
              {viaIcaos.map((i) => adRow("via", i))}
            </section>
          )}
          {alternates.length > 0 && (
            <section className="notam-group">
              <h3>{T("notam.group.alt")}</h3>
              {alternates.map((i) => adRow("alt", i))}
            </section>
          )}
          {pts.length >= 2 && (
            <section className="notam-group">
              <h3>{T("notam.group.route")}</h3>
              {routeNotams.map((r) => <NotamCard key={r.notam.id} lang={p.lang} n={r.notam} role={r.role} />)}
              {routeNotams.length === 0 && <p className="muted small">{T("notam.none")}</p>}
              {zones.length > 0 && (
                <details className="acc">
                  <summary>{zones.length} {T("notam.zones")}<Icon name="chevron-down" size={20} /></summary>
                  {zoneRows}
                </details>
              )}
            </section>
          )}
        </>
      )}
      {others.length > 0 && (
        <>
          <div className="choices">
            <Button icon="eye" onClick={() => setShowAll(!showAll)}>{showAll ? T("notam.hideOthers") : `${T("notam.showOthers")} (${others.length})`}</Button>
          </div>
          {showAll && others.map((x) => <NotamCard key={x.id} lang={p.lang} n={x} role={null} />)}
        </>
      )}
    </>
  );

  return (
    <div className="navscreen">
      {answer}
      <div className="cols">
        <div className="col">{p.set ? groups : importBox}</div>
        <div className="col">{p.set ? importBox : plain}</div>
      </div>
      <Source text={T("src.briefing")} links={["SOFIA", "SIA"]} or={T("ui.or")} />
    </div>
  );
}
