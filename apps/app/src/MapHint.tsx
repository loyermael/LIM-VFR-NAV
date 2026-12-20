import { Button } from "./ui/Button";
import { t, type Key, type Lang } from "./i18n";

/** Mode d'emploi des gestes de la carte : montré une fois, puis à la demande depuis Calques. */
export function MapHint(p: { lang: Lang; touch: boolean; onClose: () => void }) {
  const T = (k: Key) => t(p.lang, k);
  const rows: readonly (readonly [Key, Key])[] = p.touch
    ? [["hint.v", "hint.v.do"], ["hint.h", "hint.h.do"], ["hint.two", "hint.two.do"], ["hint.tap", "hint.tap.do"]]
    : [["hint.wheel", "hint.v.do"], ["hint.drag", "hint.drag.do"], ["hint.bar", "hint.h.do"], ["hint.click", "hint.tap.do"]];
  return (
    <aside className="maphint" role="dialog" aria-label={T("hint.title")}>
      <h2>{T("hint.title")}</h2>
      <dl>
        {rows.map(([k, v]) => <div key={k}><dt>{T(k)}</dt><dd>{T(v)}</dd></div>)}
      </dl>
      <p>{T(p.touch ? "hint.follow" : "hint.followMouse")}</p>
      <Button role="primary" onClick={p.onClose}>{T("warning.accept")}</Button>
    </aside>
  );
}
