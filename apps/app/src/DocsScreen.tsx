import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { useEffect, useMemo, useRef, useState } from "react";
import { fitGeoref, georefFromRunway, georefMetrics, parseCoordinate, type Airfield, type ControlPoint } from "@lim/core";
import { t, type Key, type Lang } from "./i18n";
import { DOC_KINDS, isPdf, newDoc, type DocKind, type DocRecord } from "./docStore";
import { RENDER_SCALE, imageSize, renderPdfPage } from "./pdfRender";
import { Section } from "./Section";
import { autoGeoreference, loadVacIndex, vacAvailability } from "./vacAuto";
import { DocReader } from "./DocReader";
import { loadRecent, pushRecent, replacedIds, routeAirfields, type RouteRole } from "./docLibrary";

const KIND_KEYS: Record<DocKind, Key> = { vac: "dc.kind.vac", aip: "dc.kind.aip", sup: "dc.kind.sup", other: "dc.kind.other" };

interface Rendered { readonly url: string; readonly blob: Blob; readonly width: number; readonly height: number; readonly pages: number }

/** Rend la page demandée d'un document (PDF via pdf.js, image telle quelle). */
function useRendered(doc: DocRecord, page: number | null) {
  const [r, setR] = useState<Rendered | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    setR(null);
    setError(null);
    if (page === null) return;
    (async () => {
      try {
        if (isPdf(doc)) {
          const p = await renderPdfPage(doc.data, page);
          url = URL.createObjectURL(p.blob);
          if (alive) setR({ url, blob: p.blob, width: p.width, height: p.height, pages: p.pages });
        } else {
          const s = await imageSize(doc.data);
          url = URL.createObjectURL(doc.data);
          if (alive) setR({ url, blob: doc.data, width: s.width, height: s.height, pages: 1 });
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id, doc.data, page]); // eslint-disable-line react-hooks/exhaustive-deps
  return { r, error };
}

interface Mark { readonly px: number; readonly py: number; readonly label: string; readonly pending?: boolean }

/** Image de carte dans un cadre défilant, avec zoom et repères ; un appui renvoie le pixel de l'image. */
function ChartImage(p: { r: Rendered; zoom: number; marks?: readonly Mark[]; onPick?: (px: number, py: number) => void; alt: string }) {
  const img = useRef<HTMLImageElement>(null);
  return (
    <div className="chartview">
      <div className="chartinner" style={{ width: `${p.zoom * 100}%` }}>
        <img
          ref={img}
          src={p.r.url}
          alt={p.alt}
          draggable={false}
          onClick={(e) => {
            if (!p.onPick || !img.current) return;
            const b = img.current.getBoundingClientRect();
            p.onPick(((e.clientX - b.left) / b.width) * p.r.width, ((e.clientY - b.top) / b.height) * p.r.height);
          }}
        />
        {(p.marks ?? []).map((m, i) => (
          <span key={i} className={m.pending ? "mark pending" : "mark"} style={{ left: `${(m.px / p.r.width) * 100}%`, top: `${(m.py / p.r.height) * 100}%` }}>
            <b>{m.label}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function ZoomBar(p: { zoom: number; onZoom: (z: number) => void }) {
  return (
    <div className="choices">
      <button aria-label="zoom −" title="zoom −" onClick={() => p.onZoom(Math.max(1, p.zoom / 1.5))}><Icon name="minus" size={20} /></button>
      <button aria-label="zoom +" title="zoom +" onClick={() => p.onZoom(Math.min(6, p.zoom * 1.5))}><Icon name="plus" size={20} /></button>
      <button onClick={() => p.onZoom(1)}>1:1</button>
    </div>
  );
}

function Calibrator(p: { lang: Lang; doc: DocRecord; airfield: Airfield | null; r: Rendered; page: number; onSave: (d: DocRecord) => void; onCancel: () => void }) {
  const T = (k: Key) => t(p.lang, k);
  const [pts, setPts] = useState<ControlPoint[]>([...(p.doc.georef?.points ?? [])]);
  const [pending, setPending] = useState<{ px: number; py: number } | null>(null);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const fit = useMemo(() => fitGeoref(pts), [pts]);
  // Assistant : cap et longueur d'une piste (base de données) + ses deux extrémités touchées sur la carte.
  const runways = (p.airfield?.runways ?? []).filter((r) => r.trueHeading !== null && r.lengthM !== null);
  const [rwy, setRwy] = useState(runways[0]?.designator ?? "");
  const [stage, setStage] = useState<"start" | "end" | "arp" | null>(null);
  const [taps, setTaps] = useState<{ start?: { px: number; py: number }; end?: { px: number; py: number } }>({});
  const [assisted, setAssisted] = useState(p.doc.georef?.assisted === true);
  const runway = runways.find((r) => r.designator === rwy) ?? null;
  const finishAssist = (arpPixel: { px: number; py: number } | null, start: { px: number; py: number }, end: { px: number; py: number }) => {
    if (!p.airfield || !runway) return;
    const res = georefFromRunway({ start, end, headingTrue: runway.trueHeading as number, lengthM: runway.lengthM as number, arp: p.airfield.position, arpPixel });
    setStage(null);
    setTaps({});
    if (!res) return setErr(T("as.failed"));
    setPts([...res.points]);
    setAssisted(true);
    setErr(null);
  };
  const onPick = (px: number, py: number) => {
    if (stage === "start") { setTaps({ start: { px, py } }); setStage("end"); return; }
    if (stage === "end" && taps.start) { setTaps({ ...taps, end: { px, py } }); setStage("arp"); return; }
    if (stage === "arp" && taps.start && taps.end) { finishAssist({ px, py }, taps.start, taps.end); return; }
    setPending({ px, py });
    setErr(null);
  };
  const add = () => {
    if (!pending) return setErr(T("dc.cal.needPixel"));
    const la = parseCoordinate(lat, "lat"), lo = parseCoordinate(lon, "lon");
    if (la === null || lo === null) return setErr(T("dc.cal.badCoord"));
    setPts([...pts, { px: pending.px, py: pending.py, lat: la, lon: lo }]);
    setAssisted(false); // un point de coordonnées connues a été ajouté : le calage est maintenant contrôlé par les écarts
    setPending(null);
    setLat("");
    setLon("");
    setErr(null);
  };
  const marks: Mark[] = [...pts.map((q, i) => ({ px: q.px, py: q.py, label: String(i + 1) })), ...(pending ? [{ px: pending.px, py: pending.py, label: "+", pending: true }] : [])];
  return (
    <div>
      <h3>{T("dc.cal.title")}</h3>
      {runway && p.airfield && (
        <div className="assist">
          <b>{T("as.title")}</b>
          <p className="muted small">{T("as.help")}</p>
          {stage === null ? (
            <div className="choices">
              <select className="field" value={rwy} aria-label={T("as.runway")} onChange={(e) => setRwy(e.target.value)}>
                {runways.map((r) => <option key={r.designator} value={r.designator}>{r.designator} · {Math.round(r.trueHeading as number)}°V · {Math.round(r.lengthM as number)} m</option>)}
              </select>
              <Button role="primary" onClick={() => { setStage("start"); setTaps({}); setErr(null); }}>{T("as.start")}</Button>
            </div>
          ) : (
            <div>
              <p className="assistnow" role="status">
                {stage === "start" && `1/3 ${T("as.tapStart")} ${rwy}`}
                {stage === "end" && `2/3 ${T("as.tapEnd")}`}
                {stage === "arp" && `3/3 ${T("as.tapArp")}`}
              </p>
              <div className="choices">
                {stage === "arp" && taps.start && taps.end && <button onClick={() => finishAssist(null, taps.start as { px: number; py: number }, taps.end as { px: number; py: number })}>{T("as.noArp")}</button>}
                <button onClick={() => { setStage(null); setTaps({}); }}>{T("dc.cal.cancel")}</button>
              </div>
            </div>
          )}
        </div>
      )}
      {!runway && <p className="muted small">{T("dc.cal.help")}</p>}
      <ZoomBar zoom={zoom} onZoom={setZoom} />
      <ChartImage r={p.r} zoom={zoom} marks={[...marks, ...(taps.start ? [{ px: taps.start.px, py: taps.start.py, label: "A", pending: true }] : []), ...(taps.end ? [{ px: taps.end.px, py: taps.end.py, label: "B", pending: true }] : [])]} onPick={onPick} alt={p.doc.name} />
      <div className="params">
        <label className="numfield"><span>{T("dc.cal.lat")}</span><input className="field" value={lat} placeholder="47°18'30&quot;N" onChange={(e) => setLat(e.target.value)} /></label>
        <label className="numfield"><span>{T("dc.cal.lon")}</span><input className="field" value={lon} placeholder="002°20'15&quot;E" onChange={(e) => setLon(e.target.value)} /></label>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="choices">
        <button disabled={!pending} onClick={add}>{T("dc.cal.add")}</button>
      </div>
      {pts.map((q, i) => (
        <div className="point-row" key={i} style={{ gridTemplateColumns: "28px 1fr auto auto" }}>
          <b className="mono">{i + 1}</b>
          <span className="mono small">{q.lat.toFixed(5)}, {q.lon.toFixed(5)}</span>
          <span className="mono small">{fit && pts.length >= 3 && !assisted ? `±${Math.round(fit.residuals[i] as number)} m` : ""}</span>
          <button aria-label={T("nav.delete")} title={T("nav.delete")} onClick={() => setPts(pts.filter((_, j) => j !== i))}><Icon name="trash-2" size={20} /></button>
        </div>
      ))}
      {pts.length < 2 && <p className="muted small">{T("dc.cal.min")}</p>}
      {fit && pts.length === 2 && <p className="muted small">{T("dc.cal.two")}</p>}
      {assisted && <p className="error" role="status">{T("as.approx")}</p>}
      {fit && pts.length >= 3 && !assisted && (
        <p className={fit.rmsError > 150 ? "error" : "muted small"}>{T("dc.cal.rms")} : {Math.round(fit.rmsError)} m{fit.rmsError > 150 ? ` — ${T("dc.cal.bad")}` : ""}</p>
      )}
      <div className="choices">
        <Button
          role="primary"
          disabled={!fit}
          onClick={() => fit && p.onSave({ ...p.doc, georef: { points: pts, georef: fit.georef, width: p.r.width, height: p.r.height, rmsError: fit.rmsError, assisted, page: p.page, image: p.r.blob, pdf: { page: p.page, frame: [0, 0, p.r.width / RENDER_SCALE, p.r.height / RENDER_SCALE] } } })}
        >
          {T("dc.cal.save")}
        </Button>
        <button onClick={p.onCancel}>{T("dc.cal.cancel")}</button>
      </div>
    </div>
  );
}

function DocDetail(p: { lang: Lang; doc: DocRecord; old: boolean; closeOnly: boolean; airfields: readonly Airfield[]; onPut: (d: DocRecord) => void; onRemove: (id: string) => void; onBack: () => void }) {
  const T = (k: Key) => t(p.lang, k);
  const d = p.doc;
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<"view" | "info" | "calibrate">("view");
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(d.georef || d.kind !== "vac" ? ["info"] : ["geo"]));
  const toggle = (id: string) => setOpen((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const { r, error } = useRendered(d, mode === "calibrate" ? page : null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoMsg, setAutoMsg] = useState<{ text: string; error: boolean } | null>(null);
  const runAuto = async () => {
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const res = await autoGeoreference(d, await loadVacIndex());
      if ("doc" in res) { p.onPut(res.doc); setAutoMsg({ text: T("va.done"), error: false }); }
      else setAutoMsg({ text: res.reason === "unknown-edition" ? T("va.unknown") : T("va.notPdf"), error: true });
    } catch (e) {
      setAutoMsg({ text: `${T("va.noIndex")} (${e instanceof Error ? e.message : String(e)})`, error: true });
    } finally {
      setAutoBusy(false);
    }
  };
  const g = d.georef;
  const metrics = g ? georefMetrics(g.georef, g.width, g.height) : null;
  return (
    <div className="navscreen docview">
      <div className="docbar">
        {p.closeOnly
          ? <button aria-label={T("dl.close")} title={T("dl.close")} onClick={p.onBack}><Icon name="x" size={20} /></button>
          : <button className="has-icon" onClick={p.onBack}><Icon name="arrow-left" size={20} />{T("dc.back")}</button>}
        <h3 className="doctitle">{d.icao ? `${d.icao} · ` : ""}{d.name}</h3>
        <span className="muted small docmeta">{T(KIND_KEYS[d.kind])}{d.sourceDate ? ` · ${d.sourceDate}` : ""}{g && <span className="stat-good lc-stat"><Icon name="circle-check" size={16} />{T("dc.geo.badge")}</span>}</span>
        {mode === "view" && <button className="has-icon docmore" title={T("rd.more")} onClick={() => setMode("info")}><Icon name="ellipsis" size={20} /><span>{T("rd.more")}</span></button>}
      </div>
      {p.old && <p className="stat-caution small infonote" role="status"><Icon name="diamond-alert" size={16} />{T("dl.oldDoc")}</p>}

      {mode === "view" && (
        <DocReader lang={p.lang} doc={d} onPage={setPage} />
      )}
      {mode === "info" && (
        <div className="docpanel">
          <div className="choices"><button className="has-icon" onClick={() => setMode("view")}><Icon name="arrow-left" size={20} />{T("rd.backDoc")}</button></div>
          <Section plain id="info" title={T("dc.info")} ok open={open.has("info")} onToggle={toggle}>
            <label className="numfield"><span>{T("nav.name")}</span><input className="field" defaultValue={d.name} key={`${d.id}-n`} onBlur={(e) => e.target.value.trim() && p.onPut({ ...d, name: e.target.value.trim() })} /></label>
            <div className="choices">
              {DOC_KINDS.map((k) => <button key={k} aria-pressed={d.kind === k} onClick={() => p.onPut({ ...d, kind: k })}>{T(KIND_KEYS[k])}</button>)}
            </div>
            <div className="params">
              <label className="numfield"><span>{T("dc.icao")}</span><input className="field" defaultValue={d.icao} key={`${d.id}-i`} maxLength={4} onBlur={(e) => p.onPut({ ...d, icao: e.target.value.trim().toUpperCase() })} /></label>
              <label className="numfield"><span>{T("dc.sourceDate")}</span><input className="field" defaultValue={d.sourceDate} key={`${d.id}-s`} placeholder="AIRAC 13/2026" onBlur={(e) => p.onPut({ ...d, sourceDate: e.target.value.trim() })} /></label>
            </div>
            <p className="muted small">{T("dc.stale")}</p>
          </Section>

          <Section id="geo" title={T("dc.geo")} ok={!!g} open={open.has("geo")} onToggle={toggle} okLabel={T("dc.geo.done")} todoLabel={T("dc.geo.todo")}>
            {g && metrics ? (
              <>
                <p className="muted small">{g.points.length} {T("dc.geo.points")} · {g.auto ? T("va.badge") : g.assisted ? T("as.badge") : `${T("dc.cal.rms")} ${Math.round(g.rmsError)} m`} · {metrics.metersPerPixel.toFixed(1)} m/px · {T("dc.geo.rotation")} {Math.round(metrics.rotationDeg)}°{g.page !== page ? ` · ${T("dc.geo.otherPage")} ${g.page}` : ""}</p>
                <div className="choices">
                  {(["auto", "on", "off"] as const).map((sh) => <button key={sh} aria-pressed={d.show === sh} onClick={() => p.onPut({ ...d, show: sh })}>{T(`dc.show.${sh}` as Key)}</button>)}
                </div>
                <p className="muted small">{T("dc.show.note")}</p>
              </>
            ) : <p className="muted small">{T("dc.geo.none")}</p>}
            {autoMsg && <p className={autoMsg.error ? "error" : "muted small"} role="status">{autoMsg.text}</p>}
            <div className="choices">
              {!g && isPdf(d) && <button disabled={autoBusy} onClick={runAuto}>{autoBusy ? T("dp.checking") : T("va.auto")}</button>}
              <button onClick={() => setMode("calibrate")}>{g ? `${T("dc.geo.redo")} (${T("rd.page")} ${page})` : `${T("dc.geo.start")} (${T("rd.page")} ${page})`}</button>
              {g && <button onClick={() => p.onPut({ ...d, georef: null })}>{T("dc.geo.remove")}</button>}
            </div>
          </Section>
          <div className="choices">
            <ConfirmButton label={T("nav.delete")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => { p.onRemove(d.id); p.onBack(); }} />
          </div>
        </div>
      )}
      {mode === "calibrate" && (
        <div className="docpanel">
          {error && <p className="error" role="alert">{T("dc.renderError")} : {error}</p>}
          {!r && !error && <p className="muted">{T("dc.rendering")}</p>}
          {r && <Calibrator lang={p.lang} doc={d} airfield={(d.icao && p.airfields.find((x) => x.icao === d.icao)) || null} r={r} page={page} onCancel={() => setMode("info")} onSave={(nd) => { p.onPut(nd); setMode("view"); }} />}
        </div>
      )}
    </div>
  );
}

interface DocsProps {
  lang: Lang;
  docs: readonly DocRecord[];
  openId: string | null;
  onOpen: (id: string | null) => void;
  onPut: (d: DocRecord) => void;
  onRemove: (id: string) => void;
  /** Télécharge la VAC publiée d'un terrain et la range ici ; rejette avec un message clair si c'est impossible. */
  onDownloadVac: (icao: string, onPercent: (text: string) => void) => Promise<void>;
  airfields: readonly Airfield[];
  /** Points de la route en cours (pour mettre ses terrains en tête), ou vide. */
  routePoints: readonly { position: { lat: number; lon: number } }[];
  /** Écran large : liste et document côte à côte. */
  wide: boolean;
}

const ROLE_KEYS: Record<RouteRole, Key> = { dep: "dl.dep", arr: "dl.arr", via: "dl.via" };

/** Une ligne de document : type, nom et date, état (calée, ancienne édition). */
function DocRow(p: { lang: Lang; d: DocRecord; sel: boolean; withIcao?: boolean; old: boolean; onOpen: (id: string) => void }) {
  const T = (k: Key) => t(p.lang, k);
  const d = p.d;
  return (
    <button className={p.sel ? "dl-row sel" : "dl-row"} onClick={() => p.onOpen(d.id)} aria-current={p.sel || undefined}>
      <span className={d.kind === "vac" ? "dl-k vac" : "dl-k"}>{d.kind === "sup" ? "SUP" : T(KIND_KEYS[d.kind]).toUpperCase().slice(0, 5)}</span>
      <span className="dl-n">
        <span>{p.withIcao && d.icao ? <b className="mono dl-icao">{d.icao} · </b> : null}{d.name}</span>
        <small>{d.sourceDate || T("dl.noDate")}</small>
      </span>
      {p.old ? <span className="dl-s stat-caution"><Icon name="diamond-alert" size={16} />{T("dl.old")}</span>
        : d.georef ? <span className="dl-s stat-good"><Icon name="circle-check" size={16} />{T("dl.onMap")}</span>
        : <span className="dl-s muted mono">{d.size < 104858 ? "< 0.1" : (d.size / 1048576).toFixed(1)} {T("dp.mb")}</span>}
    </button>
  );
}

/** Onglet « Documents » : bibliothèque (VAC, AIP, SUP AIP, autres), lecteur et calage des cartes. */
export function DocsTab(p: DocsProps) {
  const T = (k: Key) => t(p.lang, k);
  const [filter, setFilter] = useState<DocKind | "all">("all");
  const [q, setQ] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const fileInput = useRef<HTMLInputElement>(null);
  const [vacBusy, setVacBusy] = useState<{ icao: string; text: string } | null>(null);
  const [vacError, setVacError] = useState<{ icao: string; text: string } | null>(null);
  const [, setVacIndexRead] = useState(false);
  // Liste des VAC publiées : dit si une carte manquante peut se télécharger. Sans réseau, seul l'import reste proposé.
  useEffect(() => {
    let alive = true;
    void loadVacIndex().then(() => { if (alive) setVacIndexRead(true); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const getVac = async (icao: string) => {
    setVacError(null);
    setVacBusy({ icao, text: "0 %" });
    try { await p.onDownloadVac(icao, (text) => setVacBusy({ icao, text })); } catch (e) { setVacError({ icao, text: e instanceof Error ? e.message : String(e) }); }
    setVacBusy(null);
  };
  const replaced = useMemo(() => replacedIds(p.docs), [p.docs]);
  // Une carte calée par l'index du SIA est forcément une VAC : répare un type resté sur « Autre ».
  useEffect(() => {
    for (const d of p.docs) if (d.georef?.auto && d.kind !== "vac") p.onPut({ ...d, kind: "vac" });
  }, [p.docs]); // eslint-disable-line react-hooks/exhaustive-deps
  const onRoute = useMemo(() => routeAirfields(p.routePoints, p.airfields), [p.routePoints, p.airfields]);
  const nameOf = (icao: string) => p.airfields.find((a) => a.icao === icao)?.name ?? "";
  const openDoc = (id: string) => { setRecent((r) => pushRecent(r, id)); p.onOpen(id); };
  const unfold = (k: string) => setUnfolded((cur) => { const n = new Set(cur); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const doc = p.openId ? p.docs.find((x) => x.id === p.openId) ?? null : null;
  const detail = doc ? <DocDetail key={doc.id} lang={p.lang} doc={doc} old={replaced.has(doc.id)} airfields={p.airfields} onPut={p.onPut} onRemove={p.onRemove} onBack={() => p.onOpen(null)} closeOnly={p.wide} /> : null;
  if (detail && !p.wide) return detail;

  const kindOk = (d: DocRecord) => filter === "all" || d.kind === filter;
  const count = (k: DocKind | "all") => (k === "all" ? p.docs.length : p.docs.filter((d) => d.kind === k).length);
  const onFiles = (files: FileList | null) => {
    setImportError(null);
    for (const f of Array.from(files ?? [])) {
      if (!isPdf({ mime: f.type, name: f.name }) && !f.type.startsWith("image/")) { setImportError(`${f.name} : ${T("dc.badType")}`); continue; }
      const nd = newDoc(f, Date.now(), crypto.randomUUID());
      p.onPut(nd);
      if (isPdf(nd)) {
        // Calage automatique si ce PDF figure dans l'index des VAC du SIA (réseau requis ; sans effet hors-ligne).
        void loadVacIndex().then((ix) => autoGeoreference(nd, ix)).then((r) => { if ("doc" in r) p.onPut(r.doc); }).catch(() => undefined);
      }
    }
  };
  const row = (d: DocRecord, withIcao = false) => <DocRow key={d.id} lang={p.lang} d={d} sel={d.id === p.openId} withIcao={withIcao} old={replaced.has(d.id)} onOpen={openDoc} />;
  const sorted = [...p.docs].sort((a, b) => a.name.localeCompare(b.name));
  const routeIcaos = new Set(onRoute.map((r) => r.icao));
  const needle = q.trim().toLowerCase();
  const found = needle ? sorted.filter((d) => kindOk(d) && `${d.icao} ${nameOf(d.icao)} ${d.name} ${d.sourceDate} ${T(KIND_KEYS[d.kind])}`.toLowerCase().includes(needle)) : [];
  const recentDocs = recent.map((id) => p.docs.find((d) => d.id === id)).filter((d): d is DocRecord => !!d && kindOk(d));
  const others = [...new Set(sorted.filter((d) => d.icao && !routeIcaos.has(d.icao)).map((d) => d.icao))].sort();
  const general = sorted.filter((d) => !d.icao && kindOk(d));

  const fold = (key: string, code: string, label: string, list: DocRecord[]) => {
    if (list.length === 0) return null;
    const open = unfolded.has(key);
    return (
      <div className={open ? "dl-fold open" : "dl-fold"} key={key}>
        <button className="dl-fhead" aria-expanded={open} onClick={() => unfold(key)}>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={20} />
          <b className="mono dl-icao">{code}</b>
          <span className="dl-nm">{label}</span>
          {list.some((d) => replaced.has(d.id)) ? <Icon name="diamond-alert" size={16} className="stat-caution" /> : <span />}
          <span className="dl-cnt mono">{list.length}</span>
        </button>
        {open && <div className="dl-list">{list.map((d) => row(d))}</div>}
      </div>
    );
  };

  const lib = (
    <div className="navscreen dlib">
      <div className="dl-top">
        <label className={p.docs.length === 0 ? "filebtn has-icon btn-primary" : "filebtn has-icon"}>
          <Icon name="upload" size={20} />{T("dc.import")}
          <input ref={fileInput} type="file" accept=".pdf,application/pdf,image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {p.docs.length > 0 && <span className="muted small">{p.docs.length} {T("dl.docs")} · {(p.docs.reduce((a, d) => a + d.size, 0) / 1048576).toFixed(0)} {T("dp.mb")}</span>}
      </div>
      {importError && <p className="error" role="alert">{importError}</p>}
      {p.docs.length === 0 && <p className="muted">{T("dc.none")}</p>}
      {p.docs.length > 0 && (
        <div className="dl-tools">
          <input className="field" type="search" value={q} placeholder={T("dl.searchPh")} aria-label={T("dc.search")} onChange={(e) => setQ(e.target.value)} />
          <div className="choices">
            {(["all", ...DOC_KINDS] as const).filter((k) => k === "all" || count(k) > 0).map((k) => (
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{k === "all" ? T("dc.all") : T(KIND_KEYS[k])} <span className="mono">{count(k)}</span></button>
            ))}
          </div>
        </div>
      )}
      {needle ? (
        <>
          <h3>{found.length} {T(found.length > 1 ? "dl.results" : "dl.result")}</h3>
          {found.length === 0 ? <p className="muted">{T("dc.noMatch")}</p> : <div className="dl-list">{found.slice(0, 100).map((d) => row(d, true))}</div>}
        </>
      ) : (
        <>
          {onRoute.length > 0 && (filter === "all" || filter === "vac" || p.docs.some((d) => routeIcaos.has(d.icao) && kindOk(d))) && (
            <>
              <h3>{T("dl.route")}</h3>
              {onRoute.map((r) => {
                const list = sorted.filter((d) => d.icao === r.icao);
                const shown = list.filter(kindOk);
                const noVac = !list.some((d) => d.kind === "vac") && (filter === "all" || filter === "vac");
                if (shown.length === 0 && !noVac) return null;
                return (
                  <div className="dl-ter" key={r.icao}>
                    <div className="dl-th"><b className="mono dl-icao">{r.icao}</b><span>{nameOf(r.icao)}</span><em>{T(ROLE_KEYS[r.role])}</em></div>
                    <div className="dl-list">
                      {shown.map((d) => row(d))}
                      {noVac && vacAvailability(r.icao) === "yes" && (
                        <button className="dl-row missing" disabled={vacBusy !== null} onClick={() => void getVac(r.icao)}>
                          <span className="dl-k">VAC</span>
                          <span className="dl-n"><span>{T("dl.vacGet")}</span><small role="status">{vacBusy?.icao === r.icao ? vacBusy.text : vacError?.icao === r.icao ? vacError.text : T("dl.vacGetHint")}</small></span>
                          <span className="dl-s"><Icon name="download" size={16} /></span>
                        </button>
                      )}
                      {noVac && vacAvailability(r.icao) !== "yes" && (
                        <button className="dl-row missing" onClick={() => fileInput.current?.click()}>
                          <span className="dl-k">VAC</span>
                          <span className="dl-n"><span>{T("dl.noVac")}</span><small>{T("dl.noVacHint")}</small></span>
                          <span className="dl-s dl-miss"><Icon name="triangle-alert" size={16} /></span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
          {replaced.size > 0 && (
            <div className="dl-tidy" role="status">
              <span><b>{replaced.size} {T(replaced.size > 1 ? "dl.oldN" : "dl.old1")}</b><span className="muted small">{T("dl.oldText")} {Math.max(0.1, p.docs.filter((d) => replaced.has(d.id)).reduce((a, d) => a + d.size, 0) / 1048576).toFixed(1)} {T("dp.mb")}.</span></span>
              <ConfirmButton label={T("dl.oldDelete")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => { for (const id of replaced) p.onRemove(id); }} />
            </div>
          )}
          {recentDocs.length > 0 && p.docs.length > 5 && (
            <>
              <h3>{T("dl.recent")}</h3>
              <div className="dl-list">{recentDocs.map((d) => row(d, true))}</div>
            </>
          )}
          {others.some((i) => sorted.some((d) => d.icao === i && kindOk(d))) && <h3>{T("dl.all")} · {others.length}</h3>}
          {others.map((i) => fold(i, i, nameOf(i) || T("dl.unknownAd"), sorted.filter((d) => d.icao === i && kindOk(d))))}
          {general.length > 0 && <h3>{T("dl.general")}</h3>}
          {fold("~general", "—", T("dl.generalText"), general)}
        </>
      )}
      <p className="muted small">{T("dc.note")}</p>
    </div>
  );
  if (!p.wide) return lib;
  return (
    <div className="dl-split">
      <div className="dl-libcol">{lib}</div>
      <div className="dl-viewcol">{detail ?? <p className="muted dl-pick">{p.docs.length ? T("dl.pick") : ""}</p>}</div>
    </div>
  );
}
