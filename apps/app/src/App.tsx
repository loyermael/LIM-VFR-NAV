import { Button } from "./ui/Button";
import { Icon, type IconName } from "./ui/Icon";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ALTITUDE_UNITS, DISTANCE_UNITS, Geoid, PRESSURE_UNITS, SPEED_UNITS, SPEED_VECTOR_MINUTES, UNIT_CHOICES,
  PressureFilter, VERTICAL_SPEED_UNITS, altitudeResult, directTo, distance, flightLevelOf, flightValues, formatAngle, formatTimeToGo,
  airacCycleAt, datasetFreshness, formatQuantity, type LegWindEstimate, type WindForecast, gpsStatus, hasReachedPoint, speedVector, unitLabel,
  type Airfield, type AltitudeSettings, type GpsFix, type LatLon, type Pascals, type UnitPrefs,
} from "@lim/core";
import { AltitudeSheet, UnitSheet, type CellId } from "./CellSheets";
import { MAX_ZOOM, getLostCharts, importMbtiles, loadCharts, pickMbtiles, removeChart, restoreChart, saveChart, type ChartRecord } from "./charts";
import { CEILING_FILTER } from "./config";
import { detectLang, t, type Key, type Lang } from "./i18n";
import { MapView, type Orientation, type TappedFeature, type Theme } from "./MapView";
import { airfieldDetails, airfieldsToGeoJSON, airspaceDetails, sortAirspacesTopDown, navToGeoJSON, airspacesToGeoJSON, freshnessWarnings } from "./aeroGeo";
import { deleteDataset, importAeroFiles, loadDatasets, saveDataset, type Dataset } from "./datasets";
import { BASE_COUNTRY, fillParts, memoParts, putPart, type CountryPart } from "./countrySlots";
import { mergeActivities, mergeAirfields, mergeAirspaces, mergeNav, mergeSpots, navPartsToGeoJSON, pickParts } from "./aeroMerge";
import { mergeMetars, mergeTafs, newestSigmets } from "./wxMerge";
import { MIN_ROUTE_POINTS, addPoint, fromRouteFile, movePoint, newRoute, renamePoint, reverseRoute, setDepartureMs, setLegWind, toWindPlan, type RouteRecord } from "./routeEdit";
import { deleteRoute, loadActiveRouteId, loadRoutes, saveActiveRouteId, saveRoute } from "./routeStore";
import { FormatError, isDroneZone, airspaceAhead, airspacesAlongRoute, computeNavLog, importRoute, latestTafByStation, legWindsFromForecasts, litersPerHour, meters, stationsNearRoute, type Aircraft } from "@lim/core";
import { buildDossier } from "./dossierPdf";
import { DocsTab } from "./DocsScreen";
import { AdInfo, AdMenu, type FieldView } from "./AdMenu";
import { LinkPanel } from "./LinkPanel";
import { BackupPanel } from "./BackupPanel";
import { BaseMapPanel } from "./BaseMapPanel";
import { importNavFiles, type NavDataset } from "./navData";
import { activitiesToGeoJSON, parseActivities, type ActivityDataset } from "./activities";
import { parseSpots, spotsToGeoJSON, type SpotDataset } from "./spots";
import { parseOna, type OnaDataset } from "./obstacles";
import { loadBasePrefs, saveBasePrefs, type BaseMapPrefs } from "./baseMaps";
import { DataFoot, DataPanel } from "./DataPanel";
import { usePackData } from "./dataPack";
import { useLink } from "./useLink";
import { streamState } from "@lim/core";
import { blobUrl, isPdf, useDocs } from "./docStore";
import { renderPdfRegion } from "./pdfRender";
import { downloadPlain, downloadVacPages, indexMissing, loadVacIndex, plainFor, vacAvailability, vacsFor } from "./vacAuto";
import { imageCorners, pixelToLatLon } from "@lim/core";
import { Logbook, ReplayBar, flightSubtitle, flightTitle, type ReplayState } from "./TracesScreens";
import { useRecorder, type FlightContext } from "./trackStore";
import { flightOf } from "./logbook";
import { STOPWATCH_ZERO, advanceReplay, alarm, cdDue, cdRemaining, hms, swElapsed, type Countdown, type Stopwatch } from "./timers";
import { pointAt, type TrackPoint } from "@lim/core";
import { AircraftTab, BalanceTab, FuelTab } from "./AircraftScreens";
import { useAircraft } from "./aircraftStore";
import { computeFuelSheet } from "./fuel";
import { SpacesTab } from "./SpacesTab";
import { loadWarningHidden, saveWarningHidden } from "./warningPref";
import { OSM_COPYRIGHT_URL, mapCredits } from "./mapCredits";
import { MapCredit } from "./ui/MapCredit";
import { FlightProfile } from "./FlightProfile";
import { requestPersistence } from "./opfs";
import { DATA_APPLIED_EVENT, startAutoSync } from "./syncAuto";
import { mapControls, sheetCoversControls, type MapControls } from "./mapLayout";
import { arrivalMs, bottomBar, clockText, isBarSwipe, lineFields, nextFlightLatch, type BarSet } from "./flightBar";
import { loadFlightProfile, saveFlightProfile, type FlightProfilePrefs } from "./prefs";
import { positionAlong, projectOnRoute } from "./spacesProfile";
import { windowOptionsFor } from "./flightProfileView";
import { decodeZmin, loadLogForm, migrateZmin, parseZmin, saveLogForm, vpKey, zminKey } from "./logModel";

import { deleteOverlay, loadOverlays, readOverlayFile, saveOverlay, type Overlay } from "./overlays";
import { DeviceGpsSource, RouteFlightSource, SimulatedSource, type PositionSource } from "./positionSource";
import { ChronoSheet } from "./ChronoSheet";
import { loadHintSeen, loadMapLight, saveHintSeen, saveMapLight, type DetailLevel, type MapArea } from "./declutter";
import { MapHint } from "./MapHint";
import { SetGroup, SetRow } from "./SettingRows";
import { InstallSteps } from "./InstallScreen";
import { installDevice, installableDevice } from "./install";
import { askPosition, geoWorked, saveGeoWorked, useGeoPermission, waitForTap } from "./geoPermission";
import { DirectSheet, NavScreen, PointSheet } from "./NavScreen";
import { SAME_PLACE_M, SNAP_PIXELS, isInRoute, snapTap, type SnapCandidate } from "./routeSnap";
import { WindsTab } from "./WxScreen";
import { NotamTab, notamAge } from "./NotamTab";
import { ConfirmButton } from "./ui/ConfirmButton";
import { deleteNotams, icaoAt, loadNotams, mergeNotams, notamsAtAirfield, notamsForFlight, parseNotams, saveNotams, type NotamSet } from "./notam";
import { buildSet, manualOf, mergeParts, notamCoverage, useNotamRelay } from "./notamSofia";
import { FieldWeather, RouteWxTab, StationsTab, WxImport, type WxCommon } from "./WxTabs";
import { wxStart } from "./wxRoute";
import { localTime } from "./wxFormat";
import { deleteWx, importWxFiles, loadWx, saveWx, type WxSet } from "./wxData";
import { onlyNewer, useWeatherRelay } from "./wxRelay";
import { fetchWindsMany, loadWindCache, windKey } from "./windClient";
import { DeviceBarometer, SimulatedBarometer, type PressureSource } from "./pressureSource";
import { loadAltitude, loadBarSet, saveBarSet, loadGpsAltitudeRef, loadPerf, savePerf, loadUnitPrefs, loadVisibleGroups, saveVisibleGroups, saveAltitude, saveGpsAltitudeRef, saveUnitPrefs, loadFiguresColor, saveFiguresColor, loadTheme, saveTheme, type GpsAltitudeRef } from "./prefs";

type Screen = "map" | "nav" | "aircraft" | "wx" | "docs" | "traces" | "data" | "settings" | "soon";

const NAV_TABS: Key[] = ["nav.tabRoutes", "nav.log", "nav.fuel", "nav.spaces", "wx.notam"];
const AIRCRAFT_TABS: Key[] = ["ac.tabSheet", "nav.wb"];
const SETTINGS_TABS: Key[] = ["set.tabDisplay", "set.tabUnits", "set.tabLinks", "set.tabBackup"];
const SCREEN_TITLE: Record<string, Key> = { nav: "tb.route", aircraft: "tb.aircraft", wx: "tb.weather", traces: "fb.title", data: "tb.data", docs: "tb.docs", settings: "set.title" };
const WX_TABS: Key[] = ["wx.route", "wx.winds", "wx.stations"];
const DOCS_TABS: Key[] = ["docs.documents"];
/** Bouton VAC d'un terrain sans carte sur l'appareil. */
const VAC_STATE = { yes: "download", no: "none", unknown: "search" } as const;
/** Icône de chaque onglet (icône au-dessus du texte). Une icône = un sens : « route » = la route, etc. */
const TAB_ICON: Partial<Record<Key, IconName>> = {
  "nav.tabRoutes": "route", "nav.log": "clipboard-list", "nav.spaces": "layers", "wx.notam": "scroll-text",
  "ac.tabSheet": "id-card", "nav.wb": "scale", "nav.fuel": "fuel",
  "wx.route": "route", "wx.winds": "wind", "wx.stations": "search",
  "docs.documents": "file-text",
  "set.tabDisplay": "sun-moon", "set.tabUnits": "ruler", "set.tabLinks": "radio", "set.tabBackup": "file-down",
};

/** Une ligne de réglage par information : libellé + choix d'unité. */
const UNIT_ROWS: { field: keyof UnitPrefs; label: Key }[] = [
  { field: "groundSpeed", label: "unit.groundSpeed" },
  { field: "altitude", label: "unit.altitude" },
  { field: "distance", label: "unit.distance" },
  { field: "verticalSpeed", label: "unit.verticalSpeed" },
  { field: "pressure", label: "unit.pressure" },
  { field: "track", label: "unit.track" },
  { field: "bearing", label: "unit.bearing" },
];

const UNIT_LABELS: Record<string, string> = Object.fromEntries(
  [SPEED_UNITS, ALTITUDE_UNITS, DISTANCE_UNITS, VERTICAL_SPEED_UNITS, PRESSURE_UNITS].flatMap((tbl) =>
    Object.entries(tbl).map(([k, v]) => [k, v.label]),
  ),
);

/** Nom court d'un espace pour le bandeau : « ZR LFR 55 », « TMA LYON 4 » (le type n'est répété que s'il n'est pas déjà dans le nom). */
const ASP_SHORT: Record<string, string> = { "Zone réglementée": "ZR", "Zone dangereuse": "ZD", "Zone interdite": "ZI" };
function aspLabel(a: { name: string; typeLabel: string }): string {
  const ty = ASP_SHORT[a.typeLabel] ?? a.typeLabel;
  return a.name.toUpperCase().includes(ty.toUpperCase()) ? a.name : `${ty} ${a.name}`;
}

/** `?sim` ou `?sim=loss` dans l'adresse : simulateur de position (démonstration). */
/** Phrase d'alerte trafic : « Trafic FGABC 0.8 NM, 12 h, +200 ft ». */
function trafficText(x: { label: string; distanceM: number; bearing: number; relAltM: number | null }, track: number | null, prefs: UnitPrefs, lead: string): string {
  const rel = track === null ? null : (((x.bearing - track) % 360) + 360) % 360;
  const clock = rel === null ? "" : `, ${Math.round(rel / 30) || 12} h`;
  const alt = x.relAltM === null ? "" : `, ${x.relAltM >= 0 ? "+" : "−"}${Math.round(Math.abs(x.relAltM) / 0.3048 / 100) * 100} ft`;
  return `${lead} ${x.label} ${formatQuantity("distance", prefs, x.distanceM)} ${unitLabel("distance", prefs)}${clock}${alt}`;
}

function simMode(): null | "sim" | "loss" {
  const v = new URLSearchParams(location.search).get("sim");
  return v === null ? null : v === "loss" ? "loss" : "sim";
}

/** Écran large (ordinateur, tablette en paysage) : carte et panneau de route côte à côte. */
function useWide(): boolean {
  const query = "(min-width: 1100px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const onChange = () => setWide(m.matches);
    m.addEventListener("change", onChange);
    return () => m.removeEventListener("change", onChange);
  }, []);
  return wide;
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const onChange = () => setOn(m.matches);
    onChange();
    m.addEventListener("change", onChange);
    return () => m.removeEventListener("change", onChange);
  }, [query]);
  return on;
}
/** Téléphone en portrait (≤ 600 px) : les écrans rares passent derrière un bouton « Plus ». */
const PHONE = "(max-width: 600px)";
/** Téléphone couché : instruments en colonne à droite, bibliothèque et réglages dans « Plus ». Même condition que dans styles.css. */
/** Écran tactile : le mode d'emploi parle de doigts, sinon de souris. */
/** Où réautoriser la position, selon l'appareil. */
const GPS_HELP: readonly Key[] = (() => {
  const d = installDevice(navigator.userAgent, navigator.maxTouchPoints);
  return d === "ios" ? ["gps.ios1", "gps.ios2", "gps.ios3"] : d === "android" ? ["gps.and1", "gps.and2", "gps.and3"] : ["gps.pc1", "gps.pc2"];
})();
/** Téléphone ou tablette où l'app n'est pas encore installée. */
const INSTALL_DEVICE = installableDevice();
const COARSE = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
/** Durée d'affichage des boutons de la carte après un appui. */
const MAP_UI_MS = 6000;
const LANDSCAPE = "(orientation: landscape) and (min-width: 601px) and (max-width: 1000px) and (max-height: 500px)";

export function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const wide = useWide();
  const phone = useMedia(PHONE);
  const landscape = useMedia(LANDSCAPE);
  /** Les huit boutons ne tiennent pas (tablette en portrait, téléphone couché) : bibliothèque et réglages dans « Plus ». */
  const narrow = useMedia("(min-width: 601px) and (max-width: 1020px)");
  const [moreOpen, setMoreOpen] = useState(false);
  // L'avertissement est redemandé à chaque lancement, sauf si l'utilisateur a choisi « Ne plus afficher » (réversible dans Réglages › Affichage).
  const [warningHidden, setWarningHiddenState] = useState(loadWarningHidden);
  const setWarningHidden = (v: boolean) => { setWarningHiddenState(v); saveWarningHidden(v); };
  const [accepted, setAccepted] = useState(warningHidden);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [screen, setScreen] = useState<Screen>("map");
  const [barSet, setBarSet] = useState<BarSet>(loadBarSet);
  /** Glissement en cours sur le bandeau ; `swiped` avale le clic qui suit, pour ne pas ouvrir les réglages d'une case. */
  const barDrag = useRef<{ x: number; y: number } | null>(null);
  const barSwiped = useRef(false);
  const [soonTitle, setSoonTitle] = useState<Key>("soon");
  const [tab, setTab] = useState(0);
  // Mode simulation : jamais mémorisé pour ne pas rester actif lors d'un vrai vol.
  const [sim, setSim] = useState<null | "sim" | "loss">(simMode);
  const [simSpeed, setSimSpeed] = useState(1);
  const simSpeedRef = useRef(1);
  simSpeedRef.current = simSpeed;
  const [drawer, setDrawer] = useState(false);
  /** Bandeau « Annuler » après une suppression (6 s). */
  const [undo, setUndo] = useState<{ text: string; restore: () => void } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offerUndo = (text: string, restore: () => void) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ text, restore });
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
  };
  const [routeView, setRouteView] = useState<"list" | "detail">("list");
  /** Écran Avion : la liste d'abord ; Fiche et Centrage n'existent qu'une fois un avion ouvert. */
  const [acView, setAcView] = useState<"list" | "detail">("list");
  /** Chaque changement d'écran ou d'onglet repart du haut de la page. */
  const screenRef = useRef<HTMLElement>(null);
  useEffect(() => { if (screenRef.current) screenRef.current.scrollTop = 0; }, [screen, tab, routeView, acView]);
  const [ceiling, setCeiling] = useState<number>(CEILING_FILTER.defaultFL);
  const [prefs, setPrefs] = useState<UnitPrefs>(loadUnitPrefs);
  const [gpsAltRef, setGpsAltRef] = useState<GpsAltitudeRef>(loadGpsAltitudeRef);
  const [altMem] = useState(() => loadAltitude(Date.now()));
  const [altSettings, setAltSettings] = useState<AltitudeSettings>(altMem.settings);
  const qnhSetAt = useRef(altMem.qnhSetAtMs);
  const offsetSetAt = useRef(altMem.offsetSetAtMs);
  const [qnhExpired, setQnhExpired] = useState(altMem.qnhExpired);
  const [cellSheet, setCellSheet] = useState<CellId | null>(null);
  const [figuresColor, setFiguresColor] = useState(loadFiguresColor);
  // Routes : mémorisées sur l'appareil ; une route active, un point visé (Direct), un mode tracé.
  const [routes, setRoutes] = useState<RouteRecord[]>([]);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(loadActiveRouteId);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [directOpen, setDirectOpen] = useState(false);
  const [perf, setPerf] = useState(loadPerf);
  const [routeImportError, setRouteImportError] = useState<string | null>(null);
  const [fit, setFit] = useState({ nonce: 0, force: false });
  // Données aéronautiques importées (openAIP) et leur affichage.
  /** Un élément par jeu et par pays ; tout le reste de l'app voit les pays réunis. */
  const [aero, setAero] = useState<readonly CountryPart<Dataset>[]>([]);
  const [merge] = useState(() => ({ asp: memoParts(mergeAirspaces), apt: memoParts(mergeAirfields), nav: memoParts(mergeNav), act: memoParts(mergeActivities), spots: memoParts(mergeSpots), navGeo: memoParts(navPartsToGeoJSON) }));
  const aspSet = merge.asp(pickParts(aero, "airspaces"));
  const aptSet = merge.apt(pickParts(aero, "airfields"));
  const navSet = merge.nav(pickParts(aero, "navdata"));
  const actSet = merge.act(pickParts(aero, "activities"));
  const spotSet = merge.spots(pickParts(aero, "spots"));
  const keepAero = async (d: Dataset, country: string) => {
    await saveDataset(d, country).catch(() => undefined);
    setAero((all) => putPart(all, country, d));
  };
  const [aeroBusy, setAeroBusy] = useState(false);
  const [aeroProblems, setAeroProblems] = useState<string[]>([]);
  const [visibleGroups, setVisibleGroups] = useState<string[]>(loadVisibleGroups);
  const [showAsp, setShowAsp] = useState(true);
  const [showApt, setShowApt] = useState(true);
  const [showNav, setShowNav] = useState(true);
  const [adhoc, setAdhoc] = useState<{ name: string; position: LatLon } | null>(null);
  const aeroInput = useRef<HTMLInputElement>(null);
  // Météo : prévisions de vent (réseau pour les charger, cache sur l'appareil pour l'ensuite).
  const [notamSet, setNotamSet] = useState<NotamSet | null>(null);
  const [notamReady, setNotamReady] = useState(false);
  const notamRef = useRef<NotamSet | null>(null);
  const putNotams = async (next: NotamSet | null) => {
    notamRef.current = next;
    setNotamSet(next);
    await (next ? saveNotams(next) : deleteNotams()).catch(() => undefined);
  };
  useEffect(() => {
    try { localStorage.removeItem("lim.notam.apiKey"); } catch { /* ancienne clé, plus utilisée */ }
    loadNotams().then((x) => { notamRef.current = x; setNotamSet(x); }).catch(() => undefined).finally(() => setNotamReady(true));
  }, []);
  const notamRelay = useNotamRelay(notamSet, notamReady, (parts) => putNotams(mergeParts(notamRef.current, parts, Date.now())));
  const [windForecasts, setWindForecasts] = useState<Map<string, WindForecast>>(new Map());
  const [windBusy, setWindBusy] = useState(false);
  const [wxParts, setWxParts] = useState<readonly CountryPart<WxSet>[]>([]);
  const [wxProblems, setWxProblems] = useState<string[]>([]);
  const [wxBusy, setWxBusy] = useState(false);
  const [radar, setRadar] = useState<{ time: number; template: string } | null>(null);
  const [radarError, setRadarError] = useState<string | null>(null);
  const [windError, setWindError] = useState<string | null>(null);
  // Baromètre de l'appareil (coque Android) : mesures brutes filtrées, relues chaque seconde pour l'affichage.
  const baroFilter = useRef(new PressureFilter(1.0));
  const [baroAvailable, setBaroAvailable] = useState(false);
  const [baroLast, setBaroLast] = useState<{ pressure: Pascals; ageMs: number } | null>(null);

  const [fix, setFix] = useState<GpsFix | null>(null);
  const fixRef = useRef<GpsFix | null>(null);
  fixRef.current = fix;
  const link = useLink(() => fixRef.current?.position ?? null, (f) => { setFix(f); setGpsError(null); });
  const extOwn = link.config.enabled && link.config.useOwnship;
  const [now, setNow] = useState(() => Date.now());
  const wxClock = Math.floor(now / 60_000) * 60_000;
  const metarSet = useMemo(() => mergeMetars(wxParts), [wxParts]);
  const tafSet = useMemo(() => mergeTafs(wxParts, wxClock), [wxParts, wxClock]);
  const sigmetSet = useMemo(() => newestSigmets(wxParts), [wxParts]);
  const [gpsError, setGpsError] = useState<string | null>(null);
  /** Position refusée au site : le GPS ne repart qu'en étant relancé (`gpsTry`). */
  const [gpsDenied, setGpsDenied] = useState(false);
  const [gpsTry, setGpsTry] = useState(0);
  const [gpsHelp, setGpsHelp] = useState(false);
  const geo = useGeoPermission();
  const restartGps = () => { setGpsDenied(false); setGpsError(null); setGpsHelp(false); setGpsTry((n) => n + 1); };
  const gpsWait = waitForTap(geo, geoWorked(), gpsTry > 0);
  /** L'appel part de l'appui même, sans rien avant : c'est ce qui fait sortir la fenêtre du téléphone. Sans réponse, l'aide s'affiche. */
  const activateGps = () => {
    const mute = setTimeout(() => setGpsHelp(true), 10_000);
    void askPosition().then((ok) => {
      clearTimeout(mute);
      if (ok) { saveGeoWorked(true); restartGps(); } else { saveGeoWorked(false); setGpsDenied(true); setGpsHelp(true); }
    });
  };
  useEffect(() => { if (geo.state === "granted" && gpsDenied) restartGps(); }, [geo]); // une seule relance par changement ou retour dans l'app
  const [geoid, setGeoid] = useState<Geoid | null>(null);
  const [follow, setFollow] = useState(true);
  const [orientation, setOrientation] = useState<Orientation>("north");
  /** Carte allégée vue de loin, et ce que la carte montre en ce moment. */
  const [mapLight, setMapLightState] = useState(loadMapLight);
  const setMapLight = (on: boolean) => { setMapLightState(on); saveMapLight(on); };
  const [mapView, setMapView] = useState<{ level: DetailLevel; area: MapArea } | null>(null);
  /** Boutons de la carte : cachés, un appui les montre quelques secondes (`n` relance le délai à chaque appui sur l'un d'eux). */
  const [mapUi, setMapUi] = useState({ on: false, n: 0 });
  useEffect(() => {
    if (!mapUi.on) return;
    const id = window.setTimeout(() => setMapUi({ on: false, n: 0 }), MAP_UI_MS);
    return () => window.clearTimeout(id);
  }, [mapUi]);
  const [mapHint, setMapHint] = useState(() => !loadHintSeen());
  // On trace sur une carte immobile : le doigt la déplace, l'appui ajoute un point.
  useEffect(() => { if (editMode) setFollow(false); }, [editMode]);
  /** Petit message bref au milieu de la carte (« Zoom avant », « Chiffres 2/2 »). */
  const [mapSay, setMapSay] = useState<{ text: string; n: number } | null>(null);
  const sayOnMap = (text: string) => setMapSay((s) => ({ text, n: (s?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!mapSay) return;
    const id = window.setTimeout(() => setMapSay(null), 900);
    return () => window.clearTimeout(id);
  }, [mapSay]);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [overlayError, setOverlayError] = useState<string | null>(null);
  const [details, setDetails] = useState<TappedFeature[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const chartInput = useRef<HTMLInputElement>(null);
  const [lostCharts, setLostCharts] = useState<ChartRecord[]>([]);
  const [charts, setCharts] = useState<ChartRecord[]>([]);
  const [chartBusy, setChartBusy] = useState<string | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [chartNotice, setChartNotice] = useState(false);

  const setUnit = <K extends keyof UnitPrefs>(field: K, value: UnitPrefs[K]) => {
    const next = { ...prefs, [field]: value };
    setPrefs(next);
    saveUnitPrefs(next);
  };
  // Page Route en plein écran, sauf l'onglet Espaces et la page d'une route : carte et panneau côte à côte (ordinateur) ou l'un sur l'autre
  // (téléphone), pour poser les points en voyant la carte. La carte quitte alors l'avion pour montrer la route ; le suivi revient en sortant.
  const spacesSplit = screen === "nav" && tab === 3;
  const routeSplit = screen === "nav" && tab === 0 && routeView === "detail";
  const anySplit = spacesSplit || routeSplit;
  /** Panneau réduit à sa ligne de titre : la carte prend presque tout l'écran (tracé). */
  const [panelFold, setPanelFold] = useState(false);
  useEffect(() => {
    if (!anySplit) setPanelFold(false);
    if (!anySplit && screen !== "map") setEditMode(false); // le tracé ne survit pas à la sortie de la page de la route
  }, [anySplit, screen]);
  const followBefore = useRef<boolean | null>(null);
  useEffect(() => {
    if (anySplit) {
      followBefore.current = follow;
      setFollow(false);
      const id = window.setTimeout(() => setFit((f) => ({ nonce: f.nonce + 1, force: true })), 80);
      return () => window.clearTimeout(id);
    }
    if (followBefore.current !== null) { setFollow(followBefore.current); followBefore.current = null; }
  }, [anySplit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Clavier (ordinateur) : Échap ferme les fiches, le tiroir et le mode tracé.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setChronoOpen(false);
      setCellSheet(null);
      setDetails(null);
      setDirectOpen(false);
      setSelectedPoint(null);
      setAdInfo(null);
      setDrawer(false);
      setEditMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** Aperçu : route qu'on regarde ou prépare sans la suivre (jamais enregistré comme actif). */
  const [previewRouteId, setPreviewRouteId] = useState<string | null>(null);
  const [replaceAsk, setReplaceAsk] = useState<string | null>(null);
  const [chipOpen, setChipOpen] = useState(false);
  /** Route active : la seule qui pilote le guidage (point visé, avance automatique). */
  const activeRoute = routes.find((r) => r.id === activeRouteId) ?? null;
  const previewRoute = previewRouteId !== null ? (routes.find((r) => r.id === previewRouteId) ?? null) : null;
  /** Route affichée : aperçu s'il y en a un, sinon la route active. C'est elle que l'écran Route, le Log, les NOTAM, la météo, le dossier et le tracé (✎) modifient ou lisent. */
  const route = previewRoute ?? activeRoute;
  const isPreview = previewRoute !== null && previewRoute.id !== activeRouteId;
  const uid = () => crypto.randomUUID();
  const putRoute = (next: RouteRecord) => {
    setRoutes((prev) => (prev.some((r) => r.id === next.id) ? prev.map((r) => (r.id === next.id ? next : r)) : [...prev, next]));
    void saveRoute(next).catch(() => undefined);
  };
  /** Ouvre une route en aperçu : ne change ni la route active, ni le point visé, ni le suivi GPS. */
  const openRoute = (id: string | null) => {
    setPreviewRouteId(id);
    setSelectedPoint(null);
  };
  /** Rend une route active : le guidage vise son premier point, la carte se recentre, et on peut annuler pendant 6 s. */
  const activate = (id: string) => {
    const r = routes.find((x) => x.id === id);
    if (!r) return;
    const prev = { id: activeRouteId, target: targetIndex, adhoc };
    setActiveRouteId(id);
    saveActiveRouteId(id);
    setPreviewRouteId(null);
    setTargetIndex(r.points.length > 0 ? 0 : null);
    setAdhoc(null);
    setSelectedPoint(null);
    setFollow(false);
    setFit((f) => ({ nonce: f.nonce + 1, force: true }));
    offerUndo(`${t(lang, "route.activated")} : ${r.name}`, () => {
      setActiveRouteId(prev.id);
      saveActiveRouteId(prev.id);
      setTargetIndex(prev.target);
      setAdhoc(prev.adhoc);
    });
  };
  /** Activation demandée par l'utilisateur : en vol, remplacer une autre route active demande une confirmation. */
  const requestActivate = (id: string) => {
    if (id === activeRouteId || (routes.find((r) => r.id === id)?.points.length ?? 0) < MIN_ROUTE_POINTS) return;
    if (activeRouteId !== null && inFlight) setReplaceAsk(id);
    else activate(id);
  };
  const deactivate = () => {
    const prev = { id: activeRouteId, target: targetIndex, adhoc };
    if (prev.id === null) return;
    setActiveRouteId(null);
    saveActiveRouteId(null);
    setTargetIndex(null);
    setAdhoc(null);
    offerUndo(t(lang, "route.deactivated"), () => {
      setActiveRouteId(prev.id);
      saveActiveRouteId(prev.id);
      setTargetIndex(prev.target);
      setAdhoc(prev.adhoc);
    });
  };
  /** Nouvelle route : créée et ouverte en aperçu, jamais activée d'office. */
  const createRoute = () => {
    const r = newRoute(uid(), `${t(lang, "nav.new")} ${routes.length + 1}`, Date.now());
    putRoute(r);
    openRoute(r.id);
    return r;
  };
  const duplicateRoute = (id: string) => {
    const r = routes.find((x) => x.id === id);
    if (!r) return;
    const copy = { ...r, id: uid(), name: `${t(lang, "route.copyOf")} ${r.name}`, updatedAt: Date.now() };
    putRoute(copy);
    openRoute(copy.id);
    setRouteView("detail");
  };
  const reverseRouteById = (id: string) => {
    const r = routes.find((x) => x.id === id);
    if (!r) return;
    putRoute(reverseRoute(r, Date.now()));
    if (id === activeRouteId) setTargetIndex(r.points.length > 0 ? 0 : null);
  };
  /** Points auxquels le tracé s'accroche : points déjà dans la route, terrains, balises, points de report. */
  const snapCandidates = useMemo<SnapCandidate[]>(() => {
    const out: SnapCandidate[] = [];
    for (const a of aptSet?.items ?? []) out.push({ name: a.icao ?? a.name, lat: a.position.lat, lon: a.position.lon, kind: "airfield" });
    for (const v of navSet?.navaids ?? []) out.push({ name: v.ident || v.name, lat: v.lat, lon: v.lon, kind: "navaid" });
    for (const r of navSet?.reporting ?? []) out.push({ name: r.name, lat: r.lat, lon: r.lon, kind: "report" });
    return out;
  }, [aptSet, navSet]);
  /** Appui sur un lieu déjà dans la route : on demande s'il est aussi le point d'arrivée (retour au point de départ, tour de piste…). */
  const [dupPrompt, setDupPrompt] = useState<{ name: string; lat: number; lon: number } | null>(null);
  const onMapTap = (lat: number, lon: number, mpp: number, placeName: string | null) => {
    const r = route ?? createRoute();
    const here = { lat, lon };
    const radius = SNAP_PIXELS * mpp;
    const own: SnapCandidate[] = r.points.map((pt) => ({ name: pt.name, lat: pt.position.lat, lon: pt.position.lon, kind: "point" }));
    const snap = snapTap(here, radius, [...own, ...snapCandidates]);
    const la = snap?.lat ?? lat, lo = snap?.lon ?? lon;
    if (snap && (snap.kind === "point" || isInRoute(la, lo, r.points))) {
      setDupPrompt({ name: snap.name, lat: la, lon: lo });
      return;
    }
    let next = addPoint(r, la, lo, uid(), Date.now());
    const label = snap?.name ?? placeName; // terrain, balise ou report accroché, sinon nom de la ville ou du village sous le doigt
    if (label) next = renamePoint(next, next.points.length - 1, label, Date.now());
    putRoute(next);
    if (!isPreview && route?.id === activeRouteId && targetIndex === null) setTargetIndex(0);
  };
  /** Fin du déplacement d'un point : aimantation sur un terrain, une balise, un report ou un autre point de la route ; un nom automatique (WPTnn) devient celui du lieu. */
  const onPointMove = (i: number, lat: number, lon: number, mpp: number, placeName: string | null) => {
    if (!route) return;
    const others: SnapCandidate[] = route.points.flatMap((pt, k) => (k === i ? [] : [{ name: pt.name, lat: pt.position.lat, lon: pt.position.lon, kind: "point" as const }]));
    const snap = snapTap({ lat, lon }, SNAP_PIXELS * mpp, [...others, ...snapCandidates]);
    const now = Date.now();
    let next = movePoint(route, i, snap?.lat ?? lat, snap?.lon ?? lon, now);
    const label = snap && snap.kind !== "point" ? snap.name : snap ? null : placeName;
    if (label && /^WPT\d+$/i.test(route.points[i]?.name ?? "")) next = renamePoint(next, i, label, now);
    putRoute(next);
  };
  const confirmDup = () => {
    if (!dupPrompt || !route) return setDupPrompt(null);
    let next = addPoint(route, dupPrompt.lat, dupPrompt.lon, uid(), Date.now());
    next = renamePoint(next, next.points.length - 1, dupPrompt.name, Date.now());
    putRoute(next);
    setDupPrompt(null);
  };
  const importRouteFile = async (file: File) => {
    setRouteImportError(null);
    try {
      const rf = importRoute(file.name, await file.text());
      const r = fromRouteFile(rf, uid, Date.now());
      putRoute(r);
      openRoute(r.id);
      setRouteView("detail");
    } catch (e) {
      setRouteImportError(`${file.name} : ${e instanceof FormatError || e instanceof Error ? e.message : String(e)}`);
    }
  };
  /** Supprime une route (l'écran Route demande une confirmation pour la route active) ; annulable pendant 6 s. */
  const removeRoute = (id: string) => {
    const rec = routes.find((r) => r.id === id);
    if (!rec) return;
    const wasActive = id === activeRouteId;
    const prevTarget = targetIndex;
    void deleteRoute(id);
    setRoutes((prev) => prev.filter((r) => r.id !== id));
    if (wasActive) {
      setActiveRouteId(null);
      saveActiveRouteId(null);
      setTargetIndex(null);
      setAdhoc(null);
    }
    if (previewRouteId === id) setPreviewRouteId(null);
    setSelectedPoint(null);
    offerUndo(`${t(lang, "route.deleted")} : ${rec.name}`, () => {
      putRoute(rec);
      if (wasActive) {
        setActiveRouteId(id);
        saveActiveRouteId(id);
        setTargetIndex(prevTarget);
      }
    });
  };
  const loadWinds = async (points: LatLon[]) => {
    setWindBusy(true);
    setWindError(null);
    try {
      const results = await fetchWindsMany(points, true);
      setWindForecasts((prev) => {
        const next = new Map(prev);
        for (const f of results) next.set(windKey(f.lat, f.lon), f);
        return next;
      });
    } catch (e) {
      setWindError(e instanceof Error ? e.message : String(e));
    }
    setWindBusy(false);
  };
  /** Radar de pluie : image la plus récente (RainViewer, tuiles distantes). Nécessite le réseau ; ne sert qu'à préparer le vol. */
  const toggleRadar = async () => {
    if (radar) {
      setRadar(null);
      return;
    }
    setRadarError(null);
    try {
      const res = await fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = (await res.json()) as { host?: string; radar?: { past?: { time?: number; path?: string }[] } };
      const last = j.radar?.past?.[j.radar.past.length - 1];
      if (!j.host || !last?.path || typeof last.time !== "number") throw new Error("réponse inattendue");
      setRadar({ time: last.time * 1000, template: `${j.host}${last.path}/256/{z}/{x}/{y}/2/1_1.png` });
    } catch (e) {
      setRadarError(e instanceof Error ? e.message : String(e));
    }
  };
  const storeWx = async (sets: readonly WxSet[], country: string) => {
    for (const d of sets) {
      await saveWx(d, country).catch(() => undefined);
      setWxParts((all) => putPart(all, country, d));
    }
  };
  /** Météo reçue toute seule (relais ou paquet de données) : ne remplace jamais une météo plus récente du même pays. */
  const storeNewerWx = async (sets: readonly WxSet[], country: string) =>
    storeWx(onlyNewer(sets, (await loadWx().catch(() => [])).filter((x) => x.country === country).map((x) => x.data)), country);
  const importWx = async (files: File[]) => {
    setWxBusy(true);
    const out = await importWxFiles(files);
    await storeWx(out.sets, BASE_COUNTRY);
    setWxProblems(out.problems);
    setWxBusy(false);
  };
  const applyRouteWinds = (estimates: LegWindEstimate[]) => {
    if (!route) return;
    let next = route;
    for (const e of estimates) {
      if (e.wind) next = setLegWind(next, e.leg, { directionDeg: e.wind.direction, speedMps: e.wind.speed }, Date.now());
    }
    putRoute(next);
  };
  /** Vent de chaque branche d'après les prévisions météo (réseau requis) à l'altitude de croisière et à l'heure de décollage estimée. Rend un message d'erreur ou null. */
  const [autoWindBusy, setAutoWindBusy] = useState(false);
  const autoWinds = async (altM: number, departureMs: number): Promise<string | null> => {
    if (!route || route.points.length < 2) return t(lang, "nav.aw.needPoints");
    const tas = ac.active?.tasMps ?? perf.tasMps;
    if (tas === null || tas === undefined) return t(lang, "nav.aw.needTas");
    setAutoWindBusy(true);
    try {
      const fcs = await fetchWindsMany(route.points.map((pt) => pt.position));
      setWindForecasts((prev) => {
        const next = new Map(prev);
        for (const f of fcs) next.set(windKey(f.lat, f.lon), f);
        return next;
      });
      const pts = route.points.map((pt) => (pt.altitude === null ? { ...pt, altitude: meters(altM) } : pt));
      const est = legWindsFromForecasts(pts, fcs, departureMs, tas as never);
      applyRouteWinds(est);
      return est.some((e) => !e.wind) ? t(lang, "nav.aw.partial") : null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    } finally {
      setAutoWindBusy(false);
    }
  };
  /** NOTAM ajoutés à la main (secours) ; les NOTAMC / NOTAMR retirent les NOTAM visés. */
  const importNotamText = async (text: string): Promise<string | null> => {
    const parsed = parseNotams(text);
    if (parsed.length === 0) return t(lang, "notam.unreadable");
    const have = notamRef.current;
    await putNotams(buildSet(have?.parts ?? [], mergeNotams(manualOf(have), parsed), Date.now()));
    return null;
  };
  /** « Direct » sur un point de la route affichée : route active = point visé ; aperçu = direct libre vers ce point (la route suivie ne change pas). */
  const pickRoutePoint = (i: number) => {
    if (isPreview && route) {
      const pt = route.points[i];
      if (pt) setAdhoc({ name: pt.name, position: pt.position });
      return;
    }
    setAdhoc(null);
    setTargetIndex(i);
  };
  const pickActivePoint = (i: number) => {
    setAdhoc(null);
    setTargetIndex(i);
  };
  const pickAirfield = (a: Airfield) => setAdhoc({ name: a.icao ?? a.name, position: a.position });
  // Menu rond autour d'un terrain touché sur la carte.
  const [adMenu, setAdMenu] = useState<{ airfield: Airfield; x: number; y: number } | null>(null);
  const [adInfo, setAdInfo] = useState<{ airfield: Airfield; view: FieldView } | null>(null);
  /** Un seul panneau à la fois sur la carte : à appeler avant d'en ouvrir un autre. */
  const [chronoOpen, setChronoOpen] = useState(false);
  const closePanels = () => {
    setChronoOpen(false);
    setDrawer(false);
    setDirectOpen(false);
    setCellSheet(null);
    setDetails(null);
    setSelectedPoint(null);
    setAdInfo(null);
  };
  /** Appui hors d'un terrain : s'il ferme un menu, il ne fait que cela ; sinon il montre ou cache les boutons. */
  const onEmptyTap = () => {
    if (adMenu || chipOpen) return;
    setMapUi((u) => (u.on ? { on: false, n: 0 } : { on: true, n: 1 }));
  };
  const onAirfieldTap = (h: { id: string; x: number; y: number } | null) => {
    if (!h) return setAdMenu(null);
    const af = aptById.get(h.id);
    if (!af) return;
    setFollow(false); // la carte ne bouge plus : le menu reste accroché au terrain
    closePanels();
    // Le menu rond déborde de 88 px à gauche / droite et de 78 px en haut / bas : on le recentre pour qu'aucun bouton ne sorte de la carte.
    const box = document.querySelector(".stage")?.getBoundingClientRect();
    const mx = box ? Math.min(Math.max(h.x, 140), Math.max(140, box.width - 140)) : h.x;
    const my = box ? Math.min(Math.max(h.y, 120), Math.max(120, box.height - 120)) : h.y;
    setAdMenu({ airfield: af, x: mx, y: my });
  };
  const addAirfieldToRoute = (af: Airfield) => {
    const r = route ?? createRoute();
    const withPoint = addPoint(r, af.position.lat, af.position.lon, uid(), Date.now());
    putRoute(renamePoint(withPoint, withPoint.points.length - 1, af.icao ?? af.name, Date.now()));
    if (!isPreview && route?.id === activeRouteId && targetIndex === null) setTargetIndex(0);
  };
  /** Double-tap : les espaces et terrains sont remplacés par leur fiche complète. */
  const onDoubleTap = (found: TappedFeature[]) => {
    closePanels();
    // Espaces d'abord, du plafond le plus haut au plus bas ; le reste (terrains…) garde son ordre ensuite.
    const spaces = found.filter((f) => f.layerName === "asp" && aspById.has(String((f.properties as { id?: unknown }).id ?? "")));
    const sortedSpaces = sortAirspacesTopDown(spaces.map((f) => ({ f, ...aspById.get(String((f.properties as { id?: unknown }).id ?? ""))! }))).map((x) => x.f);
    const ordered = [...sortedSpaces, ...found.filter((f) => !sortedSpaces.includes(f))];
    setDetails(
      ordered.map((f) => {
        const id = String((f.properties as { id?: unknown }).id ?? "");
        if (f.layerName === "asp") {
          const a = aspById.get(id);
          if (a) return { layerName: "Espace aérien", properties: airspaceDetails(a, aspSet?.meta.exportedAtMs ?? null) };
        }
        if (f.layerName === "apt") {
          const a = aptById.get(id);
          if (a) return { layerName: "Terrain", properties: airfieldDetails(a, prefs, aptSet?.meta.exportedAtMs ?? null) };
        }
        return f;
      }),
    );
  };
  /** Fichiers choisis à la main ou reçus du paquet ; à la main, ils prennent la place des données de la France, comme avant. */
  const importAero = async (files: ArrayLike<File> | null, country: string = BASE_COUNTRY) => {
    if (!files) return;
    setAeroBusy(true);
    const out = await importAeroFiles(Array.from(files), Date.now());
    for (const d of out.datasets) await keepAero(d, country);
    setAeroProblems(out.problems);
    setAeroBusy(false);
    if (aeroInput.current) aeroInput.current.value = "";
  };
  /** Obstacles, points cotés, activités : un fichier, un jeu. */
  const importOne = async (files: ArrayLike<File>, country: string, parse: (raw: unknown, now: number) => OnaDataset | SpotDataset | ActivityDataset) => {
    for (const f of Array.from(files)) {
      try {
        const ds = parse(JSON.parse(await f.text()), Date.now());
        if (ds.items.length > 0) await keepAero(ds, country);
      } catch (e) {
        setAeroProblems((x) => [...x, `${f.name} : ${e instanceof Error ? e.message : String(e)}`]);
      }
    }
  };
  const importNav = async (files: ArrayLike<File>, country: string) => {
    const { dataset, problems } = await importNavFiles(Array.from(files), Date.now());
    if (dataset.navaids.length + dataset.reporting.length + dataset.obstacles.length > 0) await keepAero(dataset, country);
    if (problems.length > 0) setAeroProblems((x) => [...x, ...problems]);
  };
  /** Retire les données d'un pays, ou de tous. */
  const removeAero = (country: string | null) => {
    for (const x of aero) if (country === null || x.country === country) void deleteDataset(x.data.id, x.country);
    setAero((all) => all.filter((x) => country !== null && x.country !== country));
  };
  const removeCountry = (code: string) => {
    pack.removePackage(code);
    removeAero(code);
    if (code === BASE_COUNTRY) return; // sa météo se met à jour seule, même sans pays installé
    void deleteWx(code);
    setWxParts((all) => all.filter((x) => x.country !== code));
  };
  const toggleGroup = (g: string) => {
    const next = visibleGroups.includes(g) ? visibleGroups.filter((x) => x !== g) : [...visibleGroups, g];
    setVisibleGroups(next);
    saveVisibleGroups(next);
  };
  const changeAltitude = (next: AltitudeSettings, changed: { qnh?: boolean; offset?: boolean }) => {
    const now = Date.now();
    if (changed.qnh) {
      qnhSetAt.current = now;
      setQnhExpired(false);
    }
    if (changed.offset) offsetSetAt.current = now;
    setAltSettings(next);
    saveAltitude(next, qnhSetAt.current, offsetSetAt.current);
  };
  const openCell = (id: CellId) => {
    closePanels();
    setCellSheet(cellSheet === id ? null : id);
  };
  const chooseGpsAlt = (v: GpsAltitudeRef) => {
    setGpsAltRef(v);
    saveGpsAltitudeRef(v);
  };

  // Avant les effets de la carte, qui lit ses couleurs dans les jetons du thème.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme === "night" ? "dark" : "light";
    document.documentElement.lang = lang;
    document.documentElement.dataset.figures = figuresColor ? "color" : "mono";
  }, [theme, lang, figuresColor]);

  // Grille du géoïde EGM96 et couches importées : disponibles hors-ligne (cache du service worker, IndexedDB).
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/egm96.bin`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => setGeoid(new Geoid(b)))
      .catch(() => setGeoid(null));
    loadOverlays().then(setOverlays).catch(() => setOverlays([]));
    loadCharts().then((c) => { setCharts(c); setLostCharts([...getLostCharts()]); }).catch(() => setCharts([]));
    loadRoutes()
      .then((all) => {
        // Anciennes Z min rangées par numéro de branche : reprises avant que la route puisse être modifiée.
        const unit = unitLabel("altitude", loadUnitPrefs());
        for (const r of all) {
          const form = migrateZmin(loadLogForm(r.id), r.points.map((x) => x.id), unit);
          if (form) saveLogForm(r.id, form);
        }
        setRoutes(all);
      })
      .catch(() => setRoutes([]));
    loadWx().then((all) => setWxParts((cur) => fillParts(cur, all))).catch(() => undefined);
    loadWindCache().then((all) => setWindForecasts(new Map(all.map((f) => [windKey(f.lat, f.lon), f])))).catch(() => undefined);
    loadDatasets().then((all) => setAero((cur) => fillParts(cur, all))).catch(() => undefined);
  }, []);

  // Baromètre : démarre dès l'acceptation de l'avertissement ; absent dans un navigateur (sauf simulateur ?sim).
  useEffect(() => {
    if (!accepted) return;
    let cancelled = false;
    let source: PressureSource | null = null;
    void (async () => {
      const simOn = sim !== null;
      const available = simOn || (await DeviceBarometer.isAvailable());
      if (cancelled) return;
      setBaroAvailable(available);
      if (!available) return;
      source = simOn ? new SimulatedBarometer() : new DeviceBarometer();
      await source.start(
        (s) => void baroFilter.current.update(s.pressure, s.timeMs),
        () => setBaroAvailable(false),
      );
    })();
    const tick = setInterval(() => setBaroLast(baroFilter.current.last(Date.now())), 1000);
    return () => {
      cancelled = true;
      clearInterval(tick);
      void source?.stop();
    };
  }, [accepted, sim]);

  // Mode simulation : la route active, sous forme de chaîne stable, pour que le vol simulé la suive (et ne redémarre que si elle change).
  const simRouteKey = useMemo(() => (sim !== null && activeRoute && activeRoute.points.length >= 2 ? JSON.stringify(activeRoute.points.map((p) => p.position)) : ""), [sim, activeRoute]);

  // Source de position + écran toujours allumé + horloge pour détecter la perte de signal.
  useEffect(() => {
    if (!accepted) return;
    const mode = sim;
    // Position externe (récepteur, simulateur) : le GPS de l'appareil n'est pas lancé.
    const routePts = simRouteKey ? (JSON.parse(simRouteKey) as LatLon[]) : [];
    const source: PositionSource | null = extOwn || (mode === null && gpsWait)
      ? null
      : mode === null
        ? new DeviceGpsSource(gpsAltRef)
        : routePts.length >= 2
          ? new RouteFlightSource(routePts, () => simSpeedRef.current, mode === "loss")
          : new SimulatedSource(undefined, mode === "loss");
    let located = false;
    source?.start(
      (f) => {
        setFix(f);
        setGpsError(null);
        setGpsDenied(false);
        if (!located && mode === null) { located = true; saveGeoWorked(true); }
      },
      (m, denied) => { setGpsError(m); setGpsDenied(denied); },
    );
    const tick = setInterval(() => setNow(Date.now()), 1000);
    let lock: WakeLockSentinel | null = null;
    const requestLock = () => {
      navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => undefined);
    };
    requestLock();
    const onVisible = () => document.visibilityState === "visible" && requestLock();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      source?.stop();
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [accepted, gpsAltRef, extOwn, sim, simRouteKey, gpsTry, gpsWait]);

  const status = gpsStatus(fix, now);
  const targetPoint = adhoc ? { name: adhoc.name, position: adhoc.position } : activeRoute && targetIndex !== null ? (activeRoute.points[targetIndex] ?? null) : null;
  const fv = useMemo(() => (fix ? flightValues(fix, geoid, new Date(fix.timeMs)) : null), [fix, geoid]);
  const airspaceGeo = useMemo(() => (aspSet ? airspacesToGeoJSON(aspSet.items) : null), [aspSet]);
  const spotGeo = useMemo(() => (spotSet ? spotsToGeoJSON(spotSet) : null), [spotSet]);
  const actGeo = useMemo(() => (actSet ? activitiesToGeoJSON(actSet, aptSet?.items ?? []) : null), [actSet, aptSet]);
  const navGeo = merge.navGeo(aero.filter((x) => x.data.id === "navdata" || x.data.id === "obstacles"));
  const airfieldGeo = useMemo(() => (aptSet ? airfieldsToGeoJSON(aptSet.items) : null), [aptSet]);
  const aspById = useMemo(() => new Map((aspSet?.items ?? []).map((a) => [a.id, a])), [aspSet]);
  const aptById = useMemo(() => new Map((aptSet?.items ?? []).map((a) => [a.id, a])), [aptSet]);
  // Espaces pris en compte pour la liste des espaces traversés : ceux des groupes affichés.
  const ac = useAircraft();
  const trafficView = useMemo(
    () => (link.config.enabled ? link.decoder.table.snapshot(now, fix?.position ?? null) : []),
    [now, fix, link.config.enabled, link.decoder],
  );
  const linkStream = streamState(link.decoder.lastMsgMs, now);
  const trafficAlert = trafficView.find((x) => x.level >= 2 && !x.stale) ?? null;
  const docs = useDocs();
  const [vacMsg, setBanner] = useState<{ text: string; alert: boolean } | null>(null);
  /** Relu quand le menu d'un terrain s'ouvre : dit si une carte est publiée, au lieu d'annoncer « Aucune VAC » sans le savoir. */
  const [, setVacIndexRead] = useState(0);
  useEffect(() => {
    if (!adMenu?.airfield.icao) return;
    let alive = true;
    void loadVacIndex().then(() => { if (alive) setVacIndexRead((n) => n + 1); }).catch(() => undefined);
    return () => { alive = false; };
  }, [adMenu?.airfield.icao]);
  /** Télécharge les cartes publiées d'un terrain ; liste vide si rien n'est publié. */
  const downloadVacs = async (icao: string, onPercent: (text: string) => void) => {
    const es = vacsFor(await loadVacIndex(), icao);
    const plain = es.length === 0 ? plainFor(icao) : [];
    if (es.length === 0 && plain.length === 0 && indexMissing(icao)) throw new Error(T("ad.vacIndex"));
    const progress = (done: number, total: number) => onPercent(`${Math.floor((done / Math.max(1, total)) * 100)} %`);
    const ds = es.length > 0 ? await downloadVacPages(es, progress) : [];
    for (const e of plain) ds.push(await downloadPlain(e, progress));
    return ds;
  };
  const fetchVac = async (af: { icao?: string | null }) => {
    const icao = af.icao ?? "";
    try {
      setBanner({ text: `VAC ${icao} : 0 %`, alert: false });
      const ds = await downloadVacs(icao, (text) => setBanner({ text: `VAC ${icao} : ${text}`, alert: false }));
      if (ds.length === 0) { setBanner({ text: `VAC ${icao} : ${T("ad.vacNone")}`, alert: true }); open("docs"); return; }
      // la première carte (approche à vue, sinon atterrissage) s'affiche ; l'autre reste disponible dans le menu du terrain (appui sur VAC)
      ds.forEach((d, i) => docs.put({ ...d, show: i === 0 ? "on" : "off" }));
      const d = ds[0];
      setBanner({ text: `VAC ${icao} : ${d?.sourceDate ?? ""}${d?.georef ? "" : ` — ${T("ad.vacUncal")}`}${ds.length > 1 ? ` — ${ds.length} cartes` : ""}`, alert: false });
      const g = d?.georef;
      if (g) setDocFocus((f) => ({ nonce: (f?.nonce ?? 0) + 1, corners: imageCorners(g.georef, g.width, g.height) }));
    } catch (err) {
      setBanner({ text: `VAC ${icao} : ${err instanceof Error ? err.message : String(err)}`, alert: true });
    }
  };
  const [basePrefs, setBasePrefsState] = useState<BaseMapPrefs>(loadBasePrefs);
  const setBasePrefs = (p: BaseMapPrefs) => { setBasePrefsState(p); saveBasePrefs(p); };
  const mapApi = useRef<{ getBounds: () => { west: number; south: number; east: number; north: number } } | null>(null);
  /** Données extérieures (espaces, terrains, météo) : téléchargées et mises à jour toutes seules une fois le pays choisi. */
  const pack = usePackData(null, async (id, files, country) => {
    if (id === "navdata") await importNav(files, country);
    else if (id === "activities") await importOne(files, country, parseActivities);
    else if (id === "spots") await importOne(files, country, parseSpots);
    else if (id === "obstacles") await importOne(files, country, parseOna);
    else if (id === "aero" || id === "airspaces" || id === "airfields") await importAero(files, country);
    else if (id === "weather") await storeNewerWx((await importWxFiles(files)).sets, country);
  });
  /** Date de la météo du relais ou du paquet français pour un pays ; null s'il n'y figure pas (repère : Madrid pour l'Espagne). */
  const weatherAt = (country: string): number | null => {
    const base = wxParts.find((x) => x.country === BASE_COUNTRY && x.data.id === "metar")?.data;
    return base?.id === "metar" && (country === BASE_COUNTRY || (country === "es" && base.items.some((m) => m.station === "LEMD"))) ? base.meta.fetchedAtMs : null;
  };
  const relay = useWeatherRelay((sets) => storeNewerWx(sets, BASE_COUNTRY));
  /** Redessine une carte (VAC…) plus nette depuis son PDF quand on zoome ; null si le PDF n'est pas disponible. Une image par (carte, échelle), gardée pour la session. */
  const hiresCache = useRef(new Map<string, string>());
  const renderDocHires = async (id: string, scale: number): Promise<string | null> => {
    const d = docs.list.find((x) => x.id === id);
    const pdf = d?.georef?.pdf;
    if (!d || !pdf || !isPdf(d)) return null;
    const key = `${id}@${scale}`;
    const hit = hiresCache.current.get(key);
    if (hit) return hit;
    try {
      const r = await renderPdfRegion(d.data, pdf.page, pdf.frame, scale);
      const url = URL.createObjectURL(r.blob);
      hiresCache.current.set(key, url);
      return url;
    } catch {
      return null;
    }
  };
  const [openDocId, setOpenDocId] = useState<string | null>(null);
  const [docFocus, setDocFocus] = useState<{ nonce: number; corners: [number, number][] } | null>(null);
  const seenDocs = useRef(new Set<string>());
  /** Cartes calées visibles : « toujours », ou « à l'approche » = GPS à moins de 10 NM du centre de la carte (seuil jugé). */
  const docCharts = useMemo(() => {
    const out: { id: string; url: string; corners: ReturnType<typeof imageCorners>; auto: boolean; framePtW?: number }[] = [];
    for (const d of docs.list) {
      const g = d.georef;
      if (!g || d.show === "off") continue;
      const corners = imageCorners(g.georef, g.width, g.height);
      if (d.show === "auto") {
        if (!fix || status === "lost") continue;
        const c = pixelToLatLon(g.georef, g.width / 2, g.height / 2);
        if (distance(fix.position, c) > 10 * 1852) continue;
      }
      out.push({ id: d.id, url: blobUrl(g.image), corners, auto: d.show === "auto", ...(g.pdf ? { framePtW: g.pdf.frame[2] - g.pdf.frame[0] } : {}) });
    }
    return out;
  }, [docs.list, fix, status]);
  useEffect(() => {
    const now2 = new Set(docCharts.filter((c) => c.auto).map((c) => c.id));
    const fresh = docCharts.find((c) => c.auto && !seenDocs.current.has(c.id));
    seenDocs.current = now2;
    if (fresh && follow) setDocFocus((f) => ({ nonce: (f?.nonce ?? 0) + 1, corners: fresh.corners }));
  }, [docCharts, follow]);
  /** Lu par l'enregistreur au décollage : avion choisi, et route active avec son temps prévu (celui du log). */
  const flightContext = (): FlightContext => {
    const a = ac.active;
    const aircraft = a ? { id: a.id, name: a.name, registration: a.registration } : null;
    const simulated = extOwn ? link.decoder.ownFromSim : sim !== null;
    if (!activeRoute || activeRoute.points.length < 2) return { aircraft, plan: null, simulated };
    let vp = NaN;
    try { vp = Number(localStorage.getItem(vpKey(activeRoute.id))); } catch { /* stockage bloqué */ }
    const tas = vp > 0 ? vp : (a?.tasMps ?? perf.tasMps);
    const log = tas !== null ? computeNavLog(activeRoute, { tas: tas as never, fuelFlow: litersPerHour(0) }, toWindPlan(activeRoute), new Date(), null) : null;
    const points = activeRoute.points.map((x) => ({ name: x.name, lat: x.position.lat, lon: x.position.lon }));
    const distanceM = log ? (log.totals.distance as number) : activeRoute.points.slice(1).reduce((s, x, i) => s + (distance((activeRoute.points[i] as typeof x).position, x.position) as number), 0);
    return { aircraft, simulated, plan: { routeName: activeRoute.name, distanceM, seconds: log ? ((log.totals.timeWithWind ?? log.totals.timeNoWind) as number) : null, withWind: log !== null && log.totals.timeWithWind !== null && log.legs.every((l) => l.wind !== null), points } };
  };
  const recorder = useRecorder(fix, fv?.altitudeMsl ?? null, flightContext);
  /** Page « Mes vols » : liste ou identifiant du vol ouvert. */
  const [bookView, setBookView] = useState<string>("list");
  const bookFlight = screen === "traces" ? recorder.tracks.find((x) => x.id === bookView) ?? null : null;
  // Au moment où un décollage est détecté (et seulement alors), l'heure détectée remplace l'heure estimée de la route ; ensuite l'heure reste librement modifiable
  // (préparation d'un autre vol), et changer de route ne la réécrit pas.
  useEffect(() => {
    if (recorder.takeoffMs === null || Date.now() - recorder.takeoffMs > 12 * 3_600_000) return;
    if (activeRoute && activeRoute.departureMs !== recorder.takeoffMs) putRoute(setDepartureMs(activeRoute, recorder.takeoffMs, Date.now()));
  }, [recorder.takeoffMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sw, setSw] = useState<Stopwatch>(STOPWATCH_ZERO);
  const [cd, setCd] = useState<Countdown>({ durationMs: 0, endsAt: null, fired: false });
  const [cdFired, setCdFired] = useState(false);
  useEffect(() => {
    if (cdDue(cd, now)) {
      alarm();
      setCd({ ...cd, fired: true, endsAt: null });
      setCdFired(true);
      setTimeout(() => setCdFired(false), 30_000);
    }
  }, [now, cd]);
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const replayTrack = replay ? recorder.tracks.find((x) => x.id === replay.id) ?? null : null;
  useEffect(() => {
    if (!replay?.playing || !replayTrack) return;
    const first = (replayTrack.points[0] as TrackPoint).t, last = (replayTrack.points[replayTrack.points.length - 1] as TrackPoint).t;
    const id = setInterval(() => {
      setReplay((r) => {
        if (!r || !r.playing) return r;
        const n = advanceReplay(r.t, 200, r.speed, first, last);
        return { ...r, t: n.t, playing: !n.ended };
      });
    }, 200);
    return () => clearInterval(id);
  }, [replay?.playing, replayTrack]);
  const replayMap = useMemo(() => {
    if (!replay || !replayTrack || replayTrack.points.length < 2) return null;
    const step = Math.max(1, Math.floor(replayTrack.points.length / 2000));
    const line = replayTrack.points.filter((_, i) => i % step === 0).map((p) => [p.lon, p.lat] as [number, number]);
    const q = pointAt(replayTrack.points, replay.t);
    return { line, pos: q ? { lat: q.lat, lon: q.lon, trk: q.trk } : null, key: replay.id };
  }, [replay, replayTrack]);
  /** Quand l'avion actif change ou est modifié, sa vitesse propre et sa consommation alimentent le log de nav. */
  const pushAircraftPerf = (a: Aircraft | null) => {
    if (!a || (a.tasMps === null && a.fuelFlowLph === null)) return;
    const p2 = { tasMps: a.tasMps ?? perf.tasMps, fuelFlowLph: a.fuelFlowLph ?? perf.fuelFlowLph };
    setPerf(p2);
    savePerf(p2);
  };
  /** Vp modifiée sur le log (m/s), par route : gardée ici pour que log, Carburant et Centrage calculent le même trajet. */
  const [vpOver, setVpOverState] = useState<number | null>(null);
  useEffect(() => {
    if (!route) return setVpOverState(null);
    try { const v = Number(localStorage.getItem(vpKey(route.id))); setVpOverState(Number.isFinite(v) && v > 0 ? v : null); } catch { setVpOverState(null); }
  }, [route?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const setVpOver = (mps: number | null) => {
    setVpOverState(mps);
    if (!route) return;
    try { if (mps === null) localStorage.removeItem(vpKey(route.id)); else localStorage.setItem(vpKey(route.id), String(mps)); } catch { /* stockage bloqué */ }
  };
  /** UN SEUL log de nav : vitesse du log (Vp de la route, sinon avion) et consommation de l'avion. Tous les écrans le lisent. */
  const logTas = vpOver ?? ac.active?.tasMps ?? perf.tasMps;
  const logFlow = ac.active?.fuelFlowLph ?? null;
  const navLog = useMemo(
    () => (route && route.points.length >= 2 && logTas !== null
      ? computeNavLog(route, { tas: logTas as never, fuelFlow: litersPerHour(logFlow ?? 0) }, toWindPlan(route), new Date(now), route.departureMs)
      : null),
    [route, logTas, logFlow, now],
  );
  /** Branches pour l'heure de passage (météo) : temps avec vent si on l'a. null = vitesse propre inconnue. */
  const wxLegs = useMemo(
    () => (navLog ? navLog.legs.map((l) => ({ distance: l.distance as number, seconds: (l.timeWithWind ?? l.timeNoWind) as number })) : route && route.points.length < 2 ? [] : null),
    [navLog, route],
  );
  /** UNE SEULE fiche carburant (fuel.ts) : log, Carburant, Centrage et PDF n'en recalculent rien. */
  const fuelSheet = useMemo(() => computeFuelSheet({ log: navLog, aircraft: ac.active, loads: ac.loads, plan: ac.plan }), [navLog, ac.active, ac.loads, ac.plan]);
  const setOnboard = (liters: number) => {
    const st = ac.active?.stations.find((x) => x.kind === "fuel");
    if (ac.active && st) ac.setLoads(ac.active.id, { ...ac.loads, [st.id]: liters });
  };
  /** Fenêtre de vol (départ prévu, ou maintenant s'il est absent ou passé ; durée = distance / vitesse propre, sinon 3 h) pour filtrer les NOTAM. */
  const flightWindow = (r: RouteRecord | null, nowMs: number): { startMs: number; endMs: number } => {
    const { startMs } = wxStart(r?.departureMs ?? null, nowMs);
    const m = (r?.points ?? []).reduce((acc, pt, i, arr) => (i === 0 ? 0 : acc + distance((arr[i - 1] as typeof pt).position, pt.position)), 0);
    return { startMs, endMs: startMs + (perf.tasMps ? Math.max(1, m) / perf.tasMps : 3 * 3600) * 1000 };
  };
  /** Date et manques des NOTAM du vol, pour le dossier PDF. */
  const notamNote = (r: RouteRecord): string => {
    const icaos = r.points.map((x) => icaoAt(x.position, aptSet?.items ?? [])).filter((x): x is string => x !== null);
    const cov = notamCoverage(notamSet, icaos);
    const fr = lang === "fr";
    if (cov.atMs === null) return fr ? "Seulement des NOTAM ajoutés à la main : liste incomplète." : "Only NOTAM added by hand: incomplete list.";
    const gaps = [...cov.missing, ...(cov.noRegion ? [fr ? "route" : "en route"] : [])];
    const late = cov.toMs !== null && flightWindow(r, Date.now()).endMs > cov.toMs;
    return [
      `${fr ? "Reçus le" : "Received"} ${new Date(cov.atMs).toISOString().slice(0, 16).replace("T", " ")}Z (${fr ? "il y a " : ""}${notamAge(cov.atMs, Date.now())}${fr ? "" : " ago"}).`,
      !aptSet ? (fr ? "Terrains non téléchargés : NOTAM du départ et de l'arrivée NON MONTRÉS." : "Airfields not downloaded: departure and arrival NOTAM NOT SHOWN.") : "",
      gaps.length > 0 ? `${fr ? "NON REÇUS" : "NOT RECEIVED"} : ${gaps.join(", ")}.` : "",
      late ? (fr ? "Le vol dépasse la période reçue : à actualiser." : "The flight is beyond the period received: refresh.") : "",
    ].filter(Boolean).join(" ");
  };
  /** Tout ce que les écrans météo partagent (page Météo et panneau d'un terrain). */
  const wxCommon = (): WxCommon => ({
    lang, prefs, route, gps: fix && status !== "lost" ? fix.position : null, nowMs: now,
    metars: metarSet, tafs: tafSet, sigmets: sigmetSet, legs: wxLegs,
    homePrefixes: ["LF", ...(pack.installed.countries.includes("es") ? ["LE"] : [])],
    onRefresh: () => { relay.refresh(); pack.refresh(); }, refreshing: pack.checking || relay.busy, onOpenData: () => open("data"),
    onDrawRoute: () => { open("map"); setEditMode(true); },
    onOpenAircraft: () => open("aircraft"), onOpenStations: () => setTab(2),
  });
  const makeDossier = async () => {
    if (!route) return;
    try {
      const corridor = meters(25 * 1852);
      const crossed = aspSet ? airspacesAlongRoute(route, visibleAirspaces) : [];
      const metars = stationsNearRoute(route, metarSet?.items ?? [], corridor, 10).map((s) => s.station);
      const tafItems = tafSet?.items ?? [];
      // Un terrain peut avoir deux TAF (celui en vigueur et le suivant) : 10 terrains, avec tous leurs TAF encore utiles.
      const tafs = stationsNearRoute(route, [...latestTafByStation(tafItems).values()], corridor, 10)
        .flatMap(({ station: s }) => tafItems.filter((x) => x.station === s.station && (x === s || x.validTo > Date.now())));
      const bytes = await buildDossier({
        lang, prefs, nowMs: Date.now(), route, navLog, aircraft: ac.active, loads: ac.loads, fuel: fuelSheet,
        crossed, hasAeroData: aspSet !== null, metars, tafs,
        notams: notamSet ? notamsForFlight(notamSet.items, route.points, aptSet?.items ?? [], flightWindow(route, Date.now())) : null,
        notamNote: notamSet ? notamNote(route) : null,
      });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${route.name.replace(/[\/:*?"<>|]/g, "_")}-dossier.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setRouteImportError(e instanceof Error ? e.message : String(e));
    }
  };
  const visibleAirspaces = useMemo(() => (aspSet?.items ?? []).filter((a) => visibleGroups.includes(a.group)), [aspSet, visibleGroups]);
  // Demande au navigateur de ne pas effacer routes, avions et réglages (sinon ils peuvent disparaître après des semaines sans ouvrir l'appli).
  useEffect(() => { void requestPersistence(); }, []);
  // Synchronisation entre appareils (si réglée) : réception à l'ouverture, envoi après chaque modification.
  useEffect(() => {
    const onApplied = () => {
      loadRoutes().then(setRoutes).catch(() => undefined);
      // réglages reçus d'un autre appareil
      setPrefs(loadUnitPrefs());
      setTheme(loadTheme());
      setBarSet(loadBarSet());
      setFiguresColor(loadFiguresColor());
      setPerf(loadPerf());
      setMapLightState(loadMapLight());
      setBasePrefsState(loadBasePrefs());
      setFlightProfileState(loadFlightProfile());
      setVisibleGroups(loadVisibleGroups());
    };
    window.addEventListener(DATA_APPLIED_EVENT, onApplied);
    const stop = startAutoSync();
    return () => { window.removeEventListener(DATA_APPLIED_EVENT, onApplied); stop(); };
  }, []);
  const [flightProfile, setFlightProfileState] = useState<FlightProfilePrefs>(loadFlightProfile);
  const setFlightProfile = (patch: Partial<FlightProfilePrefs>) => setFlightProfileState((prev) => { const n = { ...prev, ...patch }; saveFlightProfile(n); return n; });
  const onSpacesTab = screen === "nav" && tab === 3;
  /** Bandeau en vol : option activée, route active (pas un aperçu) et carte visible. */
  const stripVisible = flightProfile.on && screen === "map" && !!activeRoute && !previewRoute && !!route && route.id === activeRoute.id && route.points.length >= 2;
  /** Espaces traversés par la route (onglet Espaces) : recalculé seulement quand la route ou les espaces changent. */
  const routeSpaces = useMemo(
    () => ((onSpacesTab || stripVisible) && route && route.points.length >= 2 && visibleAirspaces.length > 0 ? airspacesAlongRoute(route, visibleAirspaces.filter((x) => !isDroneZone(x))) : []),
    [onSpacesTab, stripVisible, route, visibleAirspaces],
  );
  /** Espaces traversés par la route : dessinés à toutes les échelles. Calculés seulement quand la carte est vue de loin (les SIV, immenses, sont laissés de côté). */
  const mapFar = mapLight && (mapView?.level ?? 2) < 2;
  const routeSpaceIds = useMemo(
    () => (mapFar && route && route.points.length >= 2 ? airspacesAlongRoute(route, visibleAirspaces.filter((x) => x.type !== 33 && x.type !== 10 && !isDroneZone(x))).map((h) => h.airspace.id) : []),
    [mapFar, route, visibleAirspaces],
  );
  /** Curseur de l'onglet Espaces : distance le long de la route (m), partagée entre le profil et la carte (survol dans les deux sens). */
  const [cursorM, setCursorMState] = useState<number | null>(null);
  const setCursorM = (d: number | null) => setCursorMState((prev) => (d === null || prev === null ? d : Math.abs(d - prev) < 60 ? prev : d));
  useEffect(() => { if (!onSpacesTab) setCursorMState(null); }, [onSpacesTab]);
  const onMapHover = (h: { lat: number; lon: number; metersPerPixel: number } | null) => {
    if (!onSpacesTab || !route) return;
    if (!h) return setCursorM(null);
    const pr = projectOnRoute(route.points, h, cursorM ?? aircraftM);
    setCursorM(pr && pr.offset <= 40 * h.metersPerPixel ? pr.along : null);
  };
  const onMapCenter = (c: { lat: number; lon: number; radiusM: number }) => {
    if (!spacesSplit || !route) return;
    const pr = projectOnRoute(route.points, c, cursorM ?? aircraftM);
    setCursorMState(pr && pr.offset <= c.radiusM ? pr.along : null);
  };
  const [panTo, setPanTo] = useState<{ lat: number; lon: number; soft: boolean; n: number } | null>(null);
  const cursorFromProfile = (d: number | null, how?: "go" | "soft") => {
    setCursorM(d);
    const q = d !== null && how && route ? positionAlong(route.points, d) : null;
    if (q) setPanTo((s) => ({ lat: q.lat, lon: q.lon, soft: how === "soft", n: (s?.n ?? 0) + 1 }));
  };
  const cursorPos = useMemo(() => (onSpacesTab && cursorM !== null && route ? positionAlong(route.points, cursorM) : null), [onSpacesTab, cursorM, route]);
  /** Position de l'avion projetée sur la route (si le GPS est à moins de 10 km de la route). */
  const aircraftM = useMemo(() => {
    if (!(onSpacesTab || stripVisible) || !fix || status === "lost" || !route) return null;
    const pr = projectOnRoute(route.points, fix.position);
    return pr && pr.offset < 10_000 ? pr.along : null;
  }, [onSpacesTab, stripVisible, fix, status, route]);
  // Avancer au point suivant dès qu'on atteint le point visé.
  useEffect(() => {
    if (!fix || !activeRoute || targetIndex === null || adhoc !== null || status === "lost") return;
    const tp = activeRoute.points[targetIndex];
    if (!tp) return;
    if (hasReachedPoint(distance(fix.position, tp.position), fix.groundSpeed)) {
      setTargetIndex(targetIndex + 1 < activeRoute.points.length ? targetIndex + 1 : null);
    }
  }, [fix, activeRoute, targetIndex, status, adhoc]);
  // Au lancement, on vise le premier point de la route active (une seule fois : après l'arrivée au dernier point, on ne revise pas le premier).
  const initialTargetDone = useRef(false);
  useEffect(() => {
    if (initialTargetDone.current || !activeRoute) return;
    initialTargetDone.current = true;
    if (activeRoute.points.length > 0) {
      setTargetIndex(0);
      setFit((f) => ({ nonce: f.nonce + 1, force: false }));
    }
  }, [activeRoute]);
  /** « En vol » : vitesse sol d'au moins 40 kt, ou enregistrement en cours depuis un décollage détecté avec une vitesse sol d'au moins 20 kt. */
  const inFlight = status !== "lost" && ((fv?.groundSpeed ?? 0) >= 20.58 || (recorder.takeoffMs !== null && recorder.recording && (fv?.groundSpeed ?? 0) >= 10.29));
  /** Vol en cours, gardé si le GPS se perd : le bandeau réduit ne doit pas disparaître comme si l'avion était posé. */
  const flightLatch = useRef(false);
  flightLatch.current = nextFlightLatch(flightLatch.current, inFlight, status, fv?.groundSpeed ?? null);
  const direct = useMemo(
    () => (fix && targetPoint && status !== "lost" ? directTo(fix.position, targetPoint.position, fix.groundSpeed, new Date(fix.timeMs)) : null),
    [fix, targetPoint, status],
  );
  const vector = useMemo(() => (fix && status !== "lost" ? speedVector(fix, SPEED_VECTOR_MINUTES) : []), [fix, status]);

  const T = (k: Key) => t(lang, k);
  const toggleLang = () => setLang(lang === "fr" ? "en" : "fr");
  const toggleTheme = () => { const next: Theme = theme === "day" ? "night" : "day"; setTheme(next); saveTheme(next); };
  useEffect(() => {
    if (!chipOpen) return;
    const away = (e: Event) => { if (!(e.target as Element).closest(".routechip-wrap")) setChipOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setChipOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [chipOpen]);
  useEffect(() => {
    if (!moreOpen) return;
    const away = (e: Event) => { if (!(e.target as Element).closest(".morepop, .toolbar")) setMoreOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [moreOpen]);
  // La barre du haut défile sur téléphone : l'onglet actif reste toujours dans la vue.
  useEffect(() => { document.querySelector<HTMLElement>(".toolbar button[aria-pressed='true']")?.scrollIntoView({ inline: "nearest", block: "nearest" }); }, [screen, drawer]);
  const open = (s: Screen) => {
    setScreen(s);
    setTab(0);
    closePanels();
    if (s === "nav") setRouteView("list");
    if (s === "aircraft") setAcView("list");
    if (s === "traces") setBookView("list");
  };
  /** Altitudes manquantes : ouvre la liste des points et pose le curseur dans la première case vide. */
  const fillAltitudes = () => {
    setTab(0);
    setRouteView("detail");
    setTimeout(() => screenRef.current?.querySelector<HTMLInputElement>(".pt2-alt input:placeholder-shown")?.focus(), 80);
  };
  const aircraftDetail = screen === "aircraft" && acView === "detail" && ac.active !== null;
  /** « Retour » remonte d'un niveau : d'une route ou d'un avion vers sa liste, sinon vers la carte. */
  const goBack = () => {
    if (screen === "nav" && tab === 0 && routeView === "detail") setRouteView("list");
    else if (aircraftDetail) { setTab(0); setAcView("list"); }
    else if (screen === "traces" && bookView !== "list") { setBookView("list"); screenRef.current?.scrollTo(0, 0); }
    else open("map");
  };
  const soon = (title: Key) => {
    setSoonTitle(title);
    open("soon");
  };

  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    setOverlayError(null);
    for (const f of Array.from(files)) {
      try {
        const o = await readOverlayFile(f);
        await saveOverlay(o);
        setOverlays((prev) => [...prev, o]);
      } catch (e) {
        setOverlayError(`${f.name} : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  };
  const restoreLost = async (r: ChartRecord) => {
    setChartError(null);
    try {
      const rec = await restoreChart(r, (phase, v) => setChartBusy(phase === "copy" ? `${T("chart.copying")} ${Math.round(v * 100)} %` : `${T("chart.indexing")} ${v}`));
      setCharts((prev) => [...prev, rec]);
      setLostCharts((prev) => prev.filter((x) => x.id !== r.id));
    } catch (e) {
      setChartError(`${r.name} : ${e instanceof Error ? e.message : String(e)}`);
    }
    setChartBusy(null);
  };
  /** Choix du fichier : le sélecteur Chromium retient le fichier (restauration possible), sinon le sélecteur classique. */
  const chooseCharts = async () => {
    const picked = await pickMbtiles();
    if (picked) await importCharts(picked.map((p) => p.file), picked.map((p) => p.handle));
    else chartInput.current?.click();
  };
  const importCharts = async (files: FileList | File[] | null, handles?: FileSystemFileHandle[]) => {
    if (!files) return;
    setChartError(null);
    for (const [i, f] of Array.from(files).entries()) {
      try {
        const { record, persisted } = await importMbtiles(f, (phase, v) =>
          setChartBusy(phase === "copy" ? `${T("chart.copying")} ${Math.round(v * 100)} %` : `${T("chart.indexing")} ${v}`),
          handles?.[i] ? { handle: handles[i] } : {},
        );
        setChartNotice(!persisted);
        setCharts((prev) => [...prev, record]);
      } catch (e) {
        setChartError(`${f.name} : ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setChartBusy(null);
    if (chartInput.current) chartInput.current.value = "";
  };
  const updateChart = (id: string, patch: Partial<Pick<ChartRecord, "visible" | "showFromZoom" | "showToZoom">>) => {
    setCharts((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        // La borne basse ne dépasse jamais la borne haute.
        if (next.showFromZoom > next.showToZoom) {
          if (patch.showFromZoom !== undefined) next.showToZoom = next.showFromZoom;
          else next.showFromZoom = next.showToZoom;
        }
        void saveChart(next).catch(() => undefined);
        return next;
      }),
    );
  };
  const dropChart = (id: string) => {
    void removeChart(id);
    setCharts((prev) => prev.filter((c) => c.id !== id));
  };
  const removeOverlay = (id: string) => {
    void deleteOverlay(id);
    setOverlays((prev) => prev.filter((o) => o.id !== id));
  };

  /** Espace contrôlé / réglementé que le vecteur vitesse atteint dans les 5 minutes (au-dessus de ~40 kt, hors GPS perdu). */
  const aspAhead = useMemo(
    () => (fix && fv && status !== "lost" && (fv.groundSpeed ?? 0) >= 20 ? airspaceAhead(fix.position, fv.trackTrue, fv.groundSpeed as number, fv.altitudeMsl, visibleAirspaces) : null),
    [fix, fv, status, visibleAirspaces],
  );
  /** Panneau ouvert en bas de la carte : sa hauteur et la carte restée libre, pour remonter les boutons au-dessus. */
  const stageRef = useRef<HTMLDivElement>(null);
  const [sheetBox, setSheetBox] = useState<{ height: number; free: number } | null>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const sheet = landscape ? null : stage?.querySelector<HTMLElement>(":scope > .sheet");
    if (!stage || !sheet) { setSheetBox(null); return; }
    const measure = () => {
      const a = stage.getBoundingClientRect();
      const b = sheet.getBoundingClientRect();
      setSheetBox(sheetCoversControls(b.left, a.left) ? { height: Math.round(b.height), free: Math.round(a.height - b.height) } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [accepted, screen, wide, landscape, directOpen, cellSheet, details, selectedPoint, adInfo, chronoOpen]);
  /** Bannière GPS touchée : elle laisse la place à la pastille, jusqu'au prochain changement d'état du GPS. */
  const [gpsAck, setGpsAck] = useState<string | null>(null);
  useEffect(() => setGpsAck(null), [status]);

  if (!accepted) {
    return (
      <main className="warning">
        <div className="kicker">{T("warning.kicker")}</div>
        <h1>{T("warning.title")}</h1>
        <p>{T("warning.body")}</p>
        <Button role="primary" onClick={() => setAccepted(true)}>
          {T("warning.accept")}
        </Button>
        <button onClick={() => { setWarningHidden(true); setAccepted(true); }}>{T("warning.never")}</button>
        <button onClick={toggleLang}>{T("lang.switch")}</button>
      </main>
    );
  }

  // Un signal perdu n'affiche plus de valeur (« --- ») : on ne montre jamais une vieille valeur comme si elle était actuelle.
  const live = fv !== null && status !== "lost";
  const stale = status === "stale" || status === "poor";
  const trackShown = live ? (prefs.track === "mag" ? fv.trackMagnetic : fv.trackTrue) : null;
  // Altitude : mode QNH / niveau de vol / GPS brute, tout estimé depuis le GPS (voir core/altitude.ts).
  // Un baromètre qui ne répond plus depuis 5 s est considéré muet (repli sur le GPS, signalé dans le label).
  const baroP: Pascals | null = baroAvailable && baroLast !== null && baroLast.ageMs < 5000 ? baroLast.pressure : null;
  const altRes = altitudeResult(live ? fv.altitudeMsl : null, baroP, altSettings);
  const altM = altRes.value;
  const fromBaro = altRes.origin === "baro";
  const qnhText = formatQuantity("pressure", prefs, altSettings.qnh);
  const calibrated = altSettings.offset !== 0 && altSettings.mode !== "gps" && !fromBaro;
  const baroFallback = altSettings.source === "baro" && !fromBaro && altSettings.mode !== "gps";
  /** Sous l'altitude : la référence de la valeur (QNH, baromètre ou GPS), jamais masquée. */
  const altRef =
    altSettings.mode === "gps"
      ? "GPS"
      : `${altSettings.mode !== "fl" && fromBaro ? "BARO" : "QNH"} ${qnhText}${calibrated ? "*" : ""}${baroFallback ? " GPS" : ""}`;
  const altValue =
    altM === null
      ? "---"
      : altSettings.mode === "fl"
        ? String(Math.max(0, flightLevelOf(altM))).padStart(3, "0")
        : formatQuantity("altitude", prefs, altM);
  const altUnit = altSettings.mode === "fl" ? "FL" : unitLabel("altitude", prefs);

  const cells: { id: CellId | null; label: string; value: string; unit?: string; sub?: string | undefined }[] = [
    { id: "gs", label: T("cell.gs"), value: live ? formatQuantity("groundSpeed", prefs, fv.groundSpeed ?? NaN) : "---", unit: unitLabel("groundSpeed", prefs) },
    { id: "trk", label: T("cell.trk"), value: formatAngle(trackShown), unit: unitLabel("track", prefs, lang) },
    { id: null, label: T("cell.wpt"), value: targetPoint?.name ?? "---" },
    { id: "alt", label: T(altSettings.mode === "fl" ? "cell.fl" : "cell.alt"), value: altValue, unit: altUnit, sub: altRef },
    { id: "brg", label: T("cell.brg"), value: direct ? formatAngle(prefs.bearing === "mag" ? direct.magneticBearing : direct.trueBearing) : "---", unit: unitLabel("bearing", prefs, lang) },
    { id: "dist", label: T("cell.dist"), value: direct ? formatQuantity("distance", prefs, direct.distance) : "---", sub: direct ? formatTimeToGo(direct.timeToGo) : undefined, unit: unitLabel("distance", prefs) },
  ];
  /** Second jeu : heures et altitude prévue. Le prochain point et l'altitude gardent leur place. */
  const onRoute = !adhoc && activeRoute !== null && targetIndex !== null;
  const plannedAlt = onRoute ? (activeRoute.points[targetIndex]?.altitude ?? null) : null;
  const altU = unitLabel("altitude", prefs);
  const legEnds = onRoute ? [activeRoute.points[targetIndex - 1], activeRoute.points[targetIndex]] : [];
  const plannedMin = barSet === 1 && legEnds[0] && legEnds[1] ? parseZmin(decodeZmin(loadLogForm(activeRoute?.id ?? "")[zminKey(legEnds[0].id, legEnds[1].id)], altU), altU) : null;
  const ahead = onRoute ? activeRoute.points.slice(targetIndex) : [];
  const aheadM = ahead.reduce((sum, pt, i) => (i === 0 ? 0 : sum + distance((ahead[i - 1] ?? pt).position, pt.position)), 0);
  const arrival = direct && fix ? arrivalMs(now, direct.timeToGo, fix.groundSpeed, aheadM) : null;
  const barCells: typeof cells = barSet === 0 ? cells : [
    { id: null, label: T("cell.utc"), value: clockText(now, true) },
    { id: null, label: T("cell.local"), value: clockText(now, false) },
    ...cells.slice(2, 4),
    { id: null, label: T("cell.planned"), value: plannedAlt === null ? "---" : formatQuantity("altitude", prefs, plannedAlt), unit: unitLabel("altitude", prefs), sub: plannedMin !== null && !Number.isNaN(plannedMin) ? `${T("cell.min")} ${Math.ceil(plannedMin)}` : undefined },
    { id: null, label: T("cell.arrival"), value: arrival === null ? "---" : clockText(arrival, false), unit: T("cell.localUnit"), sub: onRoute ? ahead[ahead.length - 1]?.name : targetPoint?.name },
  ];
  const swapBar = () => { const n = barSet === 0 ? 1 : 0; setBarSet(n); saveBarSet(n); sayOnMap(`${T("bar.page")} ${n + 1}/2`); };

  const tabs = screen === "nav" ? NAV_TABS : aircraftDetail ? AIRCRAFT_TABS : screen === "wx" ? WX_TABS : screen === "docs" ? DOCS_TABS : screen === "settings" ? SETTINGS_TABS : null;
  // Écran large : l'écran Route s'affiche à droite de la carte, qui reste utilisable (tracé, Direct).
  const split = anySplit;
  const mapActive = screen === "map" || split;
  /** Page d'une route : son nom sert de titre à l'écran. */
  const routeDetail = screen === "nav" && tab === 0 && routeView === "detail" && !!route;
  /** Hors de la carte, le bandeau de vol se réduit à une ligne en vol (prochain point, distance, altitude) et disparaît au sol. */
  const credit = mapCredits(basePrefs, radar !== null).join(" · ");
  const bar = bottomBar(mapActive, flightLatch.current);
  const lineCells = lineFields(targetPoint != null).flatMap((f) => { const c = cells.find((x) => (x.id ?? "wpt") === f); return c ? [{ ...c, key: f }] : []; });
  const toggle = (sc: Screen) => open(screen === sc ? "map" : sc);
  /** Barre du haut : une page par bouton, à parts égales. `more` : rangé dans « Plus » sur téléphone. « Direct vers… » s'ouvre en touchant la case du prochain point. */
  const toolbar: { label: Key; action: () => void; pressed?: boolean; more?: boolean; icon: IconName }[] = [
    { icon: "map", label: "tb.map", action: () => open("map"), pressed: screen === "map" },
    { icon: "route", label: "tb.route", action: () => toggle("nav"), pressed: screen === "nav" },
    { icon: "plane", label: "tb.aircraft", action: () => toggle("aircraft"), pressed: screen === "aircraft", more: true },
    { icon: "cloud-sun", label: "tb.weather", action: () => toggle("wx"), pressed: screen === "wx" },
    { icon: "timer", label: "tb.timer", action: () => toggle("traces"), pressed: screen === "traces" },
    { icon: "file-text", label: "tb.docs", action: () => toggle("docs"), pressed: screen === "docs", more: true },
    { icon: "database", label: "tb.data", action: () => toggle("data"), pressed: screen === "data", more: true },
    { icon: "settings", label: "tb.settings", action: () => toggle("settings"), pressed: screen === "settings", more: true },
  ];

  /**
   * Bandeau d'état : tous les messages candidats sont classés par gravité (alerte > prudence > information, à gravité égale l'ordre de la liste) et seul
   * le plus grave s'affiche, avec le nombre de messages en attente derrière lui.
   */
  type Sev = "alert" | "caution" | "info";
  const dataAge = aspSet ? datasetFreshness(new Date(aspSet.meta.exportedAtMs), new Date(now)) : null;
  const dataOld = dataAge !== null && (dataAge.stale || dataAge.beforeCurrentCycle);
  const candidates: { text: string; sev: Sev; onClick?: () => void; action?: string; icon?: IconName; dismiss?: () => void; gps?: boolean }[] = [];
  const gpsMsg = gpsAck !== status;
  if (cdFired) candidates.push({ text: T("tm.done"), sev: "alert" });
  if (trafficAlert) candidates.push({ text: trafficText(trafficAlert, fv?.trackTrue ?? null, prefs, T("lk.trafficAlert")), sev: "alert" });
  if (gpsMsg && status === "lost") candidates.push({ text: T("gps.lost"), sev: "alert", gps: true });
  if (link.config.enabled && link.decoder.messages > 0 && linkStream === "lost") candidates.push({ text: T("lk.lostBanner"), sev: "alert" });
  if (fv?.variationOutOfRange) candidates.push({ text: T("mag.expired"), sev: "alert" });
  if (vacMsg) candidates.push({ text: vacMsg.text, sev: vacMsg.alert ? "alert" : "info", onClick: () => setBanner(null) });
  const gpsBlocked = !fix && !extOwn && sim === null && (gpsDenied || (geo.state === "prompt" && !gpsError));
  if (gpsMsg && gpsBlocked) candidates.push({ text: T("gps.ask"), action: T("gps.askBtn"), icon: "locate-fixed", sev: "caution", onClick: activateGps, dismiss: () => setGpsAck(status) });
  else if (gpsMsg && gpsError && !fix) candidates.push({ text: T("gps.error"), sev: "caution", gps: true });
  if (gpsMsg && (status === "stale" || status === "poor")) candidates.push({ text: T("gps.stale"), sev: "caution", gps: true });
  if (dataOld && dataAge) candidates.push({ text: `${T("data.oldBanner")} (${dataAge.ageDays} ${T("data.days")})`, sev: "caution", onClick: () => open("data") });
  if (aspAhead) {
    const sec = Math.round(aspAhead.seconds / 5) * 5;
    const when = sec < 90 ? `${sec} s` : `${Math.round(sec / 60)} min`;
    const f = aspAhead.airspace.frequencies.find((x) => x.primary) ?? aspAhead.airspace.frequencies[0];
    candidates.push({
      text: `${aspLabel(aspAhead.airspace)} ${T("asp.in")} ${when}${f ? ` · ${f.mhz}` : ""}${aspAhead.vertical === "unknown" ? ` · ${T("asp.levelUnknown")}` : ""}`,
      sev: aspAhead.seconds <= 120 ? "alert" : "caution",
    });
  }
  if (gpsMsg && status === "none" && !gpsBlocked && !gpsError) candidates.push({ text: T("gps.waiting"), sev: "info", gps: true });
  if (pack.baseUrl && pack.installed.countries.length === 0) candidates.push({ text: T("dp.choose"), action: T("dp.chooseBtn"), sev: "info", onClick: () => open("data") });
  const rank: Record<Sev, number> = { alert: 0, caution: 1, info: 2 };
  const ordered = candidates.map((c, i) => ({ c, i })).sort((x, y) => rank[x.c.sev] - rank[y.c.sev] || x.i - y.i).map((x) => x.c);
  const banner = ordered[0] ? { ...ordered[0], alert: ordered[0].sev === "alert", more: ordered.length - 1 } : null;
  /** Alerte GPS : sur la ligne du nom de la route, sauf sur téléphone où elle passe dessous. */
  const gpsBanner = banner?.gps ? (
      <div className={`banner gpsmsg ${banner.sev}`} role={banner.alert ? "alert" : "status"} onClick={() => setGpsAck(status)}>
        <Icon name={banner.sev === "alert" ? "triangle-alert" : banner.sev === "caution" ? "diamond-alert" : "info"} size={20} />
        <span>{banner.text}</span>
        {banner.more > 0 && <span className="banner-more">+{banner.more}</span>}
        <button className="banner-x" aria-label={T("close")} title={T("close")}><Icon name="x" size={20} /></button>
      </div>
  ) : null;

  const fold = phone || narrow;
  const folded = (b: { more?: boolean; label: Key }) => (phone ? !!b.more : narrow && (b.label === "tb.docs" || b.label === "tb.data" || b.label === "tb.settings"));
  const ctl: MapControls = landscape ? "all" : mapControls(sheetBox?.free ?? null);
  /** Temps affiché sur le bouton quand un chrono tourne (le compte à rebours d'abord). */
  const chronoText = cd.endsAt !== null ? hms(cdRemaining(cd, now)) : sw.startedAt !== null ? hms(swElapsed(sw, now)) : null;
  const drawTools = (
    <>
      <button aria-pressed={editMode} aria-label={T("tool.draw")} title={T("tool.draw")} className={editMode ? "keep" : undefined} onClick={() => setEditMode((v) => !v)}><Icon name="pencil" size={24} /></button>
      <button aria-pressed={flightProfile.on} aria-label={T("fp.show")} title={T("fp.show")} onClick={() => setFlightProfile({ on: !flightProfile.on })}><Icon name="chart-line" size={24} /></button>
    </>
  );
  const chronoBtn = (
    <button className={chronoText ? "chronobtn on keep" : "chronobtn"} aria-pressed={chronoOpen} aria-label={chronoText ? `${T("fb.timers")} : ${chronoText}` : T("fb.timers")} title={T("fb.timers")} onClick={() => { const was = chronoOpen; closePanels(); setChronoOpen(!was); }}><Icon name="timer" size={24} />{chronoText && <span>{chronoText}</span>}</button>
  );

  return (
    <div className={bar === "grid" ? "app with-grid" : "app"}>
      <nav className="toolbar" aria-label={T("toolbar.aria")}>
        {toolbar.filter((b) => !folded(b)).map((b) => (
          <button key={b.label} className="has-icon" aria-pressed={b.pressed} onClick={() => { setMoreOpen(false); b.action(); }}>
            <Icon name={b.icon} size={20} />
            {T(b.label)}
          </button>
        ))}
        {fold && (
          <button className="has-icon" aria-haspopup="menu" aria-expanded={moreOpen} aria-pressed={toolbar.some((b) => folded(b) && b.pressed)} onClick={() => setMoreOpen((o) => !o)}>
            <Icon name="ellipsis" size={20} />
            {T("tb.more")}
          </button>
        )}
      </nav>
      {fold && moreOpen && (
        <div className="morepop" role="menu">
          {toolbar.filter(folded).map((b) => (
            <button key={b.label} className="has-icon" role="menuitem" aria-pressed={b.pressed} onClick={() => { setMoreOpen(false); b.action(); }}><Icon name={b.icon} size={20} />{T(b.label)}</button>
          ))}
        </div>
      )}

      <div ref={stageRef} className={["stage", split ? "split" : "", split && !wide ? "vsplit" : "", split && panelFold ? "folded" : "", sheetBox ? "lifted" : "", ctl === "none" ? "noctl" : ""].filter(Boolean).join(" ")}>
        <MapView
          onHover={onMapHover}
          onCenter={onMapCenter}
          panTo={panTo}
          cursor={cursorPos}
          theme={theme}
          emptyLabel={basePrefs.base === "none" && !(pack.baseUrl && pack.installed.countries.length === 0) ? T("map.empty") : null}
          fix={status === "lost" ? null : fix}
          trackTrue={fv?.trackTrue ?? null}
          vector={vector}
          follow={follow}
          orientation={orientation}
          onUserMove={() => setFollow(false)}
          overlays={overlays}
          charts={charts}
          radarTemplate={radar?.template ?? null}
          airspaceData={airspaceGeo}
          airfieldData={airfieldGeo}
          navData={navGeo}
          activityData={actGeo}
          spotData={spotGeo}
          showSpots={showNav}
          showActivities={showNav}
          showNav={showNav}
          showAirspaces={showAsp}
          showAirfields={showApt}
          visibleGroups={visibleGroups}
          adhocTarget={adhoc?.position ?? null}
          route={route}
          routePreview={isPreview}
          targetIndex={isPreview ? null : targetIndex}
          selectedIndex={selectedPoint}
          editMode={editMode}
          lang={lang}
          fitRequest={fit}
          onMapTap={onMapTap}
          onPointTap={(i) => { closePanels(); setSelectedPoint(i); }}
          onPointMove={onPointMove}
          ceilingFL={ceiling}
          onDoubleTap={onDoubleTap}
          onAirfieldTap={onAirfieldTap}
          light={mapLight}
          keepIds={routeSpaceIds}
          onView={setMapView}
          onEmptyTap={onEmptyTap}
          onGesture={(g) => { if (g === "page") swapBar(); else sayOnMap(T(g === "zoomIn" ? "map.zoomIn" : "map.zoomOut")); }}
          replay={replayMap}
          docCharts={docCharts}
          renderDocHires={renderDocHires}
          traffic={trafficView}
          baseMap={basePrefs.base}
          relief={basePrefs.relief}
          onMapApi={(api) => { mapApi.current = api; }}
          docFocus={docFocus}
        />
        {spacesSplit && <div className="mapcross" aria-hidden="true" />}

        {mapActive && (
          <div className="maptop">
            {!isPreview && activeRoute && (
          <div className="routechip-wrap">
            <button className="routechip" aria-haspopup="menu" aria-expanded={chipOpen} onClick={() => setChipOpen((o) => !o)}>
              <Icon name="route" size={16} /> <span className="routechip-name">{activeRoute.name}</span> <Icon name="chevron-down" size={16} />
            </button>
            {chipOpen && (
              <div className="routechip-menu" role="menu">
                <button className="has-icon" role="menuitem" onClick={() => { setChipOpen(false); openRoute(activeRoute.id); setTab(0); setRouteView("detail"); open("nav"); }}><Icon name="eye" size={20} />{T("route.open")}</button>
                <button className="has-icon" role="menuitem" onClick={() => { setChipOpen(false); setTab(0); setRouteView("list"); open("nav"); }}><Icon name="list" size={20} />{T("route.change")}</button>
                <button className="has-icon" role="menuitem" onClick={() => { setChipOpen(false); deactivate(); }}><Icon name="square" size={20} />{T("route.deactivate")}</button>
              </div>
            )}
          </div>
            )}
          {/* Cockpit silencieux : rien tant que le GPS est bon, et jamais la même alerte deux fois (bannière ou pastille). */}
          {status !== "ok" && !banner?.gps && (
          <div className={`gps-chip gps-${status === "lost" ? "lost" : status === "none" ? "none" : "weak"}`}>
            <span className="dot" aria-hidden="true" />
            {T(status === "lost" ? "gps.chip.lost" : status === "none" ? "gps.chip.none" : "gps.chip.weak")}
          </div>
          )}
            {!phone && gpsBanner}
          </div>
        )}

        {adMenu && mapActive && (() => {
          const af = adMenu.airfield;
          // cartes calées du terrain, approche à vue d'abord
          const geoDocs = docs.list.filter((x) => af.icao && x.icao === af.icao && x.georef).sort((p, q) => Number(/Atterrissage/.test(p.name)) - Number(/Atterrissage/.test(q.name)));
          const doc = geoDocs[0] ?? null;
          const anyDoc = docs.list.find((x) => af.icao && x.icao === af.icao) ?? null;
          const shownIdx = geoDocs.findIndex((d) => docCharts.some((c) => c.id === d.id));
          const shown = shownIdx >= 0;
          const vacState = doc ? (shown ? "shown" : "hidden") : anyDoc ? "uncalibrated" : !af.icao ? "none" : VAC_STATE[vacAvailability(af.icao)];
          return (
            <AdMenu
              lang={lang}
              airfield={af}
              x={adMenu.x}
              y={adMenu.y}
              vacState={vacState}
              onClose={() => setAdMenu(null)}
              onDirect={() => { pickAirfield(af); setAdMenu(null); }}
              notamCount={notamsAtAirfield(notamSet?.items ?? [], af.icao, now).length}
              onView={(view) => { closePanels(); setAdInfo({ airfield: af, view }); setAdMenu(null); }}
              onAddToRoute={() => { addAirfieldToRoute(af); setAdMenu(null); }}
              onVac={() => {
                setAdMenu(null);
                if (!anyDoc) { void fetchVac(af); return; }
                if (!doc) { setOpenDocId(anyDoc.id); open("docs"); return; }
                // appuis successifs : approche à vue, atterrissage à vue (s'il existe), masquée
                if (shown) docs.put({ ...(geoDocs[shownIdx] as typeof doc), show: "off" });
                const next = shown ? geoDocs[shownIdx + 1] : doc;
                if (!next) return;
                docs.put({ ...next, show: "on" });
                const g = next.georef;
                if (g) setDocFocus((f) => ({ nonce: (f?.nonce ?? 0) + 1, corners: imageCorners(g.georef, g.width, g.height) }));
              }}
            />
          );
        })()}
        {adInfo && mapActive && (
          <AdInfo
            lang={lang}
            prefs={prefs}
            airfield={adInfo.airfield}
            view={adInfo.view}
            weather={adInfo.view === "weather" ? <FieldWeather {...wxCommon()} icao={adInfo.airfield.icao ?? null} position={adInfo.airfield.position} /> : null}
            exportedAtMs={aptSet?.meta.exportedAtMs ?? null}
            nowMs={now}
            docs={docs.list}
            notams={notamsAtAirfield(notamSet?.items ?? [], adInfo.airfield.icao, now)}
            notamSet={notamSet}
            onDirect={() => { pickAirfield(adInfo.airfield); setAdInfo(null); }}
            onOpenDoc={(id) => { setOpenDocId(id); setAdInfo(null); open("docs"); }}
            onClose={() => setAdInfo(null)}
          />
        )}
        {replay && replayTrack && mapActive && (
          <div className="replaydock">
            <ReplayBar lang={lang} track={replayTrack} replay={replay} onChange={setReplay} onClose={() => setReplay(null)} />
          </div>
        )}
        {screen === "map" && isPreview && route && (
          <div className="routebar" role="status">
            <span className="routebar-name"><Icon name="eye" size={16} /> <b>{T("route.preview")}</b> · {route.name}</span>
            <Button role="primary" size="touch" icon="play" disabled={route.points.length < MIN_ROUTE_POINTS} onClick={() => requestActivate(route.id)}>{T("route.activate")}</Button>
            <Button size="touch" icon="x" aria-label={T("close")} onClick={() => setPreviewRouteId(null)} />
          </div>
        )}
        {replaceAsk && (
          <aside className="sheet dupsheet" role="alertdialog" aria-label={T("route.replace.title")}>
            <h2>{T("route.replace.title")}</h2>
            <p>{T("route.replace.ask").replaceAll("{old}", activeRoute?.name ?? "").replaceAll("{new}", routes.find((r) => r.id === replaceAsk)?.name ?? "")}</p>
            <div className="choices">
              <Button role="primary" icon="play" onClick={() => { const id = replaceAsk; setReplaceAsk(null); activate(id); }}>{T("route.replace.yes")}</Button>
              <button onClick={() => setReplaceAsk(null)}>{T("route.replace.no")}</button>
            </div>
          </aside>
        )}
        {mapActive && banner?.action && !(gpsHelp && banner.icon) && (
          <div className="mapmsg" role="status">
            <p>{banner.text}{banner.more > 0 && <span className="banner-more">+{banner.more}</span>}</p>
            <Button role="primary" size="flight" icon={banner.icon ?? "download"} onClick={banner.onClick}>{banner.action}</Button>
            {banner.dismiss && <Button onClick={banner.dismiss}>{T("gps.without")}</Button>}
          </div>
        )}
        {gpsHelp && (
          <aside className="sheet dupsheet" role="alertdialog" aria-label={T("gps.help")}>
            <h2>{T("gps.help")}</h2>
            <p>{T("gps.why")}</p>
            <ol className="inst-steps">{GPS_HELP.map((k) => <li key={k}>{T(k)}</li>)}</ol>
            <div className="choices">
              <Button role="primary" size="flight" icon="locate-fixed" onClick={activateGps}>{T("gps.retry")}</Button>
              <Button size="flight" onClick={() => setGpsHelp(false)}>{T("close")}</Button>
            </div>
          </aside>
        )}
        {banner && !banner.action && !banner.gps && (
          <div className={`banner ${banner.sev}`} role={banner.onClick ? "button" : banner.alert ? "alert" : "status"} tabIndex={banner.onClick ? 0 : undefined} onClick={banner.onClick} onKeyDown={(e) => e.key === "Enter" && banner.onClick?.()} style={banner.onClick ? { cursor: "pointer" } : undefined}>
            <Icon name={banner.sev === "alert" ? "triangle-alert" : banner.sev === "caution" ? "diamond-alert" : "info"} size={20} />
            <span>{banner.text}</span>
            {banner.more > 0 && <span className="banner-more">+{banner.more}</span>}
          </div>
        )}
        {phone && gpsBanner}

        {mapActive && (
          <>
            <div className={mapUi.on || editMode ? "mapui" : "mapui quiet"} onClickCapture={() => setMapUi((u) => (u.on ? { on: true, n: u.n + 1 } : u))}>
            <button className="layersbtn" aria-pressed={drawer} aria-label={T("layers.title")} title={T("layers.title")} aria-expanded={drawer} onClick={() => { closePanels(); setDrawer(!drawer); }}>
              <Icon name="layers" size={24} />
            </button>
            {landscape && <div className="mapctl mapctl-r">{drawTools}</div>}
            {ctl !== "none" && <div className="mapctl" style={sheetBox ? { bottom: sheetBox.height + 12 } : undefined}>
              {ctl === "all" && !landscape && drawTools}
              {ctl === "all" && chronoBtn}
              <button aria-pressed={orientation === "track"} aria-label={T(orientation === "north" ? "map.northUp" : "map.trackUp")} title={T(orientation === "north" ? "map.northUp" : "map.trackUp")} onClick={() => setOrientation(orientation === "north" ? "track" : "north")}><Icon name={orientation === "north" ? "north-up" : "track-up"} size={24} /></button>
              {!follow && fix && <button className="centerbtn keep" title={T("tb.center")} aria-label={T("tb.center")} onClick={() => { setEditMode(false); setFollow(true); }}><Icon name="locate-fixed" size={24} /><span>{T("tb.center")}</span></button>}
            </div>}
            </div>
            {mapSay && <div className="mapsay" role="status" key={mapSay.n}>{mapSay.text}</div>}
            {mapHint && <MapHint lang={lang} touch={COARSE} onClose={() => { setMapHint(false); saveHintSeen(); }} />}
          {stripVisible && route && (
            <FlightProfile
              lang={lang}
              prefs={prefs}
              route={route}
              hits={routeSpaces}
              aircraftM={aircraftM}
              hasFix={!!fix && status !== "lost"}
              altitudeM={fv?.altitudeMsl ?? null}
              windowIdx={flightProfile.windowIdx}
              showOutside={flightProfile.showOutside}
              onWindow={(i) => setFlightProfile({ windowIdx: i })}
              onClose={() => setFlightProfile({ on: false })}
            />
          )}
          </>
        )}

        {chronoOpen && mapActive && <ChronoSheet lang={lang} nowMs={now} sw={sw} onSw={setSw} cd={cd} onCd={setCd} onClose={() => setChronoOpen(false)} />}
        {details && mapActive && (
          <aside className="sheet" aria-label={T("details.title")}>
            <header>
              <h2>{T("details.title")}</h2>
              <Button size="prep" icon="x" aria-label={T("close")} onClick={() => setDetails(null)} />
            </header>
            {details.length === 0 ? (
              <p className="muted">{T("details.empty")}</p>
            ) : (
              details.map((d, i) => (
                <section key={i}>
                  <h3>{d.layerName}</h3>
                  <dl>
                    {Object.entries(d.properties).map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                      </div>
                    ))}
                  </dl>
                  {d.layerName === "Terrain" && !!d.properties["Code OACI"] && docs.list.some((x) => x.icao === String(d.properties["Code OACI"])) && (
                    <div className="choices">
                      {docs.list.filter((x) => x.icao === String(d.properties["Code OACI"])).map((x) => (
                        <button key={x.id} onClick={() => { setOpenDocId(x.id); open("docs"); }}>{T("details.docs")} : {x.name}</button>
                      ))}
                    </div>
                  )}
                </section>
              ))
            )}
          </aside>
        )}

        {selectedPoint !== null && route && mapActive && (
          <PointSheet
            lang={lang}
            prefs={prefs}
            route={route}
            index={selectedPoint}
            onRoute={putRoute}
            onDirect={pickRoutePoint}
            onUndoable={offerUndo}
            onClose={() => setSelectedPoint(null)}
          />
        )}
        {undo && (
          <div className="toast" role="status">
            <span>{undo.text}</span>
            <Button size="compact" onClick={() => { undo.restore(); setUndo(null); }}>{T("undo")}</Button>
          </div>
        )}
        {dupPrompt && mapActive && (
          <aside className="sheet dupsheet" role="alertdialog" aria-label={T("route.dup.title")}>
            <h2>{dupPrompt.name}</h2>
            <p>{T("route.dup.ask")}</p>
            <div className="choices">
              <Button role="primary" onClick={confirmDup}>{T("route.dup.yes")}</Button>
              <button onClick={() => setDupPrompt(null)}>{T("route.dup.no")}</button>
            </div>
          </aside>
        )}
        {directOpen && mapActive && (
          <DirectSheet
            lang={lang}
            prefs={prefs}
            route={activeRoute}
            targetIndex={adhoc ? null : targetIndex}
            airfields={aptSet?.items ?? []}
            position={fix && status !== "lost" ? fix.position : null}
            onPick={pickActivePoint}
            onPickAirfield={pickAirfield}
            onClose={() => setDirectOpen(false)}
          />
        )}
        {cellSheet === "alt" && mapActive && (
          <AltitudeSheet
            lang={lang}
            prefs={prefs}
            setUnit={setUnit}
            onClose={() => setCellSheet(null)}
            settings={altSettings}
            onSettings={changeAltitude}
            gpsAmsl={live ? fv.altitudeMsl : null}
            qnhExpired={qnhExpired}
            gpsAltRef={gpsAltRef}
            onGpsAltRef={chooseGpsAlt}
            baroAvailable={baroAvailable}
            baroPressure={baroP}
          />
        )}
        {cellSheet !== null && cellSheet !== "alt" && mapActive && (
          <UnitSheet cell={cellSheet} lang={lang} prefs={prefs} setUnit={setUnit} onClose={() => setCellSheet(null)} />
        )}

        {drawer && (
          <aside className="drawer" aria-label={T("layers.title")}>
            <header className="drawer-head">
              <h2>{T("layers.title")}</h2>
              <Button size="prep" icon="x" aria-label={T("close")} onClick={() => setDrawer(false)} />
            </header>

            <div className="seg nightseg" role="group" aria-label={T("lay.light")}>
              {(["day", "night"] as const).map((v) => (
                <button key={v} className="has-icon" aria-pressed={theme === v} onClick={() => { if (theme !== v) toggleTheme(); }}><Icon name={v === "day" ? "sun" : "moon"} size={20} />{T(`theme.${v}` as Key)}</button>
              ))}
            </div>

            <h3>{T("lay.base")}</h3>
            <div className="seg" role="group" aria-label={T("lay.base")}>
              {(["aero", "plan", "ortho", "none"] as const).map((b) => (
                <button key={b} aria-pressed={basePrefs.base === b} onClick={() => setBasePrefs({ ...basePrefs, base: b })}>{T(`bm.${b}s` as Key)}</button>
              ))}
            </div>
            {charts.length > 0 && (
              <div className="tgls">
                {charts.map((c) => (
                  <button className="tgl" key={c.id} aria-pressed={c.visible} onClick={() => updateChart(c.id, { visible: !c.visible })}>{c.name}</button>
                ))}
              </div>
            )}

            <h3>{T("lay.display")}</h3>
            {!aspSet && !aptSet && <p className="muted small">{T("lay.noAero")}</p>}
            <div className="tgls">
              {(aspSet || aptSet) && (
                <>
                  <button className="tgl" aria-pressed={showAsp} onClick={() => setShowAsp(!showAsp)}>{T("aero.airspaces")}</button>
                  <button className="tgl" aria-pressed={showApt} onClick={() => setShowApt(!showApt)}>{T("aero.airfields")}</button>
                  <button className="tgl" aria-pressed={showNav} disabled={!navSet} onClick={() => setShowNav(!showNav)}>{T("aero.nav")}</button>
                </>
              )}
              <button className="tgl" aria-pressed={basePrefs.relief} onClick={() => setBasePrefs({ ...basePrefs, relief: !basePrefs.relief })}>{T("lay.relief")}</button>
              <button className="tgl" aria-pressed={radar !== null} onClick={() => void toggleRadar()}>{T("lay.radar")}</button>
              {(aspSet || aptSet) && <button className="tgl" aria-pressed={mapLight} onClick={() => setMapLight(!mapLight)}>{T("lay.declutter")}</button>}
            </div>
            {radar && <p className="muted small">{T("wxr.info")} {new Date(radar.time).toISOString().slice(11, 16)}Z</p>}
            {radarError && <p className="error" role="alert">{T("wxr.error")} — {radarError}</p>}

            {(aspSet || aptSet) && (
              <>
                <h3>{T("lay.types")}</h3>
                <div className="seg">
                  {(["controlled", "restricted", "radio", "activity", "glider", "other"] as const).map((g) => (
                    <button key={g} aria-pressed={visibleGroups.includes(g)} onClick={() => toggleGroup(g)}>
                      {T(`aero.group.${g}` as Key)}
                    </button>
                  ))}
                </div>
                <h3>{T("layers.ceiling")}</h3>
                <div className="bigval" aria-live="polite">FL {ceiling}</div>
                <input
                  type="range"
                  min={CEILING_FILTER.minFL}
                  max={CEILING_FILTER.maxFL}
                  step={CEILING_FILTER.stepFL}
                  value={ceiling}
                  onChange={(e) => setCeiling(Number(e.target.value))}
                />
              </>
            )}

            <button className="has-icon" onClick={() => { setDrawer(false); setMapHint(true); }}><Icon name="info" size={20} />{T("hint.again")}</button>

            <h3>{T("lay.credits")}</h3>
            <p className="src">
              {mapCredits({ base: "aero", relief: true }, true).join(" · ")}{" "}
              <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noreferrer">{T("lay.osmLicence")}</a>
            </p>
          </aside>
        )}

        <MapCredit key={credit} text={credit} />
        {screen !== "map" && (
          <section className={screen === "settings" ? "screen setpage" : "screen"} ref={screenRef}>
            <header className="screen-head">
              <Button icon="arrow-left" aria-label={T("back")} onClick={goBack} />
              <div className="sh-titles">
                <h2>
                  {screen === "soon" ? T(soonTitle) : bookFlight ? flightTitle(lang, flightOf(bookFlight), aptSet?.items ?? []) : routeDetail ? route.name : screen === "nav" && tab === 2 ? T("nav.fuel") : screen === "nav" && tab === 3 ? T("navasp.title") : screen === "nav" && tab === 4 ? "NOTAM" : screen === "nav" && tab === 1 ? T("nav.log") : aircraftDetail && ac.active ? ac.active.registration || ac.active.name : T(SCREEN_TITLE[screen] ?? "soon")}
                </h2>
                {screen === "wx" && tab < 2 && route && route.points.length > 0 && (() => {
                  const st = wxStart(route.departureMs, now);
                  return <div className="sh-sub">{route.name} · {st.kind === "planned" ? `${T("wxr2.departure")} ${localTime(st.startMs, now, lang)}` : T("wxr2.departureNow")}</div>;
                })()}
                {bookFlight && <div className="sh-sub">{flightSubtitle(lang, flightOf(bookFlight))}</div>}
                {aircraftDetail && tab === 0 && ac.active?.registration && <div className="sh-sub">{ac.active.name}</div>}
                {((aircraftDetail && tab === 1) || (screen === "nav" && (tab === 2 || tab === 3))) && route && (
                  <div className="sh-sub">{route.name}{navLog ? ` · ${formatQuantity("distance", prefs, navLog.totals.distance as number)} ${unitLabel("distance", prefs)}` : ""}</div>
                )}
              </div>
              {split && (
                <div className="sh-fold">
                  {routeSplit && editMode && <Button icon="circle-check" onClick={() => { setEditMode(false); setPanelFold(false); }}>{T("route.drawDone")}</Button>}
                  <Button icon={panelFold ? "chevron-up" : "chevron-down"} aria-label={T(panelFold ? "panel.open" : "panel.fold")} aria-expanded={!panelFold} onClick={() => setPanelFold(!panelFold)} />
                </div>
              )}
              {routeDetail && !panelFold && (isPreview || route.id !== activeRouteId
                ? <span className="pvbadge">{T("route.preview")}</span>
                : <span className="route-badge"><Icon name="route" size={16} />{T("nav.active")}</span>)}
            </header>
            {screen === "settings" ? (
              <div className="settings">
                {tab === 0 && (
                  <>
                    <SetGroup title={T("set.general")}>
                      <SetRow name={T("set.lang")} value={lang} onPick={toggleLang} options={[{ value: "fr", label: "Français" }, { value: "en", label: "English" }]} />
                      <SetRow name={T("set.theme")} value={theme} onPick={toggleTheme} options={[{ value: "day", label: T("theme.day"), icon: "sun" }, { value: "night", label: T("theme.night"), icon: "moon" }]} />
                      <SetRow name={T("set.figures")} value={figuresColor} onPick={(v) => { setFiguresColor(v); saveFiguresColor(v); }} options={[{ value: true, label: T("figures.color") }, { value: false, label: T("figures.mono") }]} />
                      <SetRow name={T("set.warning")} help={T("set.warningHelp")} value={!warningHidden} onPick={(v) => setWarningHidden(!v)} options={[{ value: true, label: T("set.warning.show") }, { value: false, label: T("set.warning.hide") }]} />
                    </SetGroup>
                    <SetGroup title={T("fp.title")}>
                      <SetRow name={T("fp.strip")} help={T("fp.setHelp")} value={flightProfile.on} onPick={(on) => setFlightProfile({ on })} options={[{ value: true, label: T("fp.on") }, { value: false, label: T("fp.off") }]} />
                      <SetRow name={T("fp.window")} value={flightProfile.windowIdx} onPick={(windowIdx) => setFlightProfile({ windowIdx })} options={windowOptionsFor(prefs).map((v, i) => ({ value: i as 0 | 1 | 2, label: `${v} ${unitLabel("distance", prefs)}` }))} />
                      <SetRow name={T("fp.showOutside")} value={flightProfile.showOutside} onPick={(showOutside) => setFlightProfile({ showOutside })} options={[{ value: true, label: T("fp.yes") }, { value: false, label: T("fp.no") }]} />
                    </SetGroup>
                    {INSTALL_DEVICE && (
                      <section className="set-panel">
                        <h3>{T("inst.set")}</h3>
                        <InstallSteps lang={lang} device={INSTALL_DEVICE} />
                      </section>
                    )}
                    <p className="muted small set-foot">{T("warning.body")}</p>
                  </>
                )}
                {tab === 1 && (
                  <SetGroup title={T("set.units")}>
                    <SetRow
                      name={T("units.preset")}
                      value={prefs.groundSpeed === "kt" && prefs.distance === "nm" && prefs.altitude === "ft" ? "aviation" : null}
                      onPick={() => { const next: UnitPrefs = { ...prefs, groundSpeed: "kt", distance: "nm", altitude: "ft" }; setPrefs(next); saveUnitPrefs(next); }}
                      options={[{ value: "aviation", label: T("units.aviation") }]}
                    />
                    {UNIT_ROWS.map(({ field, label }) => (
                      <SetRow<string>
                        key={field}
                        name={T(label)}
                        value={prefs[field]}
                        onPick={(v) => setUnit(field, v as UnitPrefs[typeof field])}
                        options={UNIT_CHOICES[field].map((choice) => ({
                          value: choice,
                          label: choice === "mag" || choice === "true" ? unitLabel(field as "track" | "bearing", { ...prefs, [field]: choice }, lang) : (UNIT_LABELS[choice] ?? choice),
                        }))}
                      />
                    ))}
                  </SetGroup>
                )}
                {tab === 2 && (
                  <>
                <LinkPanel
                  lang={lang}
                  config={link.config}
                  onConfig={link.setConfig}
                  conn={link.conn}
                  nowMs={now}
                  stats={{ lastMsgMs: link.decoder.lastMsgMs, messages: link.decoder.messages, badCrc: link.decoder.badCrc, flarmRx: link.decoder.flarmRx, targets: trafficView.length }}
                />
                  </>
                )}
                {tab === 3 && <BackupPanel lang={lang} />}
              </div>
            ) : screen === "data" ? (
              <div className="settings">
                <DataPanel lang={lang} pack={pack} weatherAtMs={weatherAt} nowMs={now} onRemovePackage={removeCountry} />
                <details className="foldsec rawbox"><summary>{T("dp.fonds")}</summary>
                <BaseMapPanel lang={lang} getViewBounds={() => mapApi.current?.getBounds() ?? null} routePoints={route?.points.map((x) => x.position) ?? []} position={fix?.position ?? null} />
                </details>
            <details className="foldsec rawbox">
              <summary>{T("dp.files")}</summary>
            <h3>{T("layers.maps")}</h3>
            {charts.length === 0 && <p className="muted">{T("layers.none")}</p>}
            {charts.map((c) => (
              <div className="chart-item" key={c.id}>
                <div className="overlay-item">
                  <span>{c.name}</span>
                  <ConfirmButton label={T("overlay.remove")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => dropChart(c.id)} />
                </div>
                <p className="muted small">
                  {c.info.tileCount} {T("chart.tiles")} · z{c.info.minZoom}–{c.info.maxZoom} · {(c.sizeBytes / 1048576).toFixed(0)} Mo
                </p>
                <button className="row" aria-pressed={c.visible} onClick={() => updateChart(c.id, { visible: !c.visible })}>
                  {c.visible ? T("chart.shown") : T("chart.hidden")}
                </button>
                <div className="stepper">
                  <span>{T("chart.zoomFrom")}</span>
                  <button aria-label="−" title="−" onClick={() => updateChart(c.id, { showFromZoom: Math.max(0, c.showFromZoom - 1) })}><Icon name="minus" size={20} /></button>
                  <b className="mono">{c.showFromZoom}</b>
                  <button aria-label="+" title="+" onClick={() => updateChart(c.id, { showFromZoom: Math.min(MAX_ZOOM, c.showFromZoom + 1) })}><Icon name="plus" size={20} /></button>
                </div>
                <div className="stepper">
                  <span>{T("chart.zoomTo")}</span>
                  <button aria-label="−" title="−" onClick={() => updateChart(c.id, { showToZoom: Math.max(0, c.showToZoom - 1) })}><Icon name="minus" size={20} /></button>
                  <b className="mono">{c.showToZoom}</b>
                  <button aria-label="+" title="+" onClick={() => updateChart(c.id, { showToZoom: Math.min(MAX_ZOOM, c.showToZoom + 1) })}><Icon name="plus" size={20} /></button>
                </div>
              </div>
            ))}
            <input ref={chartInput} type="file" hidden multiple accept=".mbtiles" onChange={(e) => void importCharts(e.target.files)} />
            <button className="row" disabled={chartBusy !== null} onClick={() => void chooseCharts()}>{T("chart.import")}</button>
            {lostCharts.map((r) => <button className="row" key={r.id} disabled={chartBusy !== null} onClick={() => void restoreLost(r)}>{T("chart.restore")} : {r.name}</button>)}
            <p className="muted small">{T("chart.formats")}</p>
            {chartBusy && <p className="muted small" role="status">{chartBusy}</p>}
            {chartNotice && <p className="error" role="alert">{T("chart.notPersisted")}</p>}
            {chartError && <p className="error" role="alert">{T("chart.error")} — {chartError}</p>}
            <h3>{T("tb.weather")}</h3>
            <WxImport lang={lang} busy={wxBusy} problems={wxProblems} onImport={(f) => void importWx(f)} />
            <h3>{T("aero.title")}</h3>
            {!aspSet && !aptSet && <p className="muted small">{T("aero.none")}</p>}
            {([[T("aero.airspaces"), aspSet], [T("aero.airfields"), aptSet]] as const).map(([label, set]) =>
              set ? (
                <p className="muted small" key={label}>
                  {label} : {set.meta.count} · {T("aero.exported")} {new Date(set.meta.exportedAtMs).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB")}
                  {set.meta.exactDate ? "" : ` ${T("aero.approx")}`}
                  {set.meta.skipped > 0 ? ` · ${set.meta.skipped} ${T("aero.skipped")}` : ""}
                </p>
              ) : null,
            )}
            {aspSet && (
              <>
                <p className="muted small infonote">
                  <Icon name="info" size={16} />{T("aero.airac")} : {airacCycleAt(new Date(now)).id}
                </p>
                {freshnessWarnings(datasetFreshness(new Date(aspSet.meta.exportedAtMs), new Date(now))).map((w, i) => (
                  <p className={i === 0 ? "muted small infonote" : "error"} key={i}>{i === 0 ? <Icon name="info" size={16} /> : null}{w}</p>
                ))}
              </>
            )}
            <input ref={aeroInput} type="file" hidden multiple accept=".json" onChange={(e) => void importAero(e.target.files)} />
            <button className="row" disabled={aeroBusy} onClick={() => aeroInput.current?.click()}>{T("aero.import")}</button>
            <p className="muted small">{T("aero.help")}</p>
            {aeroProblems.map((m, i) => (
              <p className="error" role="alert" key={i}>{T("aero.problem")} — {m}</p>
            ))}
                    {(aspSet || aptSet) && <ConfirmButton label={T("aero.remove")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => { for (const c of pack.installed.countries) pack.removePackage(c); removeAero(null); }} />}
            <p className="muted small">{T("aero.licence")}</p>
            <h3>{T("layers.overlays")}</h3>
            <ul>
              {overlays.map((o) => (
                <li key={o.id} className="overlay-item">
                  <span>{o.name}</span>
                  <ConfirmButton label={T("overlay.remove")} confirmLabel={T("tr.confirmDelete")} onConfirm={() => removeOverlay(o.id)} />
                </li>
              ))}
            </ul>
            <input
              ref={fileInput}
              type="file"
              hidden
              multiple
              accept=".geojson,.json,.kml,.zip"
              onChange={(e) => void importFiles(e.target.files)}
            />
            <button className="row" onClick={() => fileInput.current?.click()}>{T("overlay.import")}</button>
            <p className="muted small">{T("overlay.formats")}</p>
            {overlayError && <p className="error" role="alert">{T("overlay.error")} — {overlayError}</p>}
                </details>
                <DataFoot lang={lang} pack={pack} />
              </div>
            ) : screen === "wx" && tab !== 1 ? (
              (() => {
                const common = wxCommon();
                return tab === 0 ? <RouteWxTab {...common} /> : <StationsTab {...common} />;
              })()
            ) : screen === "nav" && tab === 2 ? (
              <FuelTab
                lang={lang}
                prefs={prefs}
                active={ac.active}
                loads={ac.loads}
                fuel={fuelSheet}
                plan={ac.plan}
                onPlan={ac.updatePlan}
                onLoads={(l) => ac.active && ac.setLoads(ac.active.id, l)}
                onOpenSheet={() => { open("aircraft"); if (ac.active) setAcView("detail"); }}
              />
            ) : screen === "nav" && tab === 3 ? (
              <SpacesTab
                lang={lang}
                prefs={prefs}
                route={route}
                hits={routeSpaces}
                hasAero={aspSet !== null}
                navLog={navLog}
                nowMs={now}
                exportedAtMs={aspSet?.meta.exportedAtMs ?? null}
                cursorM={cursorM}
                onCursor={cursorFromProfile}
                aircraftM={aircraftM}
                onFillAltitudes={fillAltitudes}
              />
            ) : screen === "nav" && tab === 4 ? (
              <NotamTab
                lang={lang}
                route={route}
                airfields={aptSet?.items ?? []}
                set={notamSet}
                nowMs={now}
                window={flightWindow(route, now)}
                busy={notamRelay.busy || !notamReady}
                failed={notamRelay.failed}
                onRefresh={notamRelay.refresh}
                onOpenData={() => open("data")}
                onDrawRoute={() => { open("map"); setEditMode(true); }}
                onImportText={importNotamText}
                onClearManual={() => { const parts = notamRef.current?.parts ?? []; void putNotams(parts.length > 0 ? buildSet(parts, [], Date.now()) : null); }}
              />
            ) : screen === "wx" && tab === 1 ? (
              <WindsTab
                lang={lang}
                prefs={prefs}
                route={route}
                gps={fix && status !== "lost" ? fix.position : null}
                tasMps={logTas}
                startMs={wxStart(route?.departureMs ?? null, now).startMs}
                onFillAltitudes={() => { open("nav"); fillAltitudes(); }}
                onOpenAircraft={() => open("aircraft")}
                nowMs={now}
                forecasts={windForecasts}
                busy={windBusy}
                error={windError}
                onLoad={(pts) => void loadWinds(pts)}
                onApply={applyRouteWinds}
              />
            ) : screen === "nav" && tab <= 1 ? (
              <NavScreen
                tab={tab}
                onGoRoutes={() => { setTab(0); setRouteView("list"); }}
                routeView={routeView}
                onRouteView={setRouteView}
                onUndoable={offerUndo}
                aircraftList={ac.list}
                aircraft={ac.active}
                navLog={navLog}
                fuel={fuelSheet}
                vpOver={vpOver}
                onVpOver={setVpOver}
                onOnboard={setOnboard}
                onSelectAircraft={(id) => { ac.select(id); pushAircraftPerf(ac.list.find((x) => x.id === id) ?? null); }}
                onGoAircraft={() => open("aircraft")}
                onAutoWind={autoWinds}
                windForecasts={windForecasts}
                onLoadWinds={(pts) => void loadWinds(pts)}
                windsBusy={windBusy}
                autoWindBusy={autoWindBusy}
                takeoffMs={recorder.takeoffMs}
                lang={lang}
                prefs={prefs}
                route={route}
                routes={routes}
                perf={perf}
                date={new Date(now)}
                importError={routeImportError}
                onPerf={(p2) => { setPerf(p2); savePerf(p2); }}
                onRoute={putRoute}
                onNewRoute={() => { createRoute(); setRouteView("detail"); }}
                activeRouteId={activeRouteId}
                isPreview={isPreview}
                onOpenRoute={(id) => { openRoute(id); setRouteView("detail"); }}
                onActivate={requestActivate}
                onDeactivate={deactivate}
                onDuplicate={duplicateRoute}
                onReverseRoute={reverseRouteById}
                onDeleteRoute={removeRoute}
                onImportFile={(f) => void importRouteFile(f)}
                onDirect={(i) => { pickRoutePoint(i); open("map"); }}
                airspaces={visibleAirspaces}
                hasAero={aspSet !== null}
                airfields={aptSet?.items ?? []}
                targetIndex={adhoc || isPreview ? null : targetIndex}
                onDrawOnMap={() => { setEditMode(true); setPanelFold(true); }}
                onDossier={() => void makeDossier()}
                onShowRoute={() => { setFollow(false); setFit((f) => ({ nonce: f.nonce + 1, force: true })); open("map"); }}
              />
            ) : screen === "aircraft" && !(aircraftDetail && tab === 1) ? (
              <AircraftTab
                lang={lang}
                prefs={prefs}
                aircraft={ac.list}
                active={ac.active}
                editing={aircraftDetail}
                onEdit={() => { setTab(0); setAcView("detail"); }}
                onDone={goBack}
                onSelect={(id) => { ac.select(id); pushAircraftPerf(ac.list.find((x) => x.id === id) ?? null); }}
                onPut={(a) => { ac.put(a); if (a.id === ac.activeId) pushAircraftPerf(a); }}
                onRemove={ac.remove}
                onUndoable={offerUndo}
              />
            ) : screen === "aircraft" ? (
              <BalanceTab
                lang={lang}
                prefs={prefs}
                active={ac.active}
                loads={ac.loads}
                fuel={fuelSheet}
                onLoads={(l) => ac.active && ac.setLoads(ac.active.id, l)}
                onOpenSheet={() => setTab(0)}
              />
            ) : screen === "docs" ? (
              <DocsTab lang={lang} docs={docs.list} airfields={aptSet?.items ?? []} routePoints={route?.points ?? []} wide={wide} openId={openDocId} onOpen={setOpenDocId} onPut={docs.put} onRemove={docs.remove} onDownloadVac={async (icao, onText) => { const ds = await downloadVacs(icao, onText); if (ds.length === 0) throw new Error(T("ad.vacNone")); for (const d of ds) docs.put(d); }} />
            ) : screen === "traces" ? (
              <Logbook
                lang={lang}
                nowMs={now}
                recording={recorder.recording}
                airfields={aptSet?.items ?? []}
                aircraft={ac.list}
                selected={bookFlight?.id ?? null}
                onSelect={(id) => { setBookView(id ?? "list"); screenRef.current?.scrollTo(0, 0); }}
                onStartRec={recorder.start}
                onStopRec={recorder.stop}
                prefs={prefs}
                tracks={recorder.tracks}
                activeId={recorder.activeId}
                replay={replay}
                onReplay={setReplay}
                onShowOnMap={() => { open("map"); setFollow(false); }}
                onRemove={recorder.remove}
                onUpdate={recorder.update}
              />
            ) : (
              <p className="muted">{T("soon")}</p>
            )}
            {tabs && tabs.length > 1 && (
              <nav className="tabs">
                {tabs.map((k, i) => (
                  <button key={k} className="tabbtn" aria-current={tab === i ? "page" : undefined} onClick={() => setTab(i)}>
                    {TAB_ICON[k] && <Icon name={TAB_ICON[k] as IconName} size={20} />}
                    <span>{T(k)}</span>
                  </button>
                ))}
              </nav>
            )}
          </section>
        )}
      </div>

      {bar === "line" && (
        <button className={stale ? "flightline stale" : "flightline"} aria-label={`${T("fl.back")} : ${lineCells.map((c) => `${c.label} ${c.value} ${c.unit ?? ""}`).join(", ")}`} onClick={() => open("map")}>
          {status === "lost" ? (
            <b className="fl-lost"><Icon name="triangle-alert" size={20} />{T("gps.chip.lost")}</b>
          ) : (
            lineCells.map((c) => <span key={c.key} className={c.key === "wpt" ? "fl-next" : undefined}>{c.value}{c.unit && <small>{c.unit}</small>}</span>)
          )}
          <Icon name="chevron-right" size={20} />
        </button>
      )}
      {bar === "none" && <div className="safebottom" />}
      {bar === "grid" && <footer
        className={stale ? "datagrid stale" : "datagrid"}
        onPointerDown={(e) => { barSwiped.current = false; barDrag.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={(e) => {
          const d = barDrag.current;
          barDrag.current = null;
          if (d && isBarSwipe(e.clientX - d.x, e.clientY - d.y)) { barSwiped.current = true; swapBar(); }
        }}
        onPointerCancel={() => { barDrag.current = null; }}
        onClickCapture={(e) => { if (barSwiped.current) { barSwiped.current = false; e.stopPropagation(); } }}
      >
        {stale && fix && <div className="staleage" role="status">{T("gps.age")} {Math.max(0, Math.round((now - fix.timeMs) / 1000))} s</div>}
        {barCells.map((c, i) => {
          const body = (
            <>
              <div className="label">
                <span>{c.label}</span>
                {c.unit && <span>{c.unit}</span>}
              </div>
              <div className="value">{c.value}</div>
              {c.sub && <div className="sub">{c.sub}</div>}
            </>
          );
          return c.id ? (
            <button className="cell" key={i} aria-pressed={cellSheet === c.id} onClick={() => openCell(c.id as CellId)}>
              {body}
            </button>
          ) : c === cells[2] ? (
            <button className="cell" key={i} aria-pressed={directOpen} aria-label={`${c.label} : ${c.value}. ${T("direct.title")}`} onClick={() => { const was = directOpen; closePanels(); setDirectOpen(!was); }}>
              {body}
            </button>
          ) : (
            <div className="cell" key={i}>{body}</div>
          );
        })}
        <button className="bardots" aria-label={`${T("bar.swap")} (${barSet + 1}/2)`} title={T("bar.swap")} onClick={swapBar}>{[0, 1].map((i) => <i key={i} className={i === barSet ? "on" : ""} />)}</button>
      </footer>}
    </div>
  );
}
