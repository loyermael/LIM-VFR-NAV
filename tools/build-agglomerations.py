#!/usr/bin/env python3
"""
Agglomérations de la carte OACI, calculées comme la légende : on réunit les zones bâties d'OpenStreetMap (tuiles OpenFreeMap, couche landuse),
on les soude (fermeture morphologique), puis on classe chaque agglomération par sa largeur moyenne (4 x surface / périmètre) :
  moyenne : 1200 à 3600 m (jaune)    grande : plus de 3600 m (orange)    (en dessous : simple point, géré par l'application)

  python tools/build-agglomerations.py sortie.json [ouest sud est nord] [zoom] [dossier de contours officiels]

En Espagne, OpenStreetMap ne dessine pas le centre de plusieurs villes (Séville, Palma, Oviedo…) comme zone habitée : on ajoute alors les
contours officiels de l'IGN espagnol, préparés par fetch-ign-es-towns.py.

Sortie : {"format": "lim-nav-agglo", "items": [[classe(1 moyenne, 2 grande), [[lon, lat, ...] anneau extérieur]], ...]}  (coordonnées en 1/10000 de degré)
Données OpenStreetMap (ODbL), via OpenFreeMap.
"""
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import mapbox_vector_tile
from shapely.geometry import Polygon
from shapely.ops import unary_union

UA = {"User-Agent": "agglomerations-build/1.0"}
CLASSES = {"residential", "commercial", "industrial", "retail"}
# Latitude moyenne de la zone demandée (46,5° pour la France) : les largeurs restent justes plus au sud.
LAT0 = (float(sys.argv[3]) + float(sys.argv[5])) / 2 if len(sys.argv) >= 6 else 46.5
KX = 111320 * math.cos(math.radians(LAT0))
KY = 111320
CLOSE = float(__import__("os").environ.get("AGG_CLOSE", 130))  # on gonfle de CLOSE m (soude les zones à moins de 2 x CLOSE)
OPEN = float(__import__("os").environ.get("AGG_OPEN", 250))  # ramifications plus fines que 2 x OPEN supprimées
MARGIN = float(__import__("os").environ.get("AGG_MARGIN", 40))  # marge conservée autour des zones bâties


def http(url):
    for n in range(5):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code in (204, 404):
                return None  # pas de tuile ici (pleine mer)
            time.sleep(1 + n)
        except Exception:
            time.sleep(1 + n)
    raise RuntimeError("tuile non reçue : " + url)  # jamais un trou en silence


def tile_xy(lon, lat, z):
    n = 2 ** z
    return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def to_lonlat(px, py, tx, ty, z, ext):
    n = 2 ** z
    lon = (tx + px / ext) / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + py / ext) / n))))
    return lon, lat


def fetch(args):
    tpl, z, tx, ty = args
    data = http(tpl.format(z=z, x=tx, y=ty))
    polys = []
    if not data:
        return (tx, ty, polys)
    try:
        layers = mapbox_vector_tile.decode(data)
    except Exception as e:
        raise RuntimeError(f"tuile illisible {z}/{tx}/{ty}") from e
    lay = layers.get("landuse")
    if not lay:
        return (tx, ty, polys)
    ext = lay.get("extent", 4096)
    for f in lay["features"]:
        if f["properties"].get("class") not in CLASSES:
            continue
        g = f["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]] if g["type"] == "Polygon" else []
        for part in parts:
            rings = []
            for ring in part:
                # le décodeur donne y vers le haut depuis le bas de la tuile : on repasse en coordonnées de tuile
                pts = [to_lonlat(x, ext - y, tx, ty, z, ext) for x, y in ring]
                rings.append([((lon) * KX, lat * KY) for lon, lat in pts])
            try:
                p = Polygon(rings[0], rings[1:])
                if not p.is_valid:
                    p = p.buffer(0)
                if not p.is_empty and p.area > 1500:
                    polys.append(p.simplify(15))
            except Exception:
                pass
    return (tx, ty, polys)


def main():
    out = sys.argv[1]
    bbox = [float(v) for v in sys.argv[2:6]] if len(sys.argv) >= 6 else [-5.3, 41.3, 9.7, 51.2]
    z = int(sys.argv[6]) if len(sys.argv) >= 7 else 11
    tj = json.loads(http("https://tiles.openfreemap.org/planet"))
    tpl = tj["tiles"][0].replace("{z}", "{z}").replace("{x}", "{x}").replace("{y}", "{y}")
    x0, y1 = tile_xy(bbox[0], bbox[1], z)
    x1, y0 = tile_xy(bbox[2], bbox[3], z)
    jobs = [(tpl, z, x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    print(len(jobs), "tuiles", file=sys.stderr)
    blocks = {}
    with ThreadPoolExecutor(16) as ex:
        for tx, ty, r in ex.map(fetch, jobs):
            blocks.setdefault((tx // 6, ty // 6), []).extend(r)
    print(sum(len(v) for v in blocks.values()), "polygones en", len(blocks), "blocs", file=sys.stderr)
    # fermeture : on gonfle de CLOSE m (soude les zones proches), on fusionne bloc par bloc puis l'ensemble, puis on dégonfle en gardant MARGIN de marge
    towns = sys.argv[7] if len(sys.argv) >= 8 else None
    if towns:
        n = 0
        for name in os.listdir(towns):
            if name == "liste.json" or not name.endswith(".json"):
                continue
            for ring in json.load(open(os.path.join(towns, name))):
                if len(ring) < 4 or not (bbox[0] <= ring[0][0] <= bbox[2] and bbox[1] <= ring[0][1] <= bbox[3]):
                    continue
                p = Polygon([(lon * KX, lat * KY) for lon, lat in ring]).buffer(0).simplify(15)
                if not p.is_empty:
                    blocks.setdefault(tuple(v // 6 for v in tile_xy(ring[0][0], ring[0][1], z)), []).append(p)
                    n += 1
        print(n, "contours officiels ajoutés", file=sys.stderr)
    parts = []
    for k, v in blocks.items():
        if v:
            parts.append(unary_union([p.buffer(CLOSE, 2) for p in v]).simplify(25))
    merged = unary_union(parts)
    # Généralisation : ouverture (retire les ramifications étroites le long des routes) puis fermeture douce, comme le dessin cartographique de l'OACI.
    # Morceau par morceau (même résultat que d'un bloc, bien plus vite) : ils ne se touchent à nouveau qu'une fois regonflés, et sont alors réunis.
    several = lambda g: list(g.geoms) if hasattr(g, "geoms") else [g]
    grown = [g.buffer(-(CLOSE - MARGIN), 2).buffer(-OPEN, 2).buffer(OPEN + 150, 2) for g in several(merged)]
    geoms = [h for g in several(unary_union([g for g in grown if not g.is_empty])) for h in several(g.buffer(-150, 2))]
    items = []
    for g in geoms:
        if g.is_empty or g.area < 1e5:
            continue
        g = Polygon(g.exterior).simplify(90)  # sans trous (les parcs enclavés sont absorbés, comme sur l'OACI)
        width = 2 * math.sqrt(g.area / math.pi)  # largeur moyenne = diamètre du disque de même surface
        if width < 1200:
            continue
        cls = 2 if width > 3600 else 1
        ring = [[round(x / KX, 4), round(y / KY, 4)] for x, y in g.exterior.coords]
        items.append([cls, [c for pt in ring for c in pt]])
    json.dump({"format": "lim-nav-agglo", "version": 1, "source": "OpenStreetMap (ODbL) via OpenFreeMap" + (", Poblaciones CC-BY 4.0 ign.es" if towns else "") + ", calcul LIM", "items": items}, open(out, "w"), separators=(",", ":"))
    print(len(items), "agglomérations (", sum(1 for i in items if i[0] == 2), "grandes )", file=sys.stderr)


if __name__ == "__main__":
    main()
