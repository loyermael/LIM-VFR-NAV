import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Icon } from "./ui/Icon";
import { isPdf, type DocRecord } from "./docStore";
import { MAX_HIRES_SIDE, imageSize } from "./pdfRender";
import { t, type Key, type Lang } from "./i18n";

export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 8;
export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));

/** Défilement qui garde immobile le point (a.x, a.y) de la fenêtre quand tout le contenu est agrandi d'un facteur k. */
export function anchorScroll(scroll: { left: number; top: number }, a: { x: number; y: number }, k: number): { left: number; top: number } {
  return { left: Math.max(0, (scroll.left + a.x) * k - a.x), top: Math.max(0, (scroll.top + a.y) * k - a.y) };
}

/** Largeur d'affichage de la première page pour qu'elle tienne entière dans la fenêtre. */
export function fitWidth(box: { w: number; h: number }, page: { w: number; h: number }, pad = 16): number {
  if (box.w <= 0 || box.h <= 0 || page.w <= 0 || page.h <= 0) return 0;
  return Math.max(50, Math.min(box.w - pad, ((box.h - pad) * page.w) / page.h));
}

const GAP = 8;

interface Size { readonly w: number; readonly h: number }
interface Img { readonly url: string; readonly scale: number }

/**
 * Lecteur de document : toutes les pages à la suite (on descend pour changer de page), ouverture en page entière,
 * zoom à deux doigts, Ctrl + molette (ou pincement du pavé tactile), double appui et boutons − / +.
 * Les pages d'un PDF sont dessinées à la demande, à la netteté du zoom, seulement près de la zone visible.
 */
export function DocReader(p: { lang: Lang; doc: DocRecord; onPage?: (n: number) => void; children?: ReactNode }) {
  const T = (k: Key) => t(p.lang, k);
  const box = useRef<HTMLDivElement>(null);
  const pdf = useRef<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<Size[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgs, setImgs] = useState<Record<number, Img>>({});
  const imgsRef = useRef(imgs);
  imgsRef.current = imgs;
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [view, setView] = useState({ w: 0, h: 0 });
  const [cur, setCur] = useState(1);
  const [tick, setTick] = useState(0);
  const pending = useRef<{ left: number; top: number } | null>(null);

  // Ouverture du document : tailles de toutes les pages (points PDF ou pixels d'image).
  useEffect(() => {
    let alive = true;
    let destroy: (() => void) | null = null;
    const urls: string[] = [];
    setSizes(null); setError(null); setImgs({}); setZoom(1); setCur(1);
    (async () => {
      try {
        if (isPdf(p.doc)) {
          const pdfjs = await import("pdfjs-dist");
          const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
          pdfjs.GlobalWorkerOptions.workerSrc = worker;
          const task = pdfjs.getDocument({ data: new Uint8Array(await p.doc.data.arrayBuffer()) });
          destroy = () => void task.destroy();
          const d = await task.promise;
          if (!alive) return;
          const s: Size[] = [];
          for (let i = 1; i <= d.numPages; i++) {
            const v = (await d.getPage(i)).getViewport({ scale: 1 });
            s.push({ w: v.width, h: v.height });
          }
          if (!alive) return;
          pdf.current = d;
          setSizes(s);
        } else {
          const s = await imageSize(p.doc.data);
          const url = URL.createObjectURL(p.doc.data);
          urls.push(url);
          if (!alive) return;
          setImgs({ 1: { url, scale: Infinity } });
          setSizes([{ w: s.width, h: s.height }]);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
      pdf.current = null;
      destroy?.();
      for (const u of urls) URL.revokeObjectURL(u);
      for (const im of Object.values(imgsRef.current)) if (im.scale !== Infinity) URL.revokeObjectURL(im.url);
    };
  }, [p.doc.id, p.doc.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Taille de la fenêtre de lecture.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const first = sizes?.[0] ?? null;
  // Zoom 1 = pleine largeur (on lit en grand et on descend) ; « Page entière » = toute la première page visible.
  const unit = first && view.w > 16 ? (view.w - 16) / first.w : 0; // pixels d'écran par point, à zoom 1
  const pageZoom = first && unit > 0 ? Math.min(1, fitWidth(view, first) / (first.w * unit)) : 1;
  const shown = (s: Size) => ({ w: s.w * unit * zoom, h: s.h * unit * zoom });
  const tops: number[] = [];
  { let y = GAP; for (const s of sizes ?? []) { tops.push(y); y += shown(s).h + GAP; } }

  // Après un changement de zoom, garder le point visé sous le doigt ou la souris.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pending.current) { el.scrollLeft = pending.current.left; el.scrollTop = pending.current.top; pending.current = null; }
  }, [zoom]);

  const zoomAt = (k: number, ax?: number, ay?: number) => {
    const el = box.current;
    const z0 = zoomRef.current;
    const z1 = clampZoom(z0 * k);
    if (!el || z1 === z0) return;
    pending.current = anchorScroll({ left: el.scrollLeft, top: el.scrollTop }, { x: ax ?? el.clientWidth / 2, y: ay ?? el.clientHeight / 2 }, z1 / z0);
    zoomRef.current = z1;
    setZoom(z1);
  };
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;

  // Gestes : Ctrl + molette, deux doigts, double appui.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const rel = (x: number, y: number) => { const r = el.getBoundingClientRect(); return [x - r.left, y - r.top] as const; };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const [x, y] = rel(e.clientX, e.clientY);
      zoomAtRef.current(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), x, y);
    };
    let pinch: { d: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: dist(e.touches[0]!, e.touches[1]!) };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const a = e.touches[0]!, b = e.touches[1]!;
      const d = dist(a, b);
      const [x, y] = rel((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      if (pinch.d > 0) zoomAtRef.current(d / pinch.d, x, y);
      pinch.d = d;
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && pinch) { pinch = null; lastTap = { t: 0, x: 0, y: 0 }; return; }
      if (e.touches.length > 0 || e.changedTouches.length !== 1) return;
      const c = e.changedTouches[0]!;
      const now = Date.now();
      if (now - lastTap.t < 320 && Math.hypot(c.clientX - lastTap.x, c.clientY - lastTap.y) < 30) {
        e.preventDefault();
        const [x, y] = rel(c.clientX, c.clientY);
        zoomAtRef.current(zoomRef.current > 1.3 ? 1 / zoomRef.current : 2.5, x, y);
        lastTap = { t: 0, x: 0, y: 0 };
      } else lastTap = { t: now, x: c.clientX, y: c.clientY };
    };
    const onDbl = (e: MouseEvent) => {
      const [x, y] = rel(e.clientX, e.clientY);
      zoomAtRef.current(zoomRef.current > 1.3 ? 1 / zoomRef.current : 2.5, x, y);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: false });
    el.addEventListener("dblclick", onDbl);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("dblclick", onDbl);
    };
  }, []);

  // Page en cours d'après le défilement.
  const onScroll = () => {
    const el = box.current;
    if (!el || !sizes) return;
    const mid = el.scrollTop + el.clientHeight / 3;
    let n = 1;
    tops.forEach((y, i) => { if (y <= mid) n = i + 1; });
    if (n !== cur) { setCur(n); p.onPage?.(n); }
    setTick((x) => x + 1);
  };

  // Dessin à la demande des pages proches de la zone visible, à la netteté du zoom (un peu après le dernier geste).
  useEffect(() => {
    const d = pdf.current;
    const el = box.current;
    if (!d || !sizes || !el || unit <= 0) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const lo = el.scrollTop - el.clientHeight, hi = el.scrollTop + 2 * el.clientHeight;
      const want: number[] = [];
      sizes.forEach((s, i) => { const y = tops[i]!; if (y + shown(s).h >= lo && y <= hi) want.push(i + 1); });
      for (const n of want) {
        if (!alive) return;
        const s = sizes[n - 1]!;
        const scale = Math.min(unit * zoomRef.current * dpr, MAX_HIRES_SIDE / Math.max(s.w, s.h));
        const have = imgsRef.current[n];
        if (have && have.scale >= scale * 0.8) continue;
        try {
          const page = await d.getPage(n);
          const v = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(v.width);
          canvas.height = Math.ceil(v.height);
          await page.render({ canvas, viewport: v }).promise;
          const blob = await new Promise<Blob | null>((k) => canvas.toBlob(k, "image/png"));
          if (!alive || !blob) return;
          const url = URL.createObjectURL(blob);
          setImgs((cur) => { const old = cur[n]; if (old && old.scale !== Infinity) URL.revokeObjectURL(old.url); return { ...cur, [n]: { url, scale } }; });
        } catch { /* page illisible : reste en blanc */ }
      }
      // Libère les pages loin de la zone visible (mémoire du téléphone).
      setImgs((cur) => {
        const keep = { ...cur };
        for (const k of Object.keys(keep).map(Number)) if (Math.abs(k - (want[0] ?? 1)) > 6 && keep[k]!.scale !== Infinity) { URL.revokeObjectURL(keep[k]!.url); delete keep[k]; }
        return keep;
      });
    }, 180);
    return () => { alive = false; clearTimeout(timer); };
  }, [sizes, unit, zoom, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = Math.round(zoom * 100);
  return (
    <div className="reader">
      <div className="rbox" ref={box} onScroll={onScroll}>
        {error && <p className="error" role="alert">{T("dc.renderError")} : {error}</p>}
        {!sizes && !error && <p className="muted rwait">{T("dc.rendering")}</p>}
        {sizes && unit > 0 && (
          <div className="rpages" style={{ padding: GAP, gap: GAP }}>
            {sizes.map((s, i) => {
              const z = shown(s);
              const im = imgs[i + 1];
              return (
                <div className="rpage" key={i} style={{ width: z.w, height: z.h }}>
                  {im ? <img src={im.url} alt={`${p.doc.name} ${i + 1}`} draggable={false} /> : <span className="rnum mono">{i + 1}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="rbar">
        <button aria-label={T("rd.zoomOut")} title={T("rd.zoomOut")} onClick={() => zoomAt(1 / 1.4)}><Icon name="minus" size={20} /></button>
        {pageZoom < 0.97 && Math.abs(zoom - pageZoom) < 0.01
          ? <button className="rfit" onClick={() => zoomAt(1 / zoomRef.current, 0, 0)}>{T("rd.width")}</button>
          : <button className="rfit" onClick={() => zoomAt(pageZoom / zoomRef.current, 0, 0)}>{T("rd.fit")}</button>}
        <span className="mono small rpct">{pct} %</span>
        <button aria-label={T("rd.zoomIn")} title={T("rd.zoomIn")} onClick={() => zoomAt(1.4)}><Icon name="plus" size={20} /></button>
        {sizes && sizes.length > 1 && <span className="mono small rpg">{T("rd.page")} {cur} / {sizes.length}</span>}
        <span className="rspace" />
        {p.children}
      </div>
    </div>
  );
}
