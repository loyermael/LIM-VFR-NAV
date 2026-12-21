import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "./ui/Button";
import { t, type Key, type Lang } from "./i18n";
import { canPromptInstall, installAsked, installableDevice, onInstallChange, promptInstall, snoozeInstall, type InstallDevice } from "./install";

/** Bouton du navigateur s'il est disponible, sinon la marche à suivre. */
export function InstallSteps(p: { lang: Lang; device: InstallDevice; onDone?: () => void }) {
  const T = (k: Key) => t(p.lang, k);
  const ready = useSyncExternalStore(onInstallChange, canPromptInstall);
  if (ready) return <Button role="primary" size="flight" icon="download" onClick={() => void promptInstall().then((ok) => { if (ok) p.onDone?.(); })}>{T("inst.go")}</Button>;
  const steps: readonly Key[] = p.device === "ios" ? ["inst.ios1", "inst.ios2", "inst.ios3"] : ["inst.and1", "inst.and2", "inst.and3"];
  return (
    <>
      <ol className="inst-steps">{steps.map((k) => <li key={k}>{T(k)}</li>)}</ol>
      {p.device === "ios" && <p className="muted small">{T("inst.iosData")}</p>}
    </>
  );
}

/** Avant l'app, sur téléphone et tablette : proposer l'installation. L'app (et sa demande de GPS) ne démarre qu'après la réponse. */
export function InstallGate(p: { lang: Lang; children: ReactNode }) {
  const T = (k: Key) => t(p.lang, k);
  const [device, setDevice] = useState(() => (installAsked() ? null : installableDevice()));
  if (!device) return <>{p.children}</>;
  return (
    <main className="warning install">
      <div className="kicker">{T("inst.kicker")}</div>
      <h1>{T("inst.title")}</h1>
      <p>{T("inst.why")}</p>
      <InstallSteps lang={p.lang} device={device} onDone={() => setDevice(null)} />
      <Button size="flight" onClick={() => { snoozeInstall(); setDevice(null); }}>{T("inst.later")}</Button>
      <p className="muted small">{T("inst.again")}</p>
    </main>
  );
}
