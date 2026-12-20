import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { Answer } from "./ui/Answer";
import { useEffect, useState, type ReactNode } from "react";
import { t, type Key, type Lang } from "./i18n";
import { checkZmin, decodeZmin, encodeZmin, hrDeviation, missingZmin, loadLogForm, saveLogForm, type ArrivalSheet, type LogModel } from "./logModel";
import type { FuelSheet, FuelView } from "./fuel";
import { UnitField } from "./ui/UnitField";

/**
 * Page « log de navigation » : titre et export PDF, paramètres, vent, résumé, log (cartes sur téléphone, tableau dès 700 px),
 * carburant, espaces traversés (fournis par la page), performances du jour et fiche du terrain d'arrivée.
 * Les valeurs viennent toutes du modèle de log (même source que le PDF) ; seuls les champs libres sont saisis ici.
 */

/** Champs libres communs à l'écran et au PDF (gardés par route). */
export function useLogForm(routeId: string) {
  const [form, setForm] = useState<Record<string, string>>(() => loadLogForm(routeId));
  useEffect(() => setForm(loadLogForm(routeId)), [routeId]);
  const set = (k: string, v: string) => setForm((prev) => {
    const n = { ...prev, [k]: v };
    saveLogForm(routeId, n);
    return n;
  });
  return { form, set };
}

/** Écart d'une heure réelle saisie avec l'heure estimée : « +2′ », en orange à partir de 5 min. */
function Deviation({ he, hr }: { he: string; hr: string }) {
  const d = hrDeviation(he, hr);
  if (d === null) return null;
  return <span className={Math.abs(d) >= 5 ? "ls-dev big" : "ls-dev"}>{d > 0 ? "+" : d < 0 ? "−" : "±"}{Math.abs(d)}′</span>;
}

export function LogSheet(p: {
  lang: Lang;
  routeId: string;
  model: LogModel;
  form: Record<string, string>;
  /** Valeurs préremplies (carburant, arrivée, perfo) : affichées tant que l'utilisateur n'a rien saisi. */
  defaults: Record<string, string>;
  setField: (k: string, v: string) => void;
  /** Vp saisi (unité d'affichage) ; null = valeur de l'avion. */
  vpEdited: boolean;
  onVp: (v: number | null) => void;
  activeLeg: number | null;
  onLoadWinds: () => void;
  windsBusy: boolean;
  /** Heure de la dernière mise à jour des vents (ms), ou null. */
  windsUpdatedMs: number | null;
  onPdf: () => void;
  altUnit: string;
  /** Fiche carburant unique et ses textes (mêmes chiffres que la page Carburant et le Centrage). */
  fuel: FuelSheet | null;
  fv: FuelView | null;
  /** Champ « Embarqué » partagé avec les autres écrans (unité d'affichage) ; null si l'avion n'a pas de réservoir. */
  onboardField: { value: number | null; decimals: number; onCommit: (v: number | null) => void } | null;
  arrival: ArrivalSheet | null;
  /** Bloc « Espaces traversés » (calculé par la page), placé entre le carburant et la perfo. */
  spaces: ReactNode;
}) {
  const T = (k: Key) => t(p.lang, k);
  const { model: m, form, setField } = p;
  const [vpText, setVpText] = useState(m.vp);
  useEffect(() => setVpText(m.vp), [m.vp]);
  const commitVp = () => {
    const v = Number(vpText.replace(",", "."));
    if (Number.isFinite(v) && v > 0) p.onVp(v); else setVpText(m.vp);
  };
  const val = (k: string, def?: string) => form[k] ?? p.defaults[k] ?? def ?? "";
  const In = (props: { k: string; label?: string; className?: string; placeholder?: string; ariaLabel?: string }) => (
    <label className={`ls-in ${props.className ?? ""}`}>
      {props.label && <span>{props.label}</span>}
      <input value={val(props.k)} placeholder={props.placeholder ?? "—"} aria-label={props.ariaLabel ?? props.label} onChange={(e) => setField(props.k, e.target.value)} />
    </label>
  );
  const lastHe = m.legs[m.legs.length - 1]?.he ?? "";
  const noWindOnly = !/\d/.test(m.totals.tav) || (p.fuel?.tripBasis != null && p.fuel.tripBasis !== "wind");
  const windMissing = m.winds.fl20 === "---" && m.winds.fl50 === "---" && m.winds.fl100 === "---";
  const windCell = (v: string) => (v === "---" ? <span className="ls-na">—</span> : v);
  // Même verdict que la page Carburant : l'excédent est l'embarqué moins TOUT le nécessaire (roulage, trajet, aléas, déroutement, réserve).
  const surplusL = p.fuel?.surplus ?? null;
  const fuelLevel: "ok" | "caution" | "bad" | null = p.fuel?.arrival == null ? null : p.fuel.level;
  const [showAlt, setShowAlt] = useState(false);
  const altShown = showAlt || ["deg", "toda3", "lda3"].some((k) => val(k) !== "");
  const pt = (j: number) => m.points[j];
  const zChecks = m.legs.map((l, i) => checkZmin(l, decodeZmin(form[l.zKey], p.altUnit), i === m.legs.length - 1, p.altUnit));
  const zMissing = missingZmin(m.legs, form);
  const Z_ORDER = { bad: 0, near: 1, unreadable: 2 } as const;
  const zAlerts = zChecks.flatMap((c, i) => (c ? [{ ...c, i }] : [])).sort((a, b) => Z_ORDER[a.level] - Z_ORDER[b.level]);
  const noteDefault = (j: number) => [pt(j)?.freq, pt(j)?.alt].filter(Boolean).join(" · ");
  const surfaceText = (s: "paved" | "unpaved" | "unknown") => (s === "paved" ? T("log.rwy.paved") : s === "unpaved" ? T("log.rwy.unpaved") : "—");

  return (
    <div className="lgsheet">
      <div className="ls-top">
        <div>
          <h2 className="ls-title">{m.route}</h2>
          <div className="ls-sub">{[m.aircraft, `${m.totals.d} ${m.totals.dUnit}`].filter(Boolean).join(" · ")}</div>
        </div>
        <Button icon="file-down" onClick={p.onPdf}>{T("log.pdfShort")}</Button>
      </div>

      <Answer level="info" title={<>{noWindOnly ? m.totals.tsv : m.totals.tav} {T("log.ans.duration")}{lastHe ? ` · ${T("log.ans.arrival")} ${lastHe}` : ""}</>}>
        {[noWindOnly ? T("log.ans.noWind") : "", lastHe ? "" : T("log.ans.noDep")].filter(Boolean).join(". ") || undefined}
      </Answer>

      <h3>{T("log.params")}</h3>
      <div className="ls-params">
        <div className="ls-p">
          <span className="ls-lbl">Vp</span>
          <div className="ls-fld ls-vpf"><input className="mono" inputMode="decimal" aria-label="Vp" value={vpText} onChange={(e) => setVpText(e.target.value)} onBlur={commitVp} onKeyDown={(e) => e.key === "Enter" && commitVp()} /><u>{m.vpUnit}</u></div>
          {p.vpEdited && <Button size="compact" icon="rotate-ccw" onClick={() => p.onVp(null)}>{T("log.vpReset")}</Button>}
        </div>
        <div className="ls-p"><span className="ls-lbl">Fb <em>{T("log.calc")}</em></span><div className="ls-ro"><b>{m.fb}</b><u>{m.fbUnit}</u></div></div>
        <div className="ls-p"><span className="ls-lbl">{T("log.fuelflow")} <em>{T("log.calc")}</em></span><div className="ls-ro"><b>{m.conso}</b><u>{m.consoUnit}</u></div></div>
        <div className="ls-p"><span className="ls-lbl">{T("log.dep")}</span><div className="ls-ro"><b>{m.departure || "—"}</b></div></div>
      </div>

      <div className="ls-wind">
        <table>
          <thead><tr><th>{T("log.windLevels")}</th><th>FL20</th><th>FL50</th><th>FL100</th></tr></thead>
          <tbody><tr><td className="ls-lbl">{T("log.windDirSpeed")}</td><td>{windCell(m.winds.fl20)}</td><td>{windCell(m.winds.fl50)}</td><td>{windCell(m.winds.fl100)}</td></tr></tbody>
        </table>
        <div className="ls-wind-foot">
          <span>{windMissing ? T("log.windNone") : p.windsUpdatedMs !== null ? `${T("log.windUpdated")} ${new Date(p.windsUpdatedMs).toLocaleTimeString(p.lang === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}</span>
          <Button size="touch" icon="refresh-cw" aria-label={T("log.winds.reload")} aria-busy={p.windsBusy} disabled={p.windsBusy} onClick={p.onLoadWinds} />
        </div>
      </div>

      <h3>{T("log.summary")}</h3>
      <div className="ls-sum">
        <div><span className="ls-lbl">{T("log.sum.dist")}</span><b>{m.totals.d} <small>{m.totals.dUnit}</small></b></div>
        <div><span className="ls-lbl">{T("log.sum.noWind")}</span><b>{m.totals.tsv}</b></div>
        <div><span className="ls-lbl">{T("log.sum.wind")}</span><b>{m.totals.tav}</b></div>
        <div><span className="ls-lbl">{T("log.sum.fuel")}</span><b>{p.fv && p.fuel?.trip != null ? p.fv.trip : "—"}</b></div>
        <div className={fuelLevel === "ok" || fuelLevel === null ? "" : `lvl-${fuelLevel}`}>
          <span className="ls-lbl">{T("log.sum.arrival")}</span>
          <b>{p.fv?.arrival ?? "—"}</b>
          {fuelLevel && surplusL !== null && (
            <span className={fuelLevel === "ok" ? "ls-chip ok" : "ls-chip"}>
              <Icon name={fuelLevel === "ok" ? "circle-check" : fuelLevel === "caution" ? "diamond-alert" : "triangle-alert"} size={16} />
              {p.fv?.fmt(Math.abs(surplusL))} {surplusL < 0 ? T("log.fuel.belowReserve") : T("log.fuel.aboveReserve")}
            </span>
          )}
        </div>
        <div><span className="ls-lbl">{T("log.sum.endurance")}</span><b>{p.fv?.enduranceTotal ?? "—"}</b></div>
      </div>

      <h3>{T("log.logTitle")}</h3>
      <div className="zsum" role="status">
        {zAlerts.map((a) => (
          <div key={a.i} className={a.level}>
            <Icon name={a.level === "bad" ? "triangle-alert" : a.level === "near" ? "diamond-alert" : "info"} size={20} />
            <span>{pt(a.i)?.name} → {pt(a.i + 1)?.name} : {a.level === "unreadable" ? T("log.z.unreadable") : T(a.level === "bad" ? "log.z.bad" : "log.z.near").replace("{d}", `${Math.abs(a.diff)} ${p.altUnit}`)}</span>
          </div>
        ))}
        {zMissing.length > 0 && (
          <div className="missing">
            <Icon name="info" size={20} />
            <span>{T("log.z.missing")} : {zMissing.map((i) => `${pt(i)?.name} → ${pt(i + 1)?.name}`).join(", ")}</span>
          </div>
        )}
      </div>
      {/* Tableau en quinconce, comme le log papier : chaque report est à cheval sur la jonction de deux branches. */}
      <div className="ls-table">
        <div className="lt-head lt-z" title={T("log.leg.zmin")}><span>Z vol</span><span>Z min</span></div>
        <div className="lt-head lt-c" title={T("log.leg.cm")}><span>Cm</span><span>Rm</span></div>
        <div className="lt-head lt-d" title={T("log.leg.dsd")}><span>DSD</span><span>DIST</span><span>DTA</span></div>
        <div className="lt-head lt-t" title={T("log.leg.tav")}><span>TAV</span><span>TSV</span><span>He / Hr</span></div>
        <div className="lt-head lt-r"><span>{T("log.col.report")}</span><span className="sub">{T("log.col.reportSub")}</span></div>
        <div className="lt-fill" style={{ gridColumn: "1 / span 4", gridRow: "2" }}><b>{T("log.start")}</b><span className="mono">{m.departure}</span></div>
        <div className="lt-fill" style={{ gridColumn: "1 / span 4", gridRow: `${2 * m.legs.length + 3}` }}><b>{T("log.endShort")}</b><span className="mono">{lastHe}</span></div>
        {m.legs.map((l, i) => {
          const row = 2 * i + 3;
          const cls = `${i % 2 ? " alt" : ""}${p.activeLeg === i ? " active" : ""}`;
          const zl = zChecks[i]?.level;
          const zWarn = zl === "bad" || zl === "near";
          return [
            <div key={`z${i}`} className={`lt-cell lt-z${cls}${zWarn ? ` z-${zl}` : ""}`} style={{ gridRow: `${row} / span 2` }}>
              <span className="arrow">{zWarn && <Icon name={zl === "bad" ? "triangle-alert" : "diamond-alert"} size={16} />}{l.trend === "climb" ? "↗" : l.trend === "descent" ? "↘" : "→"}</span>
              {l.z ? <b>{l.z}</b> : <i className="ls-na">—</i>}
              <input className="zmin" aria-label="Z min" placeholder="Z min" inputMode="decimal" value={decodeZmin(form[l.zKey], p.altUnit)} onChange={(e) => setField(l.zKey, encodeZmin(e.target.value, p.altUnit))} />
            </div>,
            <div key={`c${i}`} className={`lt-cell lt-c${cls}`} style={{ gridRow: `${row} / span 2` }}><i>{l.cm}°</i><b>{l.rm}<small>°</small></b><span /></div>,
            <div key={`d${i}`} className={`lt-cell lt-d${cls}`} style={{ gridRow: `${row} / span 2` }}><i>{l.dsd}</i><b>{l.d}</b><i>{l.dta}</i></div>,
            <div key={`t${i}`} className={`lt-cell lt-t${cls}`} style={{ gridRow: `${row} / span 2` }}>
              <i>{l.tav}</i>
              <div className="t-mid"><b>{l.tsv}</b><em>{l.he || "—"}<Deviation he={l.he} hr={form[`hr${i}`] ?? ""} /></em></div>
              <input aria-label="Hr" placeholder="hh:mm" value={form[`hr${i}`] ?? ""} onChange={(e) => setField(`hr${i}`, e.target.value)} />
            </div>,
          ];
        })}
        {m.points.map((point, j) => {
          const cls = `${(j + 1) % 2 ? " alt" : ""}${p.activeLeg !== null && p.activeLeg + 1 === j ? " active" : ""}`;
          return (
            <div key={`r${j}`} className={`lt-cell lt-r${cls}`} style={{ gridRow: `${2 * j + 2} / span 2` }}>
              <b>{point.name}</b>
              <input aria-label="RNav / Info NAV / Com / Z" title={form[`note${j}`] ?? noteDefault(j)} value={form[`note${j}`] ?? noteDefault(j)} placeholder="—" onChange={(e) => setField(`note${j}`, e.target.value)} />
            </div>
          );
        })}
      </div>

      <details className="ls-legend">
        <summary><Icon name="info" size={20} />{T("log.legendTitle")}</summary>
        <dl>
          <div><dt>Rm</dt><dd>{T("log.leg.rm")}</dd></div>
          <div><dt>Cm</dt><dd>{T("log.leg.cm")}</dd></div>
          <div><dt>DSD</dt><dd>{T("log.leg.dsd")}</dd></div>
          <div><dt>DTA</dt><dd>{T("log.leg.dta")}</dd></div>
          <div><dt>TSV</dt><dd>{T("log.leg.tsv")}</dd></div>
          <div><dt>TAV</dt><dd>{T("log.leg.tav")}</dd></div>
          <div><dt>He</dt><dd>{T("log.leg.he")}</dd></div>
          <div><dt>Hr</dt><dd>{T("log.leg.hr")}</dd></div>
          <div><dt>Z min</dt><dd>{T("log.leg.zmin")}</dd></div>
        </dl>
      </details>

      <div className="ls-lower">
        <section className="ls-blk">
          <h3>{T("log.fuel")}</h3>
          <div className="ls-box ls-fuel">
            {p.onboardField && p.fv ? (
              <UnitField layout="stack" label={T("log.f.start")} unit={p.fv.unit} decimals={p.onboardField.decimals} value={p.onboardField.value} onCommit={p.onboardField.onCommit} />
            ) : (
              <div className="ls-ro-row"><span className="ls-lbl">{T("log.f.start")}</span><b>{p.fv?.onboard ?? "—"}</b></div>
            )}
            <div className="ls-ro-row"><span className="ls-lbl">{T("log.f.auto")}</span><b>{p.fv?.enduranceTotal ?? "—"}</b></div>
            <div className={`ls-ro-row ${fuelLevel && fuelLevel !== "ok" ? `lvl-${fuelLevel}` : ""}`}><span className="ls-lbl">{T("log.f.stop")}</span><b>{p.fv?.arrival ?? "—"}</b></div>
          </div>
        </section>

        {p.spaces}

        <section className="ls-blk">
          <h3>{T("log.perf")}</h3>
          <div className="ls-box">
            <div className="ls-perf-row"><In k="deco" label="DECO" /><In k="att" label="ATT" /></div>
            <table className="ls-perf">
              <thead>
                <tr><th /><th>{T("log.perf.dep")}</th><th>{T("log.perf.arr")}</th>{altShown && <th>{T("log.perf.alt")}</th>}</tr>
              </thead>
              <tbody>
                <tr><th scope="row">{T("log.perf.ad")}</th><td><In k="dep" ariaLabel={`${T("log.perf.ad")} ${T("log.perf.dep")}`} /></td><td><In k="arr" ariaLabel={`${T("log.perf.ad")} ${T("log.perf.arr")}`} /></td>{altShown && <td><In k="deg" ariaLabel={`${T("log.perf.ad")} ${T("log.perf.alt")}`} /></td>}</tr>
                <tr><th scope="row">TODA</th><td><In k="toda1" ariaLabel={`TODA ${T("log.perf.dep")}`} /></td><td><In k="toda2" ariaLabel={`TODA ${T("log.perf.arr")}`} /></td>{altShown && <td><In k="toda3" ariaLabel={`TODA ${T("log.perf.alt")}`} /></td>}</tr>
                <tr><th scope="row">LDA</th><td><In k="lda1" ariaLabel={`LDA ${T("log.perf.dep")}`} /></td><td><In k="lda2" ariaLabel={`LDA ${T("log.perf.arr")}`} /></td>{altShown && <td><In k="lda3" ariaLabel={`LDA ${T("log.perf.alt")}`} /></td>}</tr>
              </tbody>
            </table>
            {!altShown && <button type="button" className="ls-link" onClick={() => setShowAlt(true)}>{T("log.perf.add")}</button>}
          </div>
        </section>

        <section className="ls-blk">
          <h3>{T("log.arrival")}</h3>
          <div className="ls-box">
            {p.arrival ? (
              <>
                <div className="ls-arr-head">
                  <b>{p.arrival.icao}</b>
                  {p.arrival.elevation && <span className="ls-lbl">{T("log.arr.alt")} {p.arrival.elevation}</span>}
                  {p.arrival.frequencies[0] && <span className="ls-arr-f">{p.arrival.frequencies[0].mhz}</span>}
                </div>
                {p.arrival.frequencies.length > 1 && (
                  <div className="ls-arr-more">{p.arrival.frequencies.map((f) => `${f.mhz}${f.name ? ` (${f.name})` : ""}`).join(" · ")}</div>
                )}
                {p.arrival.runways.length > 0 && (
                  <table className="ls-rwy">
                    <thead><tr><th>{T("log.rwy.qfu")}</th><th>{T("log.rwy.len")}</th><th>{T("log.rwy.surf")}</th></tr></thead>
                    <tbody>{p.arrival.runways.map((r) => <tr key={r.designator}><td>{r.designator}</td><td>{r.length || "—"}</td><td>{surfaceText(r.surface)}</td></tr>)}</tbody>
                  </table>
                )}
              </>
            ) : (
              <p className="muted small">{T("log.arr.none")}</p>
            )}
            <label className="ls-in">
              <span>{T("log.arr.notes")}</span>
              <textarea rows={2} value={form["arrivalNotes"] ?? ""} placeholder="—" onChange={(e) => setField("arrivalNotes", e.target.value)} />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
