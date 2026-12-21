#!/usr/bin/env python3
"""
Raccorde les agglomérations de l'Espagne à celles de la France, sans doublon ni ville coupée au bord.

  python tools/split-agglomerations.py espagne-brute.json dossier-des-contours-officiels apps/app/public/agglo-fr.json apps/app/public/agglo-es.json

Le fichier français s'arrête au sud vers 41,3° N, en pleine agglomération de Barcelone, et déborde sur le nord de l'Espagne. Une agglomération
est « es » si son centre est au sud de 42° N ou à l'ouest de 4,5° O (sous 44° N, Corse exclue), ou si elle recouvre une ville espagnole officielle ;
sinon « fr ». Le fichier français d'entrée doit être celui de build-agglomerations.py, pas un fichier déjà raccordé.
"""
import glob
import json
import os
import sys

from shapely.geometry import Polygon
from shapely.strtree import STRtree


def solid(points):
    p = Polygon(points)
    return p if p.is_valid else p.buffer(0)


def poly(item):
    c = item[1]
    return solid(list(zip(c[::2], c[1::2])))


raw, towns_dir, fr_path, es_path = sys.argv[1:5]
fr, es = json.load(open(fr_path)), json.load(open(raw))
towns = [solid(r).simplify(0.0002) for f in glob.glob(os.path.join(towns_dir, "*.json")) if not f.endswith("liste.json") for r in json.load(open(f)) if len(r) > 3 and r[0][1] > 41.5]
town_tree = STRtree(towns)


def spanish(p):
    c = p.centroid
    if c.x < 4.6 and c.y < 44 and (c.y < 42 or c.x < -4.5):
        return True
    return any(towns[k].intersection(p).area > 0.1 * min(p.area, towns[k].area) for k in town_tree.query(p))


old = [(i, poly(i)) for i in fr["items"]]
new = [(i, poly(i)) for i in es["items"]]
mine = [x for x in new if spanish(x[1])]
tree = STRtree([p for _, p in mine])
kept = [(i, p) for i, p in old if not spanish(p) and not any(mine[k][1].intersection(p).area > 0.2 * p.area for k in tree.query(p))]
# Contrôle : toute ancienne agglomération reste couverte, sauf si elle est passée sous la taille minimale.
final = STRtree([p for _, p in [*kept, *mine]])
allp = [p for _, p in [*kept, *mine]]
lost = [(round(p.centroid.x, 2), round(p.centroid.y, 2), i[0]) for i, p in old if not any(allp[k].intersects(p) for k in final.query(p))]
print(f"France {len(old)} -> {len(kept)}, Espagne et abords {len(mine)}, anciennes sans contour : {len(lost)} dont grandes {[x for x in lost if x[2] == 2]}")
fr["items"], es["items"] = [i for i, _ in kept], [i for i, _ in mine]
json.dump(fr, open(fr_path, "w"), separators=(",", ":"))
json.dump(es, open(es_path, "w"), separators=(",", ":"))
