import { useEffect, useRef, useState } from "react";
import { fromSI, meters, toSI, unitLabel, type UnitPrefs } from "@lim/core";
import { Button } from "./ui/Button";
import { MiniNum } from "./NavScreen";
import { t, type Key, type Lang } from "./i18n";
import { removePoint, renamePoint, reorderPoint, setPointAltitude, type RouteRecord } from "./routeEdit";

const GRIP_DOTS = [5, 12, 19].flatMap((y) => [[9, y], [15, y]] as const);

/** Points d'une route : poignée à glisser, nom en pleine largeur (toucher = renommer), altitude, et le reste dans « … ». */
export function PointList(p: {
  lang: Lang;
  prefs: UnitPrefs;
  route: RouteRecord;
  targetIndex: number | null;
  onRoute: (next: RouteRecord) => void;
  onDirect: (i: number) => void;
  onUndoable: (text: string, restore: () => void) => void;
}) {
  const T = (k: Key) => t(p.lang, k);
  const { route, prefs } = p;
  const pts = route.points;
  const [menu, setMenu] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  /** Glissement en cours : point pris et place visée. */
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { setMenu(null); setNaming(null); setDrag(null); }, [route.id]);
  const altUnit = unitLabel("altitude", prefs);
  const now = () => Date.now();
  const move = (from: number, to: number) => { if (to >= 0 && to < pts.length) p.onRoute(reorderPoint(route, from, to, now())); };
  const placeAt = (y: number) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(".pt2") ?? [])];
    const i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y < b.bottom; });
    return i < 0 ? rows.length - 1 : i;
  };
  const onMove = (y: number) => {
    if (!drag) return;
    const box = list.current?.closest<HTMLElement>(".screen");
    if (box) { const b = box.getBoundingClientRect(); if (y < b.top + 60) box.scrollBy(0, -12); else if (y > b.bottom - 130) box.scrollBy(0, 12); }
    const to = placeAt(y);
    if (to !== drag.to) setDrag({ ...drag, to });
  };
  return (
    <div className={drag ? "pt-list2 dragging" : "pt-list2"} ref={list}>
      <div className="pt2-head" aria-hidden="true"><span /><span /><span>{T("nav.point.name")}</span><span>Alt. ({altUnit})</span><span /></div>
      {pts.map((pt, i) => {
        const cls = ["pt2", drag?.from === i ? "held" : "", drag && drag.to === i && drag.from !== i ? (drag.to < drag.from ? "drop-before" : "drop-after") : ""].filter(Boolean).join(" ");
        return (
          <div key={pt.id} className="pt2-wrap">
            <div className={cls}>
              <button
                type="button"
                className="grip"
                aria-label={`${T("nav.point.grip")} : ${pt.name}`}
                title={T("nav.point.grip")}
                onPointerDown={(e) => { if (e.button !== 0) return; setMenu(null); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, to: i }); }}
                onPointerMove={(e) => onMove(e.clientY)}
                onPointerUp={() => { if (drag && drag.to !== drag.from) move(drag.from, drag.to); setDrag(null); }}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); move(i, i - 1); } else if (e.key === "ArrowDown") { e.preventDefault(); move(i, i + 1); } }}
              >
                <svg className="icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">{GRIP_DOTS.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" fill="currentColor" />)}</svg>
              </button>
              <b className={p.targetIndex === i ? "pt-num mono target" : "pt-num mono"} aria-label={`${T("nav.point.name")} ${i + 1}`}>{i + 1}</b>
              {naming === pt.id ? (
                <input
                  className="field pt2-name"
                  autoFocus
                  defaultValue={pt.name}
                  aria-label={T("nav.name")}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = pt.name; e.currentTarget.blur(); } }}
                  onBlur={(e) => { if (e.target.value.trim() !== pt.name) p.onRoute(renamePoint(route, i, e.target.value, now())); setNaming(null); }}
                />
              ) : (
                <button type="button" className="pt2-name" aria-label={`${T("route.rename")} ${pt.name}`} onClick={() => setNaming(pt.id)}>{pt.name}</button>
              )}
              <div className="pt2-alt">
                <MiniNum
                  label={`${T("nav.point.alt")} ${pt.name} (${altUnit})`}
                  placeholder="—"
                  value={pt.altitude === null ? null : fromSI("altitude", prefs, pt.altitude)}
                  onCommit={(v) => p.onRoute(setPointAltitude(route, i, v === null ? null : meters(toSI("altitude", prefs, v)), now()))}
                />
              </div>
              <Button icon="ellipsis" className="more" aria-label={`${T("nav.point.more")} : ${pt.name}`} aria-expanded={menu === pt.id} onClick={() => setMenu(menu === pt.id ? null : pt.id)} />
            </div>
            {menu === pt.id && (
              <div className="pt2-menu">
                <Button size="touch" icon="navigation" onClick={() => { setMenu(null); p.onDirect(i); }}>{T("nav.point.direct")}</Button>
                <Button size="touch" icon="text-cursor-input" onClick={() => { setMenu(null); setNaming(pt.id); }}>{T("route.rename")}</Button>
                <Button size="touch" icon="chevron-up" disabled={i === 0} onClick={() => move(i, i - 1)}>{T("nav.point.up")}</Button>
                <Button size="touch" icon="chevron-down" disabled={i === pts.length - 1} onClick={() => move(i, i + 1)}>{T("nav.point.down")}</Button>
                <Button size="touch" role="danger" icon="trash-2" className="end" onClick={() => { const before = route; setMenu(null); p.onRoute(removePoint(route, i, now())); p.onUndoable(T("nav.point.deleted"), () => p.onRoute(before)); }}>{T("nav.delete")}</Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
