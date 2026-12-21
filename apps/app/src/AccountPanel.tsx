import { useEffect, useState } from "react";
import { Button } from "./ui/Button";
import { ConfirmButton } from "./ui/ConfirmButton";
import { t, type Key, type Lang } from "./i18n";
import { ACCOUNT_CONTACT, deleteAccount, lastAccountId, loadAccount, loadPending, requestCode, saveAccount, savePending, signOut, submitCode, type Account } from "./account";
import { loadSyncStatus } from "./syncEngine";
import { runSync, SYNC_DONE_EVENT } from "./syncAuto";
import { hasLocalData, prepareForOtherAccount } from "./syncStore";

/** Réglages « Compte » : facultatif, e-mail puis code à 6 chiffres ; routes, avions et réglages suivent alors sur tous ses appareils. */
export function AccountPanel(p: { lang: Lang; onAccount: (connected: boolean) => void }) {
  const T = (k: Key) => t(p.lang, k);
  /** Les erreurs du compte sont des clés de traduction. */
  const say = (m: string) => (m.startsWith("acct.err.") ? T(m as Key) : m);
  const [account, setAccount] = useState(loadAccount);
  const [pending, setPending] = useState(() => loadPending());
  /** Connexion à un autre compte que le précédent, avec des données déjà ici : à trancher avant de mélanger. */
  const [choice, setChoice] = useState<Account | null>(null);
  const [status, setStatus] = useState(loadSyncStatus);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const { onAccount } = p;
  useEffect(() => {
    const on = () => { setStatus(loadSyncStatus()); const a = loadAccount(); setAccount(a); onAccount(a !== null); };
    window.addEventListener(SYNC_DONE_EVENT, on);
    return () => window.removeEventListener(SYNC_DONE_EVENT, on);
  }, [onAccount]);

  const guarded = async (run: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try { await run(); } catch (e) { setMsg({ text: say(e instanceof Error ? e.message : String(e)), error: true }); }
    setBusy(false);
  };
  const forget = (text: Key) => { setAccount(null); setStatus(null); onAccount(false); setMsg({ text: T(text), error: false }); };
  const sync = async () => {
    const r = await runSync(true);
    if (r) setMsg({ text: `${T("sy.done")} : ${r.merged.routes.length} ${T("bk.routes")}, ${r.merged.aircraft.length} ${T("bk.aircraft")}.`, error: false });
  };
  const enter = async (a: Account) => {
    saveAccount(a);
    setChoice(null);
    setAccount(a);
    onAccount(true);
    await sync();
  };
  const askCode = (to: string) => guarded(async () => {
    const next = await requestCode(to, p.lang);
    savePending(next);
    setPending(next);
    setCode("");
  });
  const send = () => guarded(async () => {
    if (!pending) return;
    const a = await submitCode(pending, code);
    savePending(null);
    setPending(null);
    setCode("");
    const last = lastAccountId();
    if (last !== null && last !== a.id) {
      if (await hasLocalData()) { setChoice(a); return; }
      await prepareForOtherAccount(false);
    }
    await enter(a);
  });
  const settle = (erase: boolean) => guarded(async () => { if (choice) { await prepareForOtherAccount(erase); await enter(choice); } });

  return (
    <section className="sy-panel">
      <h3>{T("acct.title")}</h3>
      {account ? (
        <>
          <div className={`bk-state ${status && !status.error ? "ok" : "warn"}`} role="status">
            <p><b>{T("acct.email")} :</b> {account.email}</p>
            <p><b>{T("sy.last")} :</b> {status ? new Date(status.at).toLocaleString(p.lang === "fr" ? "fr-FR" : "en-GB") : T("bk.never")}</p>
            {status?.error && !msg?.error && <p className="error">{say(status.error)}</p>}
          </div>
          <div className="choices">
            <Button icon="refresh-cw" disabled={busy} onClick={() => void guarded(sync)}>{T(busy ? "sy.busy" : "sy.now")}</Button>
            <ConfirmButton label={T("sy.disconnect")} confirmLabel={T("sy.disconnectConfirm")} disabled={busy} onConfirm={() => void guarded(async () => { await signOut(account, false); forget("acct.out"); })} />
          </div>
          <p className="muted small">{T("sy.note")}</p>
        </>
      ) : choice ? (
        <>
          <p>{T("acct.other")} <b>{choice.email}</b></p>
          <p className="muted small">{T("acct.otherHelp")}</p>
          <div className="choices">
            <Button disabled={busy} onClick={() => void settle(false)}>{T("acct.keep")}</Button>
            <ConfirmButton label={T("acct.erase")} confirmLabel={T("acct.eraseConfirm")} disabled={busy} onConfirm={() => void settle(true)} />
            <Button role="tertiary" disabled={busy} onClick={() => { void signOut(choice, false); setChoice(null); }}>{T("acct.cancel")}</Button>
          </div>
        </>
      ) : pending ? (
        <form className="sy-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p>{T("acct.sent")} <b>{pending.email}</b>. {T("acct.sentHelp")}</p>
          <label><span>{T("acct.code")}</span><input className="field" value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
          <div className="choices">
            <Button type="submit" role="primary" disabled={busy || code.length !== 6}>{T(busy ? "sy.busy" : "acct.enter")}</Button>
            <Button type="button" disabled={busy} onClick={() => void askCode(pending.email)}>{T("acct.again")}</Button>
            <Button type="button" role="tertiary" disabled={busy} onClick={() => { savePending(null); setPending(null); setMsg(null); setEmail(pending.email); }}>{T("acct.change")}</Button>
          </div>
        </form>
      ) : (
        <form className="sy-form" onSubmit={(e) => { e.preventDefault(); void askCode(email); }}>
          <p className="muted small">{T("acct.help")}</p>
          <label><span>{T("acct.email")}</span><input className="field" type="email" value={email} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setEmail(e.target.value)} /></label>
          <div className="choices"><Button type="submit" role="primary" disabled={busy || !email.trim()}>{T(busy ? "acct.sending" : "acct.send")}</Button></div>
        </form>
      )}
      {msg && <p className={msg.error ? "error" : "muted small"} role={msg.error ? "alert" : "status"}>{msg.text}</p>}
      <details className="foldsec rawbox">
        <summary>{T("acct.privacy")}</summary>
        {(["acct.p1", "acct.p2", "acct.p3", "acct.p4"] as const).map((k) => <p key={k} className="muted small">{T(k)}</p>)}
        {ACCOUNT_CONTACT && <p className="muted small">{T("acct.contact")} : {ACCOUNT_CONTACT}</p>}
        {account && (
          <div className="choices">
            <ConfirmButton label={T("acct.everywhere")} confirmLabel={T("sy.disconnectConfirm")} disabled={busy} onConfirm={() => void guarded(async () => { await signOut(account, true); forget("acct.out"); })} />
            <ConfirmButton label={T("acct.delete")} confirmLabel={T("acct.deleteConfirm")} disabled={busy} onConfirm={() => void guarded(async () => { await deleteAccount(account); forget("acct.deleted"); })} />
          </div>
        )}
      </details>
    </section>
  );
}
