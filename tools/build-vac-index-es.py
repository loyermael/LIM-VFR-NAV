#!/usr/bin/env python3
"""
Index des VAC d'Espagne (péninsule, Baléares, Ceuta) : même format que build-vac-index.py, calage par vac_georef_es.py.

  python tools/build-vac-index-es.py --out pack/vac/es.json --airfields pack/es/airfields/es_apt.json --pdf-dir vac-pdf-es --files-base https://…

Les adresses des cartes viennent du sommaire de l'AIP España (https://aip.enaire.es/AIP/), jamais devinées. Une carte pas encore en vigueur est
écartée. Les cartes sans texte (images) vont dans « manual » : téléchargeables, mais non posées sur la carte.
Source : ENAIRE, réutilisation autorisée avec mention de la source et de la date ; les PDF sont publiés sans modification.
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import sys
import time
import urllib.request

import fitz

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vac_georef_es import chart_date, georef_page

AIP = "https://aip.enaire.es/AIP/"
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]


def get(url):
    for n in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "vac-index/1.0"}), timeout=60).read()
        except Exception as e:
            err = e
            time.sleep(2 * (n + 1))
    raise RuntimeError(f"{url} : téléchargement impossible ({err})")


def in_force(date, today):
    if date is None:
        return True  # date illisible : la carte est au sommaire en vigueur, la date restera « non indiquée »
    d, m, y = date.split()
    return datetime.date(int(y), MONTHS.index(m) + 1, int(d)) <= today


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--airfields", required=True, help="terrains d'Espagne du paquet (es_apt.json) : position de contrôle")
    ap.add_argument("--cycle", required=True, help="cycle AIRAC en vigueur (build-vac-index.py --print-cycle)")
    ap.add_argument("--pdf-dir", required=True)
    ap.add_argument("--files-base", default=None)
    ap.add_argument("--delay", type=float, default=0.5)
    a = ap.parse_args()
    apt = json.load(open(a.airfields, encoding="utf-8"))
    apt = apt if isinstance(apt, list) else apt["items"]
    where = {x["icaoCode"]: (x["geometry"]["coordinates"][1], x["geometry"]["coordinates"][0]) for x in apt if x.get("icaoCode")}
    page = get(AIP).decode("utf-8", "replace")
    paths = sorted(set(re.findall(r'href="(contenido_AIP/AD/AD[23]/[A-Z_]+/[A-Z]{2}_AD_[23]_[A-Z_]+_VAC(?:_\d+)?_(?:en|es)\.pdf)"', page)))
    # même carte en deux langues : une seule (les cartes sont bilingues)
    paths = [p for p in paths if not (p.endswith("_es.pdf") and p[:-7] + "_en.pdf" in paths)]
    if len(paths) < 40:
        raise SystemExit(f"{len(paths)} VAC au sommaire seulement : la page a sans doute changé, index non remplacé")
    os.makedirs(a.pdf_dir, exist_ok=True)
    entries, manual, late = [], [], []
    for p in paths:
        name = os.path.basename(p)
        icaos = re.findall(r"[A-Z]{4}", p.split("/")[3])
        if not any(i in where for i in icaos):
            continue  # Canaries : pas dans les données d'Espagne de l'application
        m = re.search(r"_VAC_(\d+)_", name)
        data = get(AIP + p)
        time.sleep(a.delay)
        doc = fitz.open(stream=data, filetype="pdf")
        date = next((d for d in (chart_date(g.get_text()) for g in doc) if d), None)
        if not in_force(date, datetime.date.today()):
            late.append(f"{name} ({date})")
            continue
        file = "-".join(icaos) + (f"-{m.group(1)}" if m else "") + ".pdf"
        with open(os.path.join(a.pdf_dir, file), "wb") as fh:
            fh.write(data)
        several = m and sum(1 for q in paths if q.split("/")[3] == p.split("/")[3]) > 1
        try:
            r = georef_page(doc[0], [where[i] for i in icaos if i in where])
        except Exception as e:
            r = {"status": "manual", "reason": repr(e)[:80]}
        for ic in icaos:
            row = {"icao": ic, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data), "file": file, "chartDate": date, **({"title": f"VAC {m.group(1)}"} if several else {})}
            if r["status"] != "ok":
                manual.append({**row, "reason": r["reason"]})
                continue
            entries.append({
                **row, "page": 1, "kind": "vac", "georef": {k: round(v, 6) for k, v in r["georef"].items()}, "renderScale": r["renderScale"],
                "frame": [round(x, 2) for x in r["frameBox"]], "groundMetersPerPoint": r["groundMetersPerPoint"], "residualPt": r["residualPt"],
            })
    out = {
        "format": "lim-nav-vac-index", "version": 1, "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "publisher": "ENAIRE",
        "source": "ENAIRE - AIP España, cartes VAC (PDF non modifiés)", "cycle": a.cycle, "filesBase": a.files_base, "entries": entries, "manual": manual,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{len(entries)} cartes calées, {len(manual)} non calées, {len(late)} pas encore en vigueur {late}")


if __name__ == "__main__":
    main()
