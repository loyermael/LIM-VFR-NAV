/**
 * Carte de nuit. Les couches sont toujours créées avec leurs couleurs de jour (légende OACI) ; la nuit, une seule règle les convertit :
 * clair et sombre sont inversés, la teinte est gardée (bleu = contrôlé, rouge = interdit ou réglementé). Aucune deuxième palette à tenir à jour.
 * Les images officielles (VAC, cartes importées, photos) ne sont jamais recolorées, seulement assombries.
 */
type Rgb = readonly [number, number, number];

/** Couleur du sol la nuit (remplace le blanc du jour). */
export const NIGHT_LAND = "#1b2226";
const LAND: Rgb = [0x1b, 0x22, 0x26];

/** Grands aplats et textes gris, pour lesquels la règle générale donnerait un résultat trop vif ou trop pâle. */
const FIXED: Readonly<Record<string, string>> = {
  "#cfe8f4": "#0d1821", // mer et lacs : plus sombres que le sol
  "#f8a000": "#6e4a1e", // grandes agglomérations
  "#fff200": "#5c5720", // agglomérations
  "#8c8c8c": "#a9afb3", // noms des hameaux
  "#fccc93": "#3a2d20", // relief de 8 200 à 11 500 ft : assez sombre pour les textes rouges
};

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** Inversion clair/sombre à teinte constante (inversion puis rotation de 180°), relevée pour que le blanc devienne la couleur du sol. */
export function nightRgb(r: number, g: number, b: number): [number, number, number] {
  const R = 255 - r, G = 255 - g, B = 255 - b;
  const out = [-0.574 * R + 1.43 * G + 0.144 * B, 0.426 * R + 0.43 * G + 0.144 * B, 0.426 * R + 1.43 * G - 0.856 * B];
  return out.map((v, i) => clamp(LAND[i]! + (clamp(v) * (255 - LAND[i]!)) / 255)) as [number, number, number];
}

export function nightHex(hex: string): string {
  const key = hex.toLowerCase();
  const fixed = FIXED[key];
  if (fixed) return fixed;
  const n = parseInt(key.slice(1), 16);
  return "#" + nightRgb(n >> 16, (n >> 8) & 255, n & 255).map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Convertit toutes les couleurs `#rrggbb` d'une valeur de style MapLibre (couleur simple ou expression imbriquée) ; le reste est rendu tel quel. */
export function nightValue(v: unknown): unknown {
  if (typeof v === "string") return /^#[0-9a-f]{6}$/i.test(v) ? nightHex(v) : v;
  if (Array.isArray(v)) return v.map(nightValue);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nightValue(x)]));
  return v;
}

/** Pixels d'un symbole (RGBA) convertis par la même règle ; la transparence ne change pas. */
export function nightPixels(data: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = nightRgb(data[i]!, data[i + 1]!, data[i + 2]!);
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = data[i + 3]!;
  }
  return out;
}

/** Réglages d'une image de fond la nuit. Le plan IGN (un dessin) est inversé à teinte constante ; photos, relief et documents sont seulement assombris. */
export function nightRaster(kind: "plan" | "photo" | "chart"): Readonly<Record<string, number>> {
  if (kind === "plan") return { "raster-hue-rotate": 180, "raster-brightness-min": 0.9, "raster-brightness-max": 0.1 };
  return { "raster-hue-rotate": 0, "raster-brightness-min": 0, "raster-brightness-max": kind === "photo" ? 0.45 : 0.5 };
}
export const DAY_RASTER: Readonly<Record<string, number>> = { "raster-hue-rotate": 0, "raster-brightness-min": 0, "raster-brightness-max": 1 };
