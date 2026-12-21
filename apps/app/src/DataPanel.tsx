import { Icon } from "./ui/Icon";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { useState } from "react";
import { t, type Key, type Lang } from "./i18n";
import { airacCycleAt } from "@lim/core";
import { slotId } from "./countrySlots";
import { applyBaseUrl, type PackCountry, type PackDataset, type PackHook } from "./dataPack";

const mo = (n: number) => (n / 1048576).toFixed(1);
const sizeOf = (d: PackDataset) => d.files.reduce((a, f) => a + f.bytes, 0);
const ageText = (iso: string, nowMs: number, lang: Lang): string => {
  const min = Math.max(0, (nowMs - Date.parse(iso)) / 60000);
  if (min < 2) return lang === "fr" ? "à l'instant" : "just now";
  if (min < 60) return lang === "fr" ? `il y a ${Math.round(min)} min` : `${Math.round(min)} min ago`;
  const h = min / 60;
  if (h < 48) return lang === "fr" ? `il y a ${Math.round(h)} h` : `${Math.round(h)} h ago`;
  return lang === "fr" ? `il y a ${Math.round(h / 24)} jours` : `${Math.round(h / 24)} days ago`;
};

/** Nom du pays dans la langue de l'app ; celui du manifeste (en français) à défaut. */
export function countryName(c: { readonly code: string; readonly name: string }, lang: Lang): string {
  try { return new Intl.DisplayNames([lang], { type: "region" }).of(c.code.toUpperCase()) ?? c.name; } catch { return c.name; }
}
/** Ce qui existe pour la France mais pas pour ce pays : dit clairement, jamais comblé. */
const GAPS: Readonly<Record<string, Key>> = { es: "dd.gapsEs" };

/** Une ligne de données : titre, taille, et soit la progression, soit l'état. */
function Row(p: { lang: Lang; pack: PackHook; country: string; ds: PackDataset; label?: string; nowMs: number; atMs?: number | null }) {
  const T = (k: Key) => t(p.lang, k);
  const slot = slotId(p.ds.id, p.country);
  const title = p.label ?? p.ds.title;
  const installed = p.pack.installed.datasets[slot];
  // Le relais peut avoir apporté une météo plus récente que le paquet.
  const have = p.atMs && p.atMs > (installed ? Date.parse(installed.updatedAt) : 0) ? { updatedAt: new Date(p.atMs).toISOString() } : installed;
  const st = p.pack.status[slot];
  const pct = st?.state === "downloading" ? Math.min(100, Math.floor((st.loaded / Math.max(1, st.total)) * 100)) : null;
  return (
    <div className="datarow">
      <div className="datahead">
        <b>{title}</b>
        <span className="mono small nowrap">{mo(sizeOf(p.ds))} {T("dp.mb")}</span>
      </div>
      {st?.state === "downloading" && (
        <>
          <progress max={100} value={pct ?? 0} aria-label={`${title} ${pct} %`} />
          <div className="mono small">{pct} % · {mo(st.loaded)} / {mo(st.total)} {T("dp.mb")}</div>
        </>
      )}
      {st?.state === "installing" && (<><progress aria-label={T("dp.installing")} /><div className="mono small">{T("dp.installing")}</div></>)}
      {st?.state === "error" && <div className="error" role="alert">{T("dp.error")} : {st.message}</div>}
      {st?.state !== "downloading" && st?.state !== "installing" && st?.state !== "error" && (
        <div className={`small stat ${have ? ((p.nowMs - Date.parse(have.updatedAt)) / 86_400_000 > 28 ? "stat-caution" : "stat-good") : p.pack.checking ? "muted" : "stat-caution"}`}>
          {have ? (
            <><Icon name={(p.nowMs - Date.parse(have.updatedAt)) / 86_400_000 > 28 ? "diamond-alert" : "circle-check"} size={16} />{ageText(have.updatedAt, p.nowMs, p.lang)}</>
          ) : p.pack.checking ? T("dp.waiting") : (
            <><Icon name="diamond-alert" size={16} />{T("dp.missing")}</>
          )}
        </div>
      )}
    </div>
  );
}

const STALE_DAYS = 28;

/** État d'ensemble des données d'un pays installé : à jour, à rafraîchir (titres), en cours, en erreur, ou rien d'installé. */
export function packSummary(
  country: PackCountry | null,
  installed: PackHook["installed"],
  status: PackHook["status"],
  nowMs: number,
): { state: "none" | "ok" | "warn" | "busy" | "error"; stale: string[] } {
  if (!country || !installed.countries.includes(country.code)) return { state: "none", stale: [] };
  const items = country.datasets.filter((d) => !d.live);
  const slot = (d: PackDataset) => slotId(d.id, country.code);
  if (items.some((d) => status[slot(d)]?.state === "downloading" || status[slot(d)]?.state === "installing")) return { state: "busy", stale: [] };
  if (items.some((d) => status[slot(d)]?.state === "error")) return { state: "error", stale: items.filter((d) => status[slot(d)]?.state === "error").map((d) => d.title) };
  const stale = items.filter((d) => {
    const have = installed.datasets[slot(d)];
    return !have || (nowMs - Date.parse(have.updatedAt)) / 86_400_000 > STALE_DAYS;
  }).map((d) => d.title);
  return { state: stale.length ? "warn" : "ok", stale };
}

/** Hors ligne depuis l'ouverture, la liste publiée manque : l'état vient de ce qui est installé (la plus ancienne donnée de pays, hors météo). */
export function offlineSummary(installed: PackHook["installed"], nowMs: number): { countries: readonly string[]; oldest: string; stale: boolean } | null {
  const dates = Object.entries(installed.datasets).filter(([slot]) => !slot.startsWith("weather")).map(([, d]) => d.updatedAt).sort((a, b) => Date.parse(a) - Date.parse(b));
  const oldest = dates[0];
  return installed.countries.length === 0 || oldest === undefined ? null : { countries: installed.countries, oldest, stale: (nowMs - Date.parse(oldest)) / 86_400_000 > STALE_DAYS };
}

type Summary = ReturnType<typeof packSummary>;
/** État de tous les pays installés : le plus préoccupant l'emporte ; les titres portent le nom du pays dès qu'il y en a plusieurs. */
export function allSummary(each: readonly { readonly name: string; readonly sum: Summary }[]): Summary {
  const order = ["busy", "error", "warn", "ok"] as const;
  const state = order.find((s) => each.some((e) => e.sum.state === s)) ?? "none";
  return { state, stale: each.filter((e) => e.sum.state === state).flatMap((e) => e.sum.stale.map((x) => (each.length > 1 ? `${x} (${e.name})` : x))) };
}

/**
 * Données : une bande d'état en tête (avec « Tout mettre à jour »), puis chaque pays replié sur une ligne (état, taille, Télécharger ou
 * Mettre à jour) qui se déplie sur le détail de ses données, puis la météo qui se met à jour seule.
 */
export function DataPanel(p: { lang: Lang; pack: PackHook; weatherAtMs: (country: string) => number | null; nowMs: number; onRemovePackage: (country: string) => void }) {
  const T = (k: Key) => t(p.lang, k);
  const k = p.pack;
  const countries: readonly PackCountry[] = k.manifest?.countries ?? [];
  const busy = Object.values(k.status).some((s) => s.state === "downloading" || s.state === "installing");
  const mine = countries.filter((c) => k.installed.countries.includes(c.code));
  const sum = allSummary(mine.map((c) => ({ name: countryName(c, p.lang), sum: packSummary(c, k.installed, k.status, p.nowMs) })));
  /** Météo : une ligne par pays installé, sinon celle du premier pays, qui se télécharge même sans pays. */
  const live = (mine.length > 0 ? mine : countries.slice(0, 1)).flatMap((c) => c.datasets.filter((d) => d.live).map((ds) => ({ c, ds })));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (code: string) => setOpen((cur) => { const n = new Set(cur); if (n.has(code)) n.delete(code); else n.add(code); return n; });
  const off = k.manifest ? null : offlineSummary(k.installed, p.nowMs);
  const bandTitle = off ? `${T("dd.installed")} : ${off.countries.map((code) => countryName({ code, name: code.toUpperCase() }, p.lang)).join(", ")}` : sum.state === "none" ? T("dd.none") : sum.state === "busy" ? T("dd.busy") : sum.state === "error" ? `${T("dd.error")} : ${sum.stale.join(", ")}`
    : sum.state === "warn" ? `${sum.stale.length > 1 ? T("dd.staleN") : T("dd.stale1")} : ${sum.stale.join(", ")}` : T("dd.ok");
  return (
    <div className="ddata">
      {!k.baseUrl && <p className="error" role="alert">{T("dp.noServer")}</p>}

      <div className={`dd-band ${sum.state === "ok" || (off && !off.stale) ? "good" : sum.state === "busy" ? "busy" : "warn"}`} role="status">
        <div>
          <b>{bandTitle}</b>
          <span className="muted small">
            {off ? `${T("dd.oldest")} : ${ageText(off.oldest, p.nowMs, p.lang)}` : sum.state === "none" ? T("dd.noneText") : `${T("dd.airac")} ${airacCycleAt(new Date(p.nowMs)).id}`}
            {k.lastError ? ` · ${T("dp.offline")}` : k.checking ? ` · ${T("dp.checking")}` : ""}
          </span>
        </div>
        {mine.length > 0 && (k.checking
          ? <button onClick={k.cancel}>{T("dp.cancel")}</button>
          : <Button role="primary" icon="refresh-cw" onClick={k.refresh}>{sum.state === "error" ? T("dp.retry") : T("dd.updateAll")}</Button>)}
      </div>

      <h3>{T("dd.countries")}</h3>
      {k.baseUrl && countries.length === 0 && <p className="muted">{k.checking ? T("dp.checking") : `${T("dp.noList")}${k.lastError ? ` (${k.lastError})` : ""}`}</p>}
      {countries.map((c) => {
        const installed = k.installed.countries.includes(c.code);
        const items = c.datasets.filter((d) => !d.live);
        const total = items.reduce((a, d) => a + sizeOf(d), 0);
        const cs = packSummary(c, k.installed, k.status, p.nowMs);
        const gaps = GAPS[c.code];
        const isOpen = open.has(c.code) || cs.state === "busy";
        return (
          <section className={isOpen ? "dd-cty open" : "dd-cty"} key={c.code}>
            <div className="dd-chead">
              <button className="dd-ctog" aria-expanded={isOpen} onClick={() => toggle(c.code)}>
                <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={20} />
                <b className="dd-cn">{countryName(c, p.lang)}</b>
                <span className={`dd-cst small ${cs.state === "ok" ? "stat-good" : cs.state === "none" ? "muted" : "stat-caution"}`}>
                  {cs.state === "ok" ? <><Icon name="circle-check" size={16} />{T("dd.cOk")}</>
                    : cs.state === "none" ? T("dp.missing")
                    : cs.state === "busy" ? T("dp.downloading")
                    : <><Icon name="diamond-alert" size={16} />{cs.state === "error" ? T("dp.error") : T("dd.cStale")}</>}
                </span>
              </button>
              <span className="mono small nowrap dd-cmo">{mo(total)} {T("dp.mb")}</span>
              {!installed
                ? <Button icon="download" disabled={busy} onClick={() => { k.chooseCountry(c.code); setOpen((cur) => new Set(cur).add(c.code)); }}>{T("dd.download")}</Button>
                : !k.checking && <Button icon="refresh-cw" onClick={k.refresh}>{T("dd.update")}</Button>}
            </div>
            {isOpen && (
              <div className="dd-cbody">
                {!installed && <p className="muted small">{items.map((d) => d.title).join(" · ")}</p>}
                {installed && <div className="datalist">{items.map((d) => <Row key={d.id} lang={p.lang} pack={k} country={c.code} ds={d} nowMs={p.nowMs} />)}</div>}
                {gaps && <p className="muted small dd-gaps">{T(gaps)}</p>}
                {installed && !busy && <div className="choices"><ConfirmButton className="end" label={T("dp.remove")} confirmLabel={T("dp.removeConfirm")} onConfirm={() => p.onRemovePackage(c.code)} /></div>}
              </div>
            )}
          </section>
        );
      })}

      <h3>{T("dp.auto")}</h3>
      {live.map(({ c, ds }) => <Row key={`${c.code}/${ds.id}`} lang={p.lang} pack={k} country={c.code} ds={ds} label={live.length > 1 ? `${ds.title} : ${countryName(c, p.lang)}` : ds.title} nowMs={p.nowMs} atMs={ds.id === "weather" ? p.weatherAtMs(c.code) : null} />)}
      {live.length > 0 && !k.checking && mine.length === 0 && <div className="choices"><button onClick={k.refresh}>{T("wxd.refresh")}</button></div>}
    </div>
  );
}

/** Bas de page Données : sources et licences, réglage avancé de l'adresse du serveur. */
export function DataFoot(p: { lang: Lang; pack: PackHook }) {
  const T = (k: Key) => t(p.lang, k);
  const k = p.pack;
  return (
    <div className="dd-foot">
      <details className="rawbox">
        <summary>{T("dp.about")}</summary>
        {(k.manifest?.countries ?? []).map((c) => (
          <div key={c.code}>
            <b>{countryName(c, p.lang)}</b>
            {c.datasets.map((d) => <p className="muted small" key={d.id}>{d.title} : {d.source} — {d.licence}</p>)}
          </div>
        ))}
        <p className="muted small">{T("dp.note")}</p>
      </details>
      <details className="rawbox">
        <summary>{T("dp.advanced")}</summary>
        <label className="numfield">
          <span>{T("dp.url")}</span>
          <input className="field" defaultValue={k.baseUrl} spellCheck={false} placeholder="https://…" onBlur={(e) => { const v = e.target.value.trim(); if (v !== k.baseUrl && (v === "" || /^https?:\/\//i.test(v))) applyBaseUrl(v); }} />
        </label>
      </details>
    </div>
  );
}
