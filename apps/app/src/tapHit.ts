/** Terrain touché sur la carte : calculé sur les positions, sans dépendre du dessin des symboles. Fonctions pures (testées). */
export interface TapPoint { readonly x: number; readonly y: number }
interface AirfieldFeature { readonly properties: unknown; readonly geometry: unknown }

/** Mêmes seuils que les couches « apt-circle » (code OACI) et « apt-minor » de MapView : on ne touche que ce qui est affiché. */
export const APT_MIN_ZOOM = 4.5;
export const APT_MINOR_MIN_ZOOM = 8.5;
/** Rayon du doigt ou de la souris autour du symbole (px). */
export const TAP_RADIUS = 20;

export function airfieldAt(tap: TapPoint, features: readonly AirfieldFeature[], project: (lonLat: [number, number]) => TapPoint, zoom: number, radius = TAP_RADIUS): { id: string; x: number; y: number; lonLat: [number, number] } | null {
  if (zoom < APT_MIN_ZOOM) return null;
  let best: { id: string; x: number; y: number; lonLat: [number, number] } | null = null;
  let bestD = radius;
  for (const f of features) {
    const p = f.properties as { id?: unknown; icao?: unknown } | null;
    const g = f.geometry as { type?: string; coordinates?: [number, number] } | null;
    if (!p?.id || g?.type !== "Point" || !g.coordinates) continue;
    if (!p.icao && zoom < APT_MINOR_MIN_ZOOM) continue;
    const s = project(g.coordinates);
    const d = Math.hypot(s.x - tap.x, s.y - tap.y);
    if (d <= bestD) { bestD = d; best = { id: String(p.id), x: s.x, y: s.y, lonLat: g.coordinates }; }
  }
  return best;
}

/** Le menu d'un terrain se ferme quand la carte a vraiment bougé ; un frémissement de molette ou de pavé tactile ne compte pas. */
export const MENU_DRIFT_PX = 40;
export const menuDrifted = (openedAt: TapPoint, now: TapPoint): boolean => Math.hypot(now.x - openedAt.x, now.y - openedAt.y) > MENU_DRIFT_PX;
