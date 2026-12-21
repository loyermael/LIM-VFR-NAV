import { useEffect, useState } from "react";
import { Icon } from "./ui/Icon";
import { t, type Key, type Lang } from "./i18n";
import { BackupError, backupStatus, exportBackup, importBackup, loadLastBackup, saveLastBackup } from "./backup";
import { requestPersistence } from "./opfs";
import { downloadFile } from "./download";
import { SyncPanel } from "./SyncPanel";
import { AccountPanel } from "./AccountPanel";
import { loadAccount } from "./account";

/** Réglages « Compte » : compte facultatif, puis copie par fichier de ses routes, avions, traces et réglages d'un appareil à l'autre, sans serveur. */
export function BackupPanel(p: { lang: Lang }) {
  const T = (k: Key) => t(p.lang, k);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [connected, setConnected] = useState(() => loadAccount() !== null);
  const [lastMs, setLastMs] = useState<number | null>(loadLastBackup);
  /** Stockage protégé : null = inconnu (navigateur sans cette fonction). */
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    void (async () => {
      try { setPersisted((await navigator.storage?.persisted?.()) ?? null); } catch { setPersisted(null); }
    })();
  }, []);
  const st = backupStatus(lastMs, Date.now());
  return (
    <div className="set-stack">
      <AccountPanel lang={p.lang} onAccount={setConnected} />
      {!connected && <SyncPanel lang={p.lang} />}
      <section className="set-panel">
      <h3>{T("bk.title")}</h3>
      <div className={`bk-state ${st.level === "ok" && persisted !== false ? "ok" : "warn"}`} role="status">
        <p><b>{T("bk.last")} :</b> {st.level === "never" ? T("bk.never") : `${new Date(lastMs as number).toLocaleDateString(p.lang === "fr" ? "fr-FR" : "en-GB")} (${st.days} ${T("bk.days")})`}</p>
        <p>
          <b>{T("bk.protected")} :</b> {persisted === null ? T("bk.unknown") : persisted ? T("bk.yes") : T("bk.no")}
          {persisted === false && <button className="linkbtn" onClick={async () => setPersisted(await requestPersistence())}>{T("bk.ask")}</button>}
        </p>
        {(st.level !== "ok" || persisted === false) && <p className="muted small">{T("bk.warnText")}</p>}
      </div>
      <p className="muted small">{T("bk.help")}</p>
      <div className="choices">
        <button
          className="has-icon"
          onClick={async () => {
            try {
              downloadFile(`lim-vfr-nav-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup(), "application/json");
              saveLastBackup(Date.now());
              setLastMs(loadLastBackup());
              setMsg({ text: T("bk.exported"), error: false });
            } catch (e) {
              setMsg({ text: e instanceof Error ? e.message : String(e), error: true });
            }
          }}
        >
          <Icon name="download" size={20} />{T("bk.export")}
        </button>
        <label className="filebtn has-icon">
          <Icon name="upload" size={20} />{T("bk.import")}
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const c = await importBackup(await f.text());
                setMsg({ text: `${T("bk.imported")} : ${c.routes} ${T("bk.routes")}, ${c.aircraft} ${T("bk.aircraft")}, ${c.tracks} ${T("bk.tracks")}.`, error: false });
                setTimeout(() => location.reload(), 2000);
              } catch (err) {
                setMsg({ text: `${T("bk.failed")} : ${err instanceof BackupError || err instanceof Error ? err.message : String(err)}`, error: true });
              }
            }}
          />
        </label>
      </div>
      {msg && <p className={msg.error ? "error" : "muted small"} role={msg.error ? "alert" : "status"}>{msg.text}</p>}
      <p className="muted small">{T("bk.note")}</p>
      </section>
    </div>
  );
}
