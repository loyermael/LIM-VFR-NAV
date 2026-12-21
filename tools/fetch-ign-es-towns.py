#!/usr/bin/env python3
"""
Contours officiels des villes d'Espagne : « Núcleos de población » de l'Instituto Geográfico Nacional (CC BY 4.0, ign.es).

  python tools/fetch-ign-es-towns.py dossier-de-travail [habitants minimum, 2000 par défaut]

La liste complète est lue SANS les contours (le tout ferait plus de 3 Go), puis seuls les contours des localités assez peuplées sont
demandés, un par un, quatre à la fois. Relancer la commande reprend là où elle s'est arrêtée. Sert à build-agglomerations.py.
"""
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = "https://api-features.ign.es/collections/nuc/items"


def get(url):
    for n in range(4):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "agglomerations-build/1.0"}), timeout=60).read())
        except Exception as e:
            err = e
            time.sleep(2 * (n + 1))
    raise RuntimeError(f"non reçu : {url} ({err})")


def main():
    out, least = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 2000
    os.makedirs(out, exist_ok=True)
    listing = os.path.join(out, "liste.json")
    if not os.path.exists(listing):
        total = get(f"{URL}?f=json&limit=1&skipGeometry=true")["numberMatched"]
        with ThreadPoolExecutor(3) as ex:
            pages = list(ex.map(lambda o: get(f"{URL}?f=json&limit=2000&skipGeometry=true&offset={o}")["features"], range(0, total, 2000)))
        rows = {f["id"]: [f["id"], f["properties"].get("nombre"), f["properties"].get("habitantes") or 0] for p in pages for f in p}
        if len(rows) != total:
            raise RuntimeError(f"liste incomplète : {len(rows)} sur {total}")
        json.dump(list(rows.values()), open(listing, "w", encoding="utf-8"), ensure_ascii=False)
    want = [r for r in json.load(open(listing, encoding="utf-8")) if r[2] >= least]
    print(len(want), "localités de", least, "habitants ou plus", flush=True)

    def one(r):
        path = os.path.join(out, f"{r[0]}.json")
        if not os.path.exists(path):
            g = get(f"{URL}/{r[0]}?f=json")["geometry"]
            polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
            # contour extérieur seulement, au mètre près environ : c'est tout ce dont le calcul a besoin
            json.dump([[[round(c[0], 5), round(c[1], 5)] for c in p[0]] for p in polys], open(path + ".tmp", "w"), separators=(",", ":"))
            os.replace(path + ".tmp", path)

    with ThreadPoolExecutor(4) as ex:
        for n, _ in enumerate(ex.map(one, want), 1):
            if n % 200 == 0:
                print(n, flush=True)
    print("terminé", flush=True)


if __name__ == "__main__":
    main()
