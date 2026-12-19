import { useEffect, useState } from "react";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { t, type Key, type Lang } from "./i18n";
import { checkRepo, clearGhConfig, DEFAULT_PATH, loadGhConfig, loadSyncStatus, normalizeRepo, saveGhConfig } from "./syncGithub";
import { runSync, SYNC_DONE_EVENT } from "./syncAuto";

/** Réglages « Sauvegarde » : mêmes routes et avions sur tous ses appareils, par un dépôt GitHub privé. Le jeton ne quitte l'appareil que vers GitHub. */
export function SyncPanel(p: { lang: Lang }) {
  const T = (k: Key) => t(p.lang, k);
  const [cfg, setCfg] = useState(loadGhConfig);
  const [status, setStatus] = useState(loadSyncStatus);
  const [repo, setRepo] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  useEffect(() => {
    const on = () => setStatus(loadSyncStatus());
    window.addEventListener(SYNC_DONE_EVENT, on);
    return () => window.removeEventListener(SYNC_DONE_EVENT, on);
  }, []);

  const guarded = async (run: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try { await run(); } catch (e) { setMsg({ text: e instanceof Error ? e.message : String(e), error: true }); }
    setBusy(false);
  };
  const sync = async () => {
    const r = await runSync(true);
    if (r) setMsg({ text: `${T("sy.done")} : ${r.merged.routes.length} ${T("bk.routes")}, ${r.merged.aircraft.length} ${T("bk.aircraft")}.`, error: false });
  };
  const connect = () => guarded(async () => {
    const name = normalizeRepo(repo);
    if (!name) throw new Error(T("sy.badRepo"));
    const next = { repo: name, token: token.trim(), path: DEFAULT_PATH };
    await checkRepo(next);
    saveGhConfig(next);
    setCfg(next);
    setToken("");
    await sync();
  });

  return (
    <section className="sy-panel">
      <h3>{T("sy.title")}</h3>
      <p className="muted small">{T("sy.help")}</p>
      {cfg ? (
        <>
          <div className={`bk-state ${status && !status.error ? "ok" : "warn"}`} role="status">
            <p><b>{T("sy.repo")} :</b> {cfg.repo}</p>
            <p><b>{T("sy.last")} :</b> {status ? new Date(status.at).toLocaleString(p.lang === "fr" ? "fr-FR" : "en-GB") : T("bk.never")}</p>
            {status?.error && !msg?.error && <p className="error">{status.error}</p>}
          </div>
          <div className="choices">
            <Button icon="refresh-cw" disabled={busy} onClick={() => void guarded(sync)}>{T(busy ? "sy.busy" : "sy.now")}</Button>
            <ConfirmButton label={T("sy.disconnect")} confirmLabel={T("sy.disconnectConfirm")} disabled={busy} onConfirm={() => { clearGhConfig(); setCfg(null); setStatus(null); setMsg(null); }} />
          </div>
        </>
      ) : (
        <form className="sy-form" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <ol className="small">
            <li>{T("sy.step1")} <a href="https://github.com/new" target="_blank" rel="noreferrer">github.com/new</a></li>
            <li>{T("sy.step2")} <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{T("sy.tokenLink")}</a></li>
            <li>{T("sy.step3")}</li>
          </ol>
          <label><span>{T("sy.repo")}</span><input className="field" value={repo} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="compte/depot" onChange={(e) => setRepo(e.target.value)} /></label>
          <label><span>{T("sy.token")}</span><input className="field" type="password" autoComplete="off" value={token} placeholder="github_pat_…" onChange={(e) => setToken(e.target.value)} /></label>
          <Button type="submit" role="primary" disabled={busy || !repo.trim() || !token.trim()}>{T(busy ? "sy.busy" : "sy.connect")}</Button>
        </form>
      )}
      {msg && <p className={msg.error ? "error" : "muted small"} role={msg.error ? "alert" : "status"}>{msg.text}</p>}
      <p className="muted small">{T(cfg ? "sy.note" : "sy.tokenNote")}</p>
    </section>
  );
}
