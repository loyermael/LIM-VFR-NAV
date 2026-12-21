import { useEffect, useState } from "react";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { t, type Key, type Lang } from "./i18n";
import { clearGhConfig, loadGhConfig } from "./syncGithub";
import { loadSyncStatus } from "./syncEngine";
import { runSync, SYNC_DONE_EVENT } from "./syncAuto";

/** Ancienne synchronisation par dépôt GitHub : affichée seulement sur un appareil déjà relié, le temps de passer au compte. */
export function SyncPanel(p: { lang: Lang }) {
  const T = (k: Key) => t(p.lang, k);
  const [cfg, setCfg] = useState(loadGhConfig);
  const [status, setStatus] = useState(loadSyncStatus);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => setStatus(loadSyncStatus());
    window.addEventListener(SYNC_DONE_EVENT, on);
    return () => window.removeEventListener(SYNC_DONE_EVENT, on);
  }, []);
  if (!cfg) return null;
  return (
    <section className="sy-panel">
      <h3>{T("sy.title")}</h3>
      <p className="muted small">{T("sy.help")}</p>
      <div className={`bk-state ${status && !status.error ? "ok" : "warn"}`} role="status">
        <p><b>{T("sy.repo")} :</b> {cfg.repo}</p>
        <p><b>{T("sy.last")} :</b> {status ? new Date(status.at).toLocaleString(p.lang === "fr" ? "fr-FR" : "en-GB") : T("bk.never")}</p>
        {status?.error && <p className="error">{status.error}</p>}
      </div>
      <div className="choices">
        <Button icon="refresh-cw" disabled={busy} onClick={() => { setBusy(true); void runSync(true).catch(() => undefined).finally(() => setBusy(false)); }}>{T(busy ? "sy.busy" : "sy.now")}</Button>
        <ConfirmButton label={T("sy.disconnect")} confirmLabel={T("sy.disconnectConfirm")} disabled={busy} onConfirm={() => { clearGhConfig(); setCfg(null); }} />
      </div>
    </section>
  );
}
