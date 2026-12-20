import { useState } from "react";
import { Button } from "./ui/Button";
import { InfoTip } from "./ui/InfoTip";
import { UnitField } from "./ui/UnitField";
import { t, type Key, type Lang } from "./i18n";
import { cdCancel, cdRemaining, cdStart, hms, swElapsed, swStart, swStop, STOPWATCH_ZERO, type Countdown, type Stopwatch } from "./timers";

/** Panneau « Chronos » de la carte : compte à rebours avec alarme, et chronomètre. Fermer le panneau n'arrête rien. */
export function ChronoSheet(p: {
  lang: Lang;
  nowMs: number;
  sw: Stopwatch;
  onSw: (s: Stopwatch) => void;
  cd: Countdown;
  onCd: (c: Countdown) => void;
  onClose: () => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const minutes = p.cd.durationMs > 0 ? p.cd.durationMs / 60000 : null;
  const [other, setOther] = useState(minutes !== null && ![5, 10, 15, 30].includes(minutes));
  const running = p.cd.endsAt !== null;
  const setMinutes = (v: number | null) => p.onCd({ ...p.cd, durationMs: v !== null && v > 0 ? Math.round(v * 60000) : 0 });
  return (
    <aside className="sheet chrono" aria-label={T("fb.timers")}>
      <header>
        <h2>{T("fb.timers")}</h2>
        <Button size="prep" icon="x" aria-label={T("close")} onClick={p.onClose} />
      </header>
      <div className="chrono-two">
        <section>
          <h3>{T("tm.countdown")}</h3>
          <div className="chrono-line">
            <div className="bigtime" role="timer">{hms(cdRemaining(p.cd, p.nowMs))}</div>
            {running
              ? <Button icon="square" onClick={() => p.onCd(cdCancel(p.cd))}>{T("tm.cancel")}</Button>
              : <Button role="primary" icon="play" disabled={p.cd.durationMs <= 0} onClick={() => p.onCd(cdStart(p.cd, Date.now()))}>{T("tm.start")}</Button>}
          </div>
          {!running && (
            <div className="choices chrono-min" role="group" aria-label={T("tm.minutes")}>
              {[5, 10, 15, 30].map((n) => (
                <button key={n} aria-pressed={!other && minutes === n} onClick={() => { setOther(false); setMinutes(n); }}>{n} min</button>
              ))}
              <button aria-pressed={other} onClick={() => setOther(true)}>{T("tm.other")}</button>
            </div>
          )}
          {!running && other && <UnitField label={T("tm.minutes")} unit="min" decimals={0} value={minutes} onCommit={setMinutes} />}
        </section>
        <section>
          <h3>{T("tm.stopwatch")}</h3>
          <div className="chrono-line">
            <div className="bigtime">{hms(swElapsed(p.sw, p.nowMs))}</div>
            {p.sw.startedAt === null
              ? <Button icon="play" onClick={() => p.onSw(swStart(p.sw, Date.now()))}>{T("tm.start")}</Button>
              : <Button icon="square" onClick={() => p.onSw(swStop(p.sw, Date.now()))}>{T("tm.stop")}</Button>}
            {p.sw.startedAt === null && p.sw.accMs > 0 && <Button icon="rotate-ccw" onClick={() => p.onSw(STOPWATCH_ZERO)}>{T("tm.reset")}</Button>}
          </div>
        </section>
      </div>
      <InfoTip label={T("tm.alarmShort")} more={T("ui.more")}>{T("tm.alarmNote")}</InfoTip>
    </aside>
  );
}
