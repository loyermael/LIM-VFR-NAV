/**
 * NOTAM : analyse du format OACI (Q, A à G), titres tirés du code Q et pertinence pour un vol (terrains, couloir de route, fenêtre de temps).
 * Le chargement automatique (SOFIA-Briefing) est dans `notamSofia.ts`.
 * Les NOTAM de l'application ne remplacent JAMAIS le briefing officiel (SIA : NOTAMWEB, SOFIA) : source, date de réception et avertissement sont toujours affichés.
 */
import { distance, type Airfield, type LatLon } from "@lim/core";
import { tx } from "./db";

export interface Notam {
  /** Numéro OACI, ex. « A1234/26 ». */
  readonly id: string;
  readonly kind: "N" | "R" | "C";
  /** NOTAM remplacé ou annulé (NOTAMR / NOTAMC). */
  readonly replaces: string | null;
  readonly fir: string;
  /** Code Q complet, ex. « QMRLC » (sujet puis état). */
  readonly qcode: string;
  /** Portée (ligne Q) : A = terrain, E = en route, W = zone ; « A » seul ne concerne que le terrain. */
  readonly scope?: string;
  readonly lowerFl: number | null;
  readonly upperFl: number | null;
  /** Centre et rayon de la zone concernée (ligne Q), sinon null. */
  readonly lat: number | null;
  readonly lon: number | null;
  readonly radiusNm: number | null;
  /** Lieux du champ A (terrains ou FIR). */
  readonly locations: readonly string[];
  readonly fromMs: number | null;
  /** Fin de validité (ms UTC), null si permanent. */
  readonly toMs: number | null;
  readonly estimated: boolean;
  readonly schedule: string;
  readonly text: string;
  readonly lowerText: string;
  readonly upperText: string;
  readonly raw: string;
}

/** Une demande à SOFIA (les régions, ou un lot de terrains) : elle garde SA date, même si les autres ont été renouvelées depuis. */
export interface NotamPart {
  readonly key: string;
  /** Terrains couverts (vide pour les régions). */
  readonly codes: readonly string[];
  readonly atMs: number;
  /** Fin de la période demandée : au-delà, des NOTAM peuvent manquer. */
  readonly toMs: number;
  readonly items: Notam[];
}

export interface NotamSet {
  readonly id: "notam";
  readonly importedAtMs: number;
  readonly source: string;
  /** Tous les NOTAM, sans doublon : ceux de `parts` et ceux de `manual`. */
  readonly items: Notam[];
  readonly parts?: readonly NotamPart[];
  /** Ajoutés à la main (secours). */
  readonly manual?: readonly Notam[];
}

const yymmdd = (s: string): number | null => {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const [, yy, mo, dd, hh, mi] = m;
  const t = Date.UTC(2000 + Number(yy), Number(mo) - 1, Number(dd), Number(hh), Number(mi));
  return Number.isFinite(t) ? t : null;
};

/** Ligne Q : « LFFF/QMRLC/IV/NBO/A/000/999/4509N00623E005 ». */
function parseQ(q: string): { fir: string; qcode: string; scope: string; lowerFl: number | null; upperFl: number | null; lat: number | null; lon: number | null; radiusNm: number | null } {
  const p = q.split("/").map((x) => x.trim());
  const coord = /^(\d{2})(\d{2})([NS])(\d{3})(\d{2})([EW])(\d{3})?$/.exec(p[7] ?? "");
  const fl = (v: string | undefined) => (v !== undefined && /^\d{3}$/.test(v) ? Number(v) : null);
  return {
    fir: p[0] ?? "",
    qcode: p[1] ?? "",
    scope: p[4] ?? "",
    lowerFl: fl(p[5]),
    upperFl: fl(p[6]),
    lat: coord ? (Number(coord[1]) + Number(coord[2]) / 60) * (coord[3] === "S" ? -1 : 1) : null,
    lon: coord ? (Number(coord[4]) + Number(coord[5]) / 60) * (coord[6] === "W" ? -1 : 1) : null,
    radiusNm: coord && coord[7] ? Number(coord[7]) : null,
  };
}

/** Découpe un texte contenant un ou plusieurs NOTAM (format OACI, avec ou sans parenthèses) et les analyse. Les blocs illisibles sont ignorés. */
export function parseNotams(text: string): Notam[] {
  const src = text.replace(/\r/g, "");
  const head = /\(?\s*([A-Z]\d{4}\/\d{2})\s+NOTAM([NRC])(?:\s+([A-Z]\d{4}\/\d{2}))?/g;
  const starts: { at: number; id: string; kind: "N" | "R" | "C"; replaces: string | null; end: number }[] = [];
  for (let m = head.exec(src); m; m = head.exec(src)) starts.push({ at: m.index, id: m[1]!, kind: m[2] as "N" | "R" | "C", replaces: m[3] ?? null, end: m.index + m[0].length });
  const out: Notam[] = [];
  starts.forEach((s, i) => {
    const raw = src.slice(s.at, starts[i + 1]?.at ?? src.length).trim().replace(/^\(\s*/, "").replace(/\)\s*$/, "");
    const body = src.slice(s.end, starts[i + 1]?.at ?? src.length);
    const marks = [...body.matchAll(/(?:^|\s)([QABCDEFG])\)\s*/g)];
    const fields: Record<string, string> = {};
    let last = -1;
    const kept: { k: string; at: number; end: number }[] = [];
    for (const mk of marks) {
      const idx = "QABCDEFG".indexOf(mk[1]!);
      if (idx <= last) continue; // une lettre déjà passée appartient au texte
      last = idx;
      kept.push({ k: mk[1]!, at: mk.index!, end: mk.index! + mk[0].length });
    }
    kept.forEach((k, j) => { fields[k.k] = body.slice(k.end, kept[j + 1]?.at ?? body.length).replace(/\)\s*$/, "").trim(); });
    if (!fields["Q"] || !fields["A"]) return;
    const q = parseQ(fields["Q"]);
    const b = fields["B"] ? yymmdd(fields["B"].split(/\s+/)[0] ?? "") : null;
    const cRaw = fields["C"] ?? "";
    const permanent = /^PERM/i.test(cRaw);
    const c = permanent ? null : yymmdd(cRaw.split(/\s+/)[0] ?? "");
    out.push({
      id: s.id, kind: s.kind, replaces: s.replaces, fir: q.fir, qcode: q.qcode, scope: q.scope, lowerFl: q.lowerFl, upperFl: q.upperFl, lat: q.lat, lon: q.lon, radiusNm: q.radiusNm,
      locations: fields["A"].split(/\s+/).filter((x) => /^[A-Z]{4}$/.test(x)),
      fromMs: b, toMs: c, estimated: /EST\s*$/i.test(cRaw), schedule: fields["D"] ?? "", text: (fields["E"] ?? "").replace(/\s+/g, " ").trim(),
      lowerText: fields["F"] ?? "", upperText: fields["G"] ?? "", raw,
    });
  });
  return out;
}

/** Réunit des NOTAM par numéro (le plus récent écrase) et retire ceux annulés ou remplacés par un NOTAMC / NOTAMR présent. */
export function mergeNotams(existing: readonly Notam[], incoming: readonly Notam[]): Notam[] {
  const byId = new Map<string, Notam>();
  for (const n of [...existing, ...incoming]) byId.set(n.id, n);
  const gone = new Set<string>();
  for (const n of byId.values()) if ((n.kind === "C" || n.kind === "R") && n.replaces) gone.add(n.replaces);
  return [...byId.values()].filter((n) => !gone.has(n.id) && n.kind !== "C");
}

/** Code Q, 2e et 3e lettres : de quoi parle le NOTAM (abréviations OACI, Doc 8400) : [français, anglais]. */
const SUBJECTS: Record<string, readonly [string, string]> = {
  MA: ["Aire de mouvement", "Movement area"], MB: ["Résistance de la chaussée", "Bearing strength"], MC: ["Prolongement dégagé", "Clearway"], MD: ["Distances déclarées", "Declared distances"], MG: ["Guidage au sol", "Taxi guidance"], MH: ["Brin d'arrêt", "Arresting gear"], MK: ["Parking", "Parking area"], MM: ["Marques au sol", "Markings"], MN: ["Aire de trafic", "Apron"], MO: ["Barre d'arrêt", "Stop bar"], MP: ["Poste de stationnement", "Aircraft stand"], MR: ["Piste", "Runway"], MS: ["Prolongement d'arrêt", "Stopway"], MT: ["Seuil de piste", "Threshold"], MU: ["Raquette de piste", "Turning bay"], MW: ["Bande ou accotement", "Strip or shoulder"], MX: ["Voie de circulation", "Taxiway"], MY: ["Sortie rapide de piste", "Rapid exit taxiway"],
  FA: ["Aérodrome", "Aerodrome"], FC: ["Mesure du plafond", "Ceilometer"], FD: ["Guidage au poste", "Docking system"], FF: ["Pompiers", "Fire fighting"], FG: ["Contrôle au sol", "Ground control"], FH: ["Aire pour hélicoptères", "Helicopter area"], FI: ["Dégivrage", "De-icing"], FJ: ["Huile", "Oil"], FL: ["Indicateur d'atterrissage", "Landing direction indicator"], FM: ["Service météo", "Met service"], FP: ["Hélistation", "Heliport"], FS: ["Déneigement", "Snow removal"], FT: ["Mesure de visibilité", "Transmissometer"], FU: ["Carburant", "Fuel"], FW: ["Manche à air", "Wind indicator"], FZ: ["Douane", "Customs"],
  LA: ["Balisage d'approche", "Approach lights"], LB: ["Phare d'aérodrome", "Aerodrome beacon"], LC: ["Balisage d'axe de piste", "Centre line lights"], LE: ["Balisage de bord de piste", "Runway edge lights"], LF: ["Feux à éclats", "Sequenced flashing lights"], LG: ["Balisage télécommandé", "Pilot-controlled lighting"], LI: ["Feux d'extrémité de piste", "Runway end lights"], LP: ["PAPI", "PAPI"], LR: ["Balisage lumineux", "Lighting"], LT: ["Feux de seuil", "Threshold lights"], LV: ["VASIS", "VASIS"], LW: ["Balisage d'hélistation", "Heliport lighting"], LX: ["Balisage d'axe de circulation", "Taxiway centre line lights"], LY: ["Balisage de bord de circulation", "Taxiway edge lights"], LZ: ["Feux de zone de toucher", "Touchdown zone lights"],
  IC: ["ILS", "ILS"], ID: ["DME de l'ILS", "ILS DME"], IG: ["Plan de descente ILS", "Glide path"], IL: ["Localizer", "Localizer"], IN: ["Localizer", "Localizer"], IS: ["ILS cat. I", "ILS cat. I"], IT: ["ILS cat. II", "ILS cat. II"], IU: ["ILS cat. III", "ILS cat. III"],
  NA: ["Moyens de radionavigation", "Radio navigation"], NB: ["NDB", "NDB"], ND: ["DME", "DME"], NL: ["Radiobalise", "Locator"], NM: ["VOR/DME", "VOR/DME"], NN: ["TACAN", "TACAN"], NT: ["VORTAC", "VORTAC"], NV: ["VOR", "VOR"], NX: ["Gonio (VDF)", "Direction finder"],
  CA: ["Fréquence radio", "Radio frequency"], CE: ["Radar en route", "En-route radar"], CR: ["Radar", "Radar"], CS: ["Radar secondaire", "Secondary radar"], CT: ["Radar d'approche", "Approach radar"],
  AA: ["Altitude minimale", "Minimum altitude"], AC: ["CTR", "CTR"], AD: ["ADIZ", "ADIZ"], AE: ["CTA", "CTA"], AF: ["Région d'information de vol", "Flight information region"], AL: ["Niveau minimal", "Minimum flight level"], AN: ["Route RNAV", "RNAV route"], AP: ["Point de report", "Reporting point"], AR: ["Route aérienne", "ATS route"], AT: ["TMA", "TMA"], AX: ["Point d'intersection", "Intersection"], AZ: ["Zone d'aérodrome", "Aerodrome traffic zone"],
  SA: ["ATIS", "ATIS"], SB: ["Bureau de piste", "ARO"], SC: ["Centre de contrôle", "Area control centre"], SE: ["Information de vol (SIV)", "Flight information service"], SF: ["AFIS", "AFIS"], SL: ["Régulation du trafic", "Flow control"], SP: ["Contrôle d'approche", "Approach control"], SS: ["Station d'information", "Flight service station"], ST: ["Tour de contrôle", "Control tower"], SV: ["VOLMET", "VOLMET"],
  PA: ["Arrivée aux instruments", "STAR"], PB: ["Arrivée VFR", "VFR arrival"], PD: ["Départ aux instruments", "SID"], PE: ["Départ VFR", "VFR departure"], PF: ["Régulation du trafic", "Flow control"], PH: ["Attente", "Holding"], PI: ["Approche aux instruments", "Instrument approach"], PK: ["Approche à vue", "VFR approach"], PL: ["Plan de vol", "Flight plan"], PM: ["Minima d'aérodrome", "Aerodrome minima"], PN: ["Procédure antibruit", "Noise procedure"], PR: ["Panne radio", "Radio failure"], PT: ["Altitude de transition", "Transition altitude"], PU: ["Approche interrompue", "Missed approach"],
  RA: ["Réservation d'espace", "Airspace reservation"], RD: ["Zone dangereuse", "Danger area"], RM: ["Zone militaire", "Military area"], RO: ["Survol", "Overflight"], RP: ["Zone interdite", "Prohibited area"], RR: ["Zone réglementée", "Restricted area"], RT: ["Zone réglementée temporaire", "Temporary restricted area"],
  WA: ["Meeting aérien", "Air display"], WB: ["Voltige", "Aerobatics"], WC: ["Ballon captif ou cerf-volant", "Captive balloon or kite"], WD: ["Destruction d'explosifs", "Demolition of explosives"], WE: ["Exercices", "Exercises"], WF: ["Ravitaillement en vol", "Air refuelling"], WG: ["Vol à voile, treuil", "Glider flying, winch"], WH: ["Tirs de mine", "Blasting"], WJ: ["Remorquage", "Towing"], WL: ["Lâcher de ballons", "Free balloons"], WM: ["Tirs", "Firing"], WO: ["Laser ou lumières", "Laser or lights"], WP: ["Parachutage, parapente", "Parachuting, paragliding"], WS: ["Rejet de gaz", "Gas release"], WT: ["Vols en nombre", "Mass movement"], WU: ["Drones", "Drones"], WV: ["Vol en formation", "Formation flight"], WY: ["Relevés aériens", "Aerial survey"], WZ: ["Aéromodélisme", "Model flying"],
  OA: ["Information aéronautique", "Aeronautical information"], OB: ["Obstacle", "Obstacle"], OE: ["Conditions d'entrée", "Entry requirements"], OL: ["Balisage d'obstacle", "Obstacle lights"], OR: ["Secours (RCC)", "Rescue centre"], GA: ["GNSS sur le terrain", "GNSS at airfield"], GW: ["GNSS dans la zone", "GNSS in area"], XX: ["Divers", "Other"],
};
/** Code Q, 4e et 5e lettres : ce qui se passe. */
const STATES: Record<string, readonly [string, string]> = {
  AC: ["retrait pour maintenance", "withdrawn for maintenance"], AH: ["horaires", "hours"], AK: ["retour à la normale", "back to normal"], AO: ["en service", "operational"], AP: ["autorisation préalable", "prior permission"], AR: ["sur demande", "on request"], AS: ["hors service", "unserviceable"], AU: ["non disponible", "not available"], AW: ["retrait définitif", "withdrawn"],
  CA: ["activation", "activated"], CC: ["terminé", "completed"], CD: ["désactivation", "deactivated"], CE: ["mise en place", "erected"], CF: ["changement de fréquence", "frequency changed"], CG: ["niveau réduit", "downgraded"], CH: ["modification", "changed"], CI: ["changement d'indicatif", "identification changed"], CL: ["nouvelle orientation", "realigned"], CM: ["déplacement", "displaced"], CN: ["annulation", "cancelled"], CR: ["remplacement provisoire", "temporarily replaced"], CS: ["installation", "installed"], CT: ["en essai, ne pas utiliser", "on test, do not use"],
  HW: ["travaux", "work in progress"], HX: ["oiseaux", "birds"],
  LB: ["réservé aux avions basés", "based aircraft only"], LC: ["fermeture", "closed"], LD: ["dangereux", "unsafe"], LI: ["fermeture à l'IFR", "closed to IFR"], LN: ["fermeture de nuit", "closed at night"], LP: ["interdiction", "prohibited"], LS: ["interruptions possibles", "subject to interruption"], LT: ["restriction", "limited"], LV: ["restriction VFR", "VFR restriction"], LW: ["activité prévue", "will take place"], LX: ["prudence", "caution"],
  TT: ["supplément à l'AIP", "AIP supplement"], XX: ["information", "information"],
};
type NotamLang = "fr" | "en";
/** Sujet en clair ; code inconnu : le code brut, jamais une supposition. */
export function notamSubject(qcode: string, lang: NotamLang = "fr"): string {
  return SUBJECTS[qcode.slice(1, 3)]?.[lang === "fr" ? 0 : 1] ?? qcode;
}
/** Titre ajouté par l'app : sujet et état du code officiel. Le texte du NOTAM, lui, n'est jamais modifié. */
export function notamTitle(qcode: string, lang: NotamLang = "fr"): string {
  // « Fréquence radio : changement », sans répéter « fréquence ».
  const code = qcode.slice(1) === "CACF" ? "CH" : qcode.slice(3, 5);
  const state = STATES[code]?.[lang === "fr" ? 0 : 1];
  return `${notamSubject(qcode, lang)}${state ? `${lang === "fr" ? " :" : ":"} ${state}` : ""}`;
}

const CLOSED = ["LC", "LV", "LN", "LP", "LD"];
/** À lire en premier : piste ou terrain limité ou fermé, zones, carburant ou service absent, fréquence changée. Simple ordre de lecture : tous restent affichés. */
export function notamFirst(n: Pick<Notam, "qcode">): boolean {
  const sub = n.qcode.slice(1, 3), state = n.qcode.slice(3, 5);
  if (["RT", "RR", "RP", "RD", "RO"].includes(sub)) return !["CD", "CN"].includes(state);
  if (["MR", "FA", "MA", "AF"].includes(sub)) return [...CLOSED, "LT", "LB", "AP"].includes(state);
  if (sub === "FU") return ["AU", "LT", "LC"].includes(state);
  if (["ST", "SF", "SE", "SP"].includes(sub)) return ["AU", "AS", "LC", "LT", "CF"].includes(state);
  return sub === "CA" && ["CF", "AS", "CR"].includes(state);
}

export type NotamRole = "dep" | "arr" | "via" | "alt" | "route" | "wide" | "other";
export interface RelevantNotam { readonly notam: Notam; readonly role: NotamRole; readonly during: boolean }

/** Distance (m) d'un point à une route (polyligne échantillonnée tous les 4 km). */
function distanceToRoute(p: LatLon, pts: readonly LatLon[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!, b = pts[i + 1]!;
    const len = distance(a, b);
    const n = Math.max(1, Math.ceil(len / 4000));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const q = { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
      best = Math.min(best, distance(p, q));
    }
  }
  if (pts.length === 1) best = distance(p, pts[0]!);
  return best;
}

/** Terrains (codes OACI) proches d'un point : ceux du lieu même, à 3 km. */
export function icaoAt(p: LatLon, airfields: readonly Airfield[], maxM = 3000): string | null {
  let best: { icao: string; d: number } | null = null;
  for (const a of airfields) {
    if (!a.icao) continue;
    const d = distance(p, a.position);
    if (d <= maxM && (!best || d < best.d)) best = { icao: a.icao, d };
  }
  return best?.icao ?? null;
}

/**
 * Terrains de dégagement probables : terrains publics (piste de 500 m ou plus, en dur ou en herbe) hors terrains du vol, choisis
 * (1) à moins de 12 NM de la route, les plus proches d'abord (les pistes en dur gagnent 3 NM), et (2) parmi les 3 plus proches de l'arrivée (30 NM).
 * Rend des codes OACI, au plus `max`.
 */
export function likelyAlternates(route: readonly { position: LatLon }[], airfields: readonly Airfield[], max = 6): string[] {
  const pts = route.map((p) => p.position);
  if (pts.length === 0) return [];
  const used = new Set(pts.map((p) => icaoAt(p, airfields)).filter((x): x is string => x !== null));
  const ok = (a: Airfield) => !!a.icao && !a.private && !used.has(a.icao) && a.runways.some((r) => (r.lengthM ?? 0) >= 500);
  const paved = (a: Airfield) => a.runways.some((r) => r.paved === true);
  const cand = airfields.filter(ok);
  const arrival = pts[pts.length - 1]!;
  const nearArrival = cand.map((a) => ({ a, d: distance(arrival, a.position) })).filter((x) => x.d <= 30 * 1852).sort((x, y) => x.d - y.d).slice(0, 3).map((x) => x.a.icao!);
  const nearRoute = cand
    .map((a) => ({ a, d: distanceToRoute(a.position, pts) - (paved(a) ? 3 * 1852 : 0) }))
    .filter((x) => x.d <= 12 * 1852)
    .sort((x, y) => x.d - y.d)
    .map((x) => x.a.icao!);
  return [...new Set([...nearArrival, ...nearRoute])].slice(0, max);
}

/**
 * NOTAM utiles pour un vol, classés : terrain de départ, d'arrivée, autres points de la route posés sur un terrain, terrains de dégagement
 * probables, puis dangers sur la route (grue, zone temporaire, drones, parachutage…) dont la zone (ligne Q) touche un couloir de 10 NM.
 * « wide » : touche aussi la route, mais très étendu (rayon de plus de 75 NM) ou seulement à partir du FL 115 (JUGÉ) : montré à part.
 * Seuls les NOTAM valides pendant la fenêtre [startMs, endMs] sont gardés.
 */
export function notamsForFlight(
  notams: readonly Notam[],
  route: readonly { position: LatLon }[],
  airfields: readonly Airfield[],
  win: { startMs: number; endMs: number },
  corridorNm = 10,
): RelevantNotam[] {
  const pts = route.map((p) => p.position);
  const dep = pts[0] ? icaoAt(pts[0], airfields) : null;
  const arr = pts.length > 1 ? icaoAt(pts[pts.length - 1]!, airfields) : null;
  const via = new Set(pts.slice(1, -1).map((p) => icaoAt(p, airfields)).filter((x): x is string => x !== null));
  const alts = new Set(likelyAlternates(route, airfields));
  const out: RelevantNotam[] = [];
  for (const n of notams) {
    const during = (n.fromMs === null || n.fromMs <= win.endMs) && (n.toMs === null || n.toMs >= win.startMs);
    if (!during) continue;
    let role: NotamRole | null = null;
    if (dep && n.locations.includes(dep)) role = "dep";
    else if (arr && n.locations.includes(arr)) role = "arr";
    else if (n.locations.some((l) => via.has(l))) role = "via";
    else if (n.locations.some((l) => alts.has(l))) role = "alt";
    else if (n.scope !== "A" && n.lat !== null && n.lon !== null && pts.length > 0) {
      const radiusM = (n.radiusNm ?? 0) * 1852;
      if (distanceToRoute({ lat: n.lat, lon: n.lon }, pts) <= radiusM + corridorNm * 1852) role = (n.radiusNm ?? 0) > 75 || (n.lowerFl ?? 0) >= 115 ? "wide" : "route";
    }
    if (role) out.push({ notam: n, role, during });
  }
  const order: Record<NotamRole, number> = { dep: 0, arr: 1, via: 2, alt: 3, route: 4, wide: 5, other: 6 };
  return out.sort((a, b) => order[a.role] - order[b.role] || a.notam.locations.join().localeCompare(b.notam.locations.join()) || a.notam.id.localeCompare(b.notam.id));
}

/** NOTAM encore en vigueur (ou à venir) sur un terrain, pour sa fiche. */
export function notamsAtAirfield(notams: readonly Notam[], icao: string | null, nowMs: number): Notam[] {
  if (!icao) return [];
  return notams.filter((n) => n.locations.includes(icao) && (n.toMs === null || n.toMs >= nowMs));
}

// ---- stockage (hors-ligne)
export const loadNotams = (): Promise<NotamSet | null> =>
  tx("weather", "readonly", (s) => s.get("notam") as IDBRequest<NotamSet | undefined>).then((x) => x ?? null);
export const saveNotams = (set: NotamSet): Promise<IDBValidKey> => tx("weather", "readwrite", (s) => s.put(set));
export const deleteNotams = (): Promise<undefined> => tx("weather", "readwrite", (s) => s.delete("notam"));
