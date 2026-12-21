#!/usr/bin/env python3
"""
Calage AUTOMATIQUE d'une VAC espagnole (AIP España, ENAIRE), sans saisie : le cadre porte des étiquettes « 2°30'E » et « 41°50'N ».

  1. on lit les étiquettes posées juste à l'extérieur du cadre, sur ses quatre côtés ;
  2. chacune donne une équation (longitude : X du terrain ; latitude : Y du terrain) ; on ajuste une similitude en Mercator, inclinaison
     comprise (ces cartes sont penchées de 0 à 1° par rapport au nord vrai) ;
  3. on refuse (« manual ») si les étiquettes ne s'accordent pas : jamais de calage douteux.

Les cartes publiées en simple image (surtout des bases militaires) n'ont pas de texte : elles ne sont pas calées.
"""
import math
import re

import numpy as np

R = 6378137.0
RENDER_SCALE = 2  # pixels de rendu par point PDF (identique à apps/app/src/pdfRender.ts)
LABEL = re.compile(r"(?<!\d)(\d{1,3})\s*[°º˚]\s*(\d(?:\s*\d)?)\s*['’′´]\s*(?:([NEWO])(?![A-Za-z]))?")


def merc(lat, lon):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def labels(page, west):
    """
    Étiquettes horizontales : (« lon » ou « lat », degrés, x du centre, y du centre). Sur certaines cartes la lettre est écrite à part : on la
    cherche juste à droite ; à défaut, 35° et plus est une latitude, et `west` (terrain nettement à l'ouest ou à l'est de Greenwich) donne le signe.
    """
    out = []
    letters = [(c["c"], c["bbox"]) for b in page.get_text("rawdict")["blocks"] for l in b.get("lines", []) for s in l["spans"] for c in s["chars"] if c["c"] in "NEWO"]
    for b in page.get_text("rawdict")["blocks"]:
        for line in b.get("lines", []):
            if abs(line["dir"][1]) > 0.05:
                continue
            chars = [c for s in line["spans"] for c in s["chars"]]
            text = "".join(c["c"] for c in chars)
            for m in LABEL.finditer(text):
                minutes = int(re.sub(r"\s", "", m.group(2)))
                if minutes >= 60:
                    continue
                cs = [c["bbox"] for c in chars[m.start():m.end()] if c["c"].strip()]
                value = int(m.group(1)) + minutes / 60
                x1, mid = max(c[2] for c in cs), (min(c[1] for c in cs) + max(c[3] for c in cs)) / 2
                letter = m.group(3)
                if letter is None:
                    beside = [(bb[0] - x1, ch, bb[2]) for ch, bb in letters if -1 <= bb[0] - x1 <= 5 and abs((bb[1] + bb[3]) / 2 - mid) < 4]
                    if beside:
                        _, letter, x1 = min(beside)
                kind = "lat" if (letter == "N" if letter else value >= 35) else "lon"
                if kind == "lat" and not 26 <= value <= 45 or kind == "lon" and value > 19:
                    continue
                if kind == "lon":
                    if letter is None and west is None:
                        continue
                    if letter in ("W", "O") or letter is None and west:
                        value = -value
                out.append((kind, value, (min(c[0] for c in cs) + x1) / 2, (min(c[1] for c in cs) + max(c[3] for c in cs)) / 2))
    return out


def find_frame(page, labs):
    """Cadre = rectangle tracé dont le plus d'étiquettes longent l'extérieur (longitudes en haut et en bas, latitudes à gauche et à droite)."""
    best = (0, None)
    for d in page.get_drawings():
        r = d["rect"]
        if r.width < 200 or r.height < 200 or r.x0 < 0 or r.y0 < 0 or r.x1 > page.rect.width or r.y1 > page.rect.height:
            continue
        near = [l for l in labs if touches(l, r)]
        score = (len(near), -sum(gap(l, r) for l in near))
        if best[1] is None or score > best[0]:
            best = (score, r)
    return best[1]


def gap(lab, r):
    _, _, x, y = lab
    return min(abs(y - r.y0), abs(y - r.y1)) if lab[0] == "lon" else min(abs(x - r.x0), abs(x - r.x1))


def touches(lab, r):
    kind, _, x, y = lab
    if kind == "lon":
        return r.x0 - 8 <= x <= r.x1 + 8 and (-1 <= r.y0 - y <= 14 or -1 <= y - r.y1 <= 14)
    return r.y0 - 8 <= y <= r.y1 + 8 and (-1 <= r.x0 - x <= 22 or -1 <= x - r.x1 <= 22)


def solve(labs, curved=False):
    """
    X = ar·px + ai·py + tx ; Y = ai·px − ay·py + ty, en points de page (la transformation de l'app). Rend (paramètres, écarts en points).
    `curved` ajoute la courbure des méridiens et des parallèles : sert seulement à vérifier que les étiquettes s'accordent entre elles.
    """
    # origine locale : les coordonnées Mercator sont grandes, l'ajustement resterait mal conditionné sans cela
    X0, Y0 = merc(np.mean([l[1] for l in labs if l[0] == "lat"]), np.mean([l[1] for l in labs if l[0] == "lon"]))
    # une seule latitude (ou longitude) étiquetée : l'échelle verticale n'est pas mesurable à part, on prend la même dans les deux sens
    same = min(len({l[1] for l in labs if l[0] == k}) for k in ("lon", "lat")) < 2
    curved = curved and not same
    A, b = [], []
    for kind, v, x, y in labs:
        if kind == "lon":
            A.append([x, y, 0, 1, 0] + ([x * y / 500, 0] if curved else [])); b.append(merc(0, v)[0] - X0)
        else:
            A.append([-y if same else 0, x, 0 if same else -y, 0, 1] + ([0, x * x / 500] if curved else [])); b.append(merc(v, 0)[1] - Y0)
    p, _, rank, _ = np.linalg.lstsq(np.array(A, float), np.array(b, float), rcond=None)
    if rank < (4 if same else 5):
        return None, None
    err = np.abs(np.array(A) @ p - np.array(b))
    if same:
        p[2] = p[0]
    scale = math.hypot(p[0], p[1])
    return (p[0], p[1], p[2], p[3] + X0, p[4] + Y0), err / scale


def chart_date(text):
    """Date d'entrée en vigueur écrite au bas de la carte (« WEF 09-JUL-26 », « 07-AUG-25 (AMDT… »)."""
    t = re.sub(r"\s+", "", text)
    m = re.search(r"WEF(\d{2})-?([A-Z]{3})-?(\d{2})", t) or re.search(r"(?<!\d)(\d{2})-([A-Z]{3})-(\d{2})(?=\((?:AIRAC)?AMDT)", t)
    return f"{m.group(1)} {m.group(2)} 20{m.group(3)}" if m else None


def georef_page(page, airfields):
    """`airfields` : positions connues (lat, lon) du ou des terrains de la carte ; l'une d'elles doit tomber dans le cadre."""
    lon = airfields[0][1] if airfields else 0
    labs = labels(page, None if abs(lon) < 0.8 else lon < 0)
    frame = find_frame(page, labs)
    if frame is None:
        return {"status": "manual", "reason": "cadre ou étiquettes absents (carte en image ?)"}
    labs = [l for l in labs if touches(l, frame)]
    for kind in ("lon", "lat"):
        if len({l[1] for l in labs if l[0] == kind}) == 0 or len([l for l in labs if l[0] == kind]) < 2:
            return {"status": "manual", "reason": f"étiquettes insuffisantes ({kind})"}
    if len(labs) < 5:
        return {"status": "manual", "reason": f"{len(labs)} étiquettes seulement"}
    # Les étiquettes doivent s'accorder entre elles (à 0,8 pt près, courbure comprise) : une étiquette mal lue est retirée, au plus deux.
    enough = lambda ls: len(ls) >= 8  # en dessous, la courbure n'est pas mesurable : on juge sur la transformation simple
    dropped = 0
    while True:
        p, err = solve(labs, enough(labs))
        if p is None:
            return {"status": "manual", "reason": "étiquettes alignées"}
        if err.max() <= 0.8 or dropped == 2 or len(labs) <= 6:
            break
        labs.pop(int(err.argmax()))
        dropped += 1
    if err.max() > 0.8:
        return {"status": "manual", "reason": f"étiquettes en désaccord ({float(err.max()):.2f} pt)"}
    p, err = solve(labs)
    if p is None or err.max() > 3:
        return {"status": "manual", "reason": "carte trop déformée pour être posée"}
    ar, ai, ay, tx, ty = p
    tilt = math.degrees(math.atan2(ai, ar))
    if ar <= 0 or ay <= 0 or abs(ar - ay) / ar > 0.03 or abs(tilt) > 3:
        return {"status": "manual", "reason": f"carte pas orientée nord ({tilt:.1f}°)"}

    def to_page(lat, lon):
        X, Y = merc(lat, lon)
        x, y = np.linalg.solve([[ar, ai], [ai, -ay]], [X - tx, Y - ty])
        return float(x), float(y)

    spots = [to_page(*a) for a in airfields]
    if not any(frame.x0 < x < frame.x1 and frame.y0 < y < frame.y1 for x, y in spots):
        return {"status": "manual", "reason": "terrain hors du cadre"}
    lat = float(np.mean([l[1] for l in labs if l[0] == "lat"]))
    return {
        "status": "ok", "georef": {"ar": ar / RENDER_SCALE, "ai": ai / RENDER_SCALE, "ay": ay / RENDER_SCALE, "tx": tx, "ty": ty}, "renderScale": RENDER_SCALE,
        "frameBox": [frame.x0, frame.y0, frame.x1, frame.y1], "residualPt": round(float(err.max()), 3), "labels": len(labs), "tilt": round(tilt, 2),
        "groundMetersPerPoint": round(math.hypot(ar, ai) * math.cos(math.radians(lat)), 3), "airfieldPagePt": spots, "to_page": to_page,
    }
