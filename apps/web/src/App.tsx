import { OldTownTools, OLD_TOWN, canRenderMap } from "./components/OldTownTools";
import { currentRisk, currentRivers } from "./lib/regionalEvidence";
import { latestDwrReports, isObservationTier, selectFloodGauge, floodSourceCoverage, hasDwrClassification, hasRainReading, hasRiverReading } from "@nst/shared";
import { geometryRequest } from "./hooks/geometryRequest";
import { validGeoAsset } from "./lib/geoAsset";
import { isCurrentObservation } from "@nst/shared";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, memo, type ReactNode } from "react";
import DeckGL from "@deck.gl/react";
import type { Layer, ControllerProps, Viewport } from "@deck.gl/core";
import { FlyToInterpolator, LinearInterpolator, AmbientLight, DirectionalLight, LightingEffect } from "@deck.gl/core";
import { Map as MapLibreMap, type MapRef } from "react-map-gl/maplibre";
import * as maplibregl from "maplibre-gl";
import mapLibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { hasGoogleKey } from "./lib/googleKey";
import type { Feature, FeatureCollection, LineString, MultiLineString, Point, Polygon, MultiPolygon } from "geojson";
import { NST } from "@nst/shared";
import type {
  AcademicSnapshot,
  AirQualityPoint,
  CampusZoneCollection,
  ExecutiveSnapshot,
  IncidentFeature,
  IntelligenceItem,
  MarketSnapshot,
  PrecipNowcast,
  ZonePrecipNowcast,
  BasinWaterBalance,
  WrfRainDay,
  WrfRainGrid,
  WeatherSnapshot,
  GistdaPoi,
  GistdaSolarBuilding,
  GistdaLandUse,
  ConflictIncident,
  FloodGauge,
  DamStatus,
  WaterGauge,
  RainfallStation,
  EwsStation,
  RidReservoir,
  FlightFids,
  WaterwayFeature,
  NationalFloodProneFeed,
  HistoricalRainfallRecord,
  UnositRecord,
  SouthernFloodRiskFeed,
  SouthernRiverCascadeFeed,
  FloodRiskVillage,
  DamageHotspotSummary,
} from "@nst/shared";

import { resourceDemand } from "./hooks/resourceDemand";
import { useFeed } from "./hooks/useFeed";
import { buildTrafficSamples, type RoadProps } from "./sim/trafficSim";
import {
  buildingRoofsLayer,
  buildingsLayer,
  campusBoundaryLayer,
  cctvLayer,
  cctvPulseLayer,
  devicePresenceLayer,
  himawariInfraredLayer,
  terrain3dLayer,
  type TerrainGrid,
  waqiAirFieldLayer,
  esriSatelliteLayer,
  gibsLayer,
  googleTilesLayer,
  incidentLayer,
  trafficHeatmapLayer,
  transitStationsLayer,
  transitLinesLayer,
  roadNetworkLayer,
  maritimeOverlayLayer,
  portInfrastructureLayer,
  ferryTerminalsLayer,
  navigationAidsLayer,
  datagoPointsLayer,
  distanceGridLayer,
  distanceGridLabelsLayer,
  civicPointsLayer,
  waterwaysLayer,
  floodRiskOverlayLayer,
  fisheriesLayer,
  nationalWaterwaysLayer,
  unosatExposureLayer,
  floodRiskLayer,
  templeSpiresLayer,
  oldTownDistrictLayer,
  type HeritageFeatureProps,
  CIVIC_PALETTE,
  type CivicKind,
  type DatagoPoint,
  type BuildingProperties,
  type CctvCamera,
  type ShuttleVehicle,
  type StationProps,
  type TransitLineProps,
  type ClassifiedRoadProps,
  trafficDensityFallbackLayer,
  gistdaPoiLayer,
  air4thaiLayer,
  airPm25HeatmapLayer,
  airPm25DensityFallbackLayer,
  gistdaSolarLayer,
  gistdaLandUseLayer,
  newsPinsLayer,
  ringRoadsLayer,
  riverBufferLayer,
  floodGaugesLayer,
  watershedNodesLayer,
  etaArcRingsLayer,
  flowInfoGraphicLayer,
  floodStoryLayer,
  ffpiPinsLayer,
  waterSystemPictureLayer,
  metroRouteLayer,
  mahatat3DLayer,
  MAHATAT_CENTER,
  districtBoundariesLayer,
  hydroFlowArrowsLayer,
  mountainIconLayer,
  bayIconLayer,
  namedCanalsLayer,
  regionalRiversLayer,
  historicalFloodsLayer,
  provincialRoadsLayer,
  cityPoisLayer,
  waterGaugesLayer,
  waterLevelHeatmapLayer,
  waterLevelDensityFallbackLayer,
  rainStationsLayer,
  ewsStationsLayer,
  thaDeeFlowPath,
  damStatusLayer,
  conflictIncidentsLayer,
  conflictChoroplethLayer,
  povertyChoroplethLayer,
  securityNewsLayer,
  alphaEarthLandcoverLayer,
  alphaEarthFloodProneLayer,
  floodMarksLayer,
  streetFloodLayer,
  wrfRainGridLayer,
  southProvinceWatchLayer,
  levelPostsLayer,
  evacVillagesLayer,
  floodExtentLayer,
  southRiverCascadeLayer,
  type FloodMarkProps,
  type RoadLevelProps,
} from "./map/layers";
import { useTile3DLayer } from "./map/Tile3DLayer";
import { useGoogleTileSession } from "./hooks/useGoogleTileSession";
import { googleTileTemplate } from "./lib/googleTiles";
import { ALL_LAYERS, LENSES, SATELLITE_BASE_LAYERS, layerCanEnable, enforceLayerExclusivity, exclusiveGroupOf, type LayerId, type LensId, type MapViewState } from "./map/presets";
import { CityFlyover } from "./components/CityFlyover";
import { CITY_FLYOVER } from "./data/cityFlyover";
import { aerialRoofsLayer } from "./map/aerialRoofsLayer";
import { TileLayer } from "@deck.gl/geo-layers";
import { buildScenarioIndex, floodScenarioStats } from "./lib/floodScenario";
import {
  MAP_DEVICE_PIXELS,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  MAP_SCROLL_ZOOM,
} from "./map/camera";

import { TopBar } from "./components/TopBar";
import { MapCompass } from "./components/MapCompass";
import { MapLegend } from "./components/MapLegend";
import { LayerPalette, type LayerStatus } from "./components/LayerPalette";
import { KpiStrip } from "./components/KpiStrip";
import { PmcuBrief } from "./components/PmcuBrief";
import { NewsDesk } from "./components/NewsDesk";
import { FacebookPanel } from "./components/FacebookPanel";
import { WaterPanel, type ReservoirStatus } from "./components/WaterPanel";
import { ProvincialKPIs, type ProvincialKPIs as ProvincialKPIsType } from "./components/ProvincialKPIs";
import { TourismVisitorsPanel, type TourismFeedRecord } from "./components/TourismVisitorsPanel";
import { LocalCatalogPanel, type LocalCatalogEntry } from "./components/LocalCatalogPanel";
import { DamageHotspotPanel } from "./components/DamageHotspotPanel";
import { FloodRiskPanel } from "./components/FloodRiskPanel";
import { EarthAlphaBrief } from "./components/EarthAlphaBrief";
import { FloodBrief } from "./components/FloodBrief";
import { FloodAnalysisPanel } from "./components/FloodAnalysisPanel";
import { FloodPosture } from "./components/FloodPosture";
import { SouthernFloodIntel } from "./components/SouthernFloodIntel";
import { UpstreamWatershed } from "./components/UpstreamWatershed";
import { FloodCommand } from "./components/FloodCommand";
import { WaterBalancePanel } from "./components/WaterBalancePanel";
import { WaterNetwork } from "./components/WaterNetwork";
import { FlightsPanel } from "./components/FlightsPanel";
// Heavy modals — lazy-loaded so they're excluded from the initial bundle.
// Each loads only on first open; subsequent opens are instant (module cached).
const SourceCatalog = lazy(() => import("./components/SourceCatalog").then((m) => ({ default: m.SourceCatalog })));
const Manual = lazy(() => import("./components/Manual").then((m) => ({ default: m.Manual })));
const FloodKnowledge = lazy(() => import("./components/FloodKnowledge").then((m) => ({ default: m.FloodKnowledge })));
const Whitepaper = lazy(() => import("./components/Whitepaper").then((m) => ({ default: m.Whitepaper })));
const SheetsPanel = lazy(() => import("./components/SheetsPanel").then((m) => ({ default: m.SheetsPanel })));
const SituationDigest = lazy(() => import("./components/SituationDigest").then((m) => ({ default: m.SituationDigest })));
const AtlasView = lazy(() => import("./components/atlas/AtlasView").then((m) => ({ default: m.AtlasView })));
const Heritage3DDemo = lazy(() => import("./components/Heritage3DDemo").then((m) => ({ default: m.Heritage3DDemo })));
const FloodOpsBoard = lazy(() => import("./components/FloodOpsBoard").then((m) => ({ default: m.FloodOpsBoard })));
const PlatformView = lazy(() => import("./components/platform/PlatformView").then((m) => ({ default: m.PlatformView })));
const ShortcutsDialog = lazy(() => import("./components/ShortcutsDialog").then((m) => ({ default: m.ShortcutsDialog })));

// Inline the SheetsPanel URL check so we don't eagerly load the whole module.
const SHEETS_STORAGE_KEY = "nst:sheets-url-v1";
import { AqiBadge, type AqiTrend } from "./components/AqiBadge";
import { BuildingCard } from "./components/BuildingCard";
import type { CameraWaterSignal } from "./components/CameraWaterWatch";
import { CctvStreamModal } from "./components/CctvStreamModal";
import { CctvDirectory } from "./components/CctvDirectory";
import { CvGaugePanel } from "./components/CvGaugePanel";
import { CameraEyes } from "./components/CameraEyes";
import { frameCityAndWorstGauge } from "./lib/mapFraming";
import { buildSituationHeadline } from "./lib/situationHeadline";
import { useLocale } from "./hooks/useLocale";
import { sectionVisible } from "./lib/railSections";
import { useGaugeWatch } from "./hooks/useGaugeWatch";
import { CctvCommandCenter } from "./components/CctvCommandCenter";
import { RailSection } from "./components/RailSection";
import { WeatherPanel } from "./components/WeatherPanel";
import { prefersReducedMotion } from "./hooks/usePrefersReducedMotion";
import { IncidentCard } from "./components/IncidentCard";
import { BuildingSearch } from "./components/BuildingSearch";
import { BasemapSelect, TerrainSource, type Basemap } from "./components/BasemapSelect";
import { contourLayers, contourSource, reliefSource, useContourOverviewLabels } from "./map/terrainReference";
import { areas, terrainAssets } from "./lib/floodMapEvidence";
import { MapOverlayControls } from "./components/MapOverlayControls";
import { WorldStrip } from "./components/WorldStrip";
import { TrendsPanel, type TrendsSnapshot } from "./components/TrendsPanel";
import { useWorldWeather } from "./hooks/useWorldWeather";
import { SpeedTestPanel } from "./components/SpeedTestPanel";
import { DeviceCheckIn } from "./components/DeviceCheckIn";
import { useSystemHealth } from "./hooks/useSystemHealth";
import { MobileNav, type MobilePanel } from "./components/MobileNav";
import { ChatBox } from "./components/ChatBox";
import { LiveCascadeReadout } from "./components/LiveCascadeReadout";
import { FloodStoryCard } from "./components/FloodStoryCard";
import { FlashFloodAlert } from "./components/FlashFloodAlert";
import { MetroInfographic } from "./components/MetroInfographic";
import { TopStationsRail } from "./components/TopStationsRail";
import { rankFfpi } from "./lib/flashFlood";
import { PredictivePanel, METRIC_LAYER_MAP, METRIC_LABEL, type ForecastMetric } from "./components/PredictivePanel";
import { ExecutiveBriefing } from "./components/ExecutiveBriefing";
import { API_BASE } from "./lib/apiBase";
import { summarizeWatershed, summarizeCityInflow, isThaDeeZone, worstStatus, ZONE_STATUS_RGB } from "./lib/watershed";
import {
  prepareRiverArrows,
  riverFlowWidthLayer,
  riverTypographyData,
  riverTypographyLayer,
  type WaterwayArrowProps,
  type PreparedRiver,
} from "./map/riverArrows";
import { buildSensorInsights } from "./lib/sensorInsights";
import { SensorInsightsPanel } from "./components/SensorInsightsPanel";
import { SensorSituationBoard } from "./components/SensorSituationBoard";
import { useFlowAnimation } from "./map/useFlowAnimation";
import { useRainRadar } from "./map/useRainRadar";
import { useWaterwayFlow } from "./map/useWaterwayFlow";
import { isTrunkWaterway, stitchThaDeePath, THA_DEE_WAY_IDS, type WaterwayFeature as ThaDeeWaterwayFeature } from "./lib/thaDee";
import type { GistdaLevelPost, GistdaFloodExtentTambon } from "@nst/shared";
import { LevelWatchPanel } from "./components/LevelWatchPanel";
import { SituationHeadline } from "./components/SituationHeadline";
import { EvacuationPanel } from "./components/EvacuationPanel";
import { rankEvacuation, summarizeEvacuation, villageLabel, type EvacData, type EvacRow } from "./lib/evacPriority";
import type { NasaEarthReadings, FacebookPost } from "@nst/shared";
import { useDevicePresence } from "./hooks/useDevicePresence";
import { useIsMobile } from "./hooks/useMediaQuery";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { useTheme } from "./hooks/useTheme";

/**
 * Basemap — CARTO no-labels at the bottom, labels rendered on TOP via a
 * separate raster source so deck.gl context layers can interleave between
 * them. Theme-aware: dark → carto dark + deep navy ocean tint;
 * light → carto positron-light + pale sky-blue ocean tint.
 */
// GIBS satellite layer catalog — each product maps to a deck.gl gibsLayer()
// (TileLayer + BitmapLayer) in the layers useMemo below. MapLibre raster
// <Source> overlays don't paint in this <DeckGL><Map> setup, so GIBS rides
// deck.gl's canvas alongside terrain/Himawari/Esri/Google.
const GIBS_LAYERS: Array<{
  id: string;
  product: string;
  level: number;
  format: "jpg" | "png";
  opacity: number;
}> = [
  { id: "satellite-true-color",         product: "MODIS_Terra_CorrectedReflectance_TrueColor",    level: 9, format: "jpg", opacity: 0.85 },
  { id: "satellite-viirs-truecolor",     product: "VIIRS_NOAA20_CorrectedReflectance_TrueColor",   level: 9, format: "jpg", opacity: 0.85 },
  { id: "satellite-night",               product: "VIIRS_SNPP_DayNightBand_ENCC",                  level: 8, format: "png", opacity: 0.85 },
  { id: "satellite-imerg",               product: "IMERG_Precipitation_Rate_30min",                level: 6, format: "png", opacity: 0.75 },
  { id: "satellite-ndvi",                product: "MODIS_Terra_NDVI_8Day",                         level: 9, format: "png", opacity: 0.70 },
  { id: "satellite-lst",                 product: "MODIS_Terra_Land_Surface_Temp_Day",             level: 7, format: "png", opacity: 0.70 },
  { id: "satellite-aerosol",             product: "MODIS_Combined_Value_Added_AOD",                level: 7, format: "png", opacity: 0.70 },
  { id: "satellite-no2",                 product: "OMI_Nitrogen_Dioxide_Tropo_Column",             level: 6, format: "png", opacity: 0.70 },
  // NOTE: MODIS_Combined_Flood_3-Day is EPSG:4326-only on GIBS — it 400s on our
  // web-mercator (3857) map, so it's dropped. Flood is covered by the AlphaEarth
  // flood-prone layer + flood-risk polygons + river buffer + IMERG rainfall.
];

// Emit the module worker and its imports; MapLibre's relative default points
// at a nonexistent asset after Vite bundles the main library.
maplibregl.setWorkerUrl(mapLibreWorkerUrl);

function basemapStyle(theme: "dark" | "light", terrain: boolean): maplibregl.StyleSpecification {
  const baseSlug = theme === "dark" ? "World_Dark_Gray_Base" : "World_Light_Gray_Base";
  const labelsSlug = theme === "dark" ? "World_Dark_Gray_Reference" : "World_Light_Gray_Reference";
  const oceanBg = theme === "dark" ? "#031730" : "#E0F2FE";
  const baseOpacity = theme === "dark" ? 0.78 : 0.92;
  const labelOpacity = theme === "dark" ? 0.85 : 0.90;
  const origin = window.location.origin;
  return {
    version: 8,
    sources: {
      ...(terrain ? {
        relief: reliefSource(origin),
        contours: contourSource(origin),
        "terrain-subbasins": { type: "geojson" as const, data: terrainAssets + "/subbasins.geojson" },
      } : {}),
      "carto-base": {
        type: "raster",
        tiles: [
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${baseSlug}/MapServer/tile/{z}/{y}/{x}`,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${baseSlug}/MapServer/tile/{z}/{y}/{x}`,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${baseSlug}/MapServer/tile/{z}/{y}/{x}`,
        ],
        tileSize: 256,
        attribution: "Esri, HERE, Garmin · © OpenStreetMap",
        maxzoom: 16,
      },
      "carto-labels": {
        type: "raster",
        tiles: [
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${labelsSlug}/MapServer/tile/{z}/{y}/{x}`,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${labelsSlug}/MapServer/tile/{z}/{y}/{x}`,
          `https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/${labelsSlug}/MapServer/tile/{z}/{y}/{x}`,
        ],
        tileSize: 256,
        maxzoom: 16,
      },
    },
    layers: [
      { id: "ocean-bg", type: "background", paint: { "background-color": oceanBg } },
      { id: "basemap", type: "raster", source: "carto-base", paint: { "raster-opacity": baseOpacity } },
      ...(terrain ? ([
        { id: "terrain-relief", type: "raster", source: "relief", paint: {
          "raster-opacity": theme === "dark" ? .72 : .93,
          "raster-brightness-max": theme === "dark" ? .49 : 1,
        } },
        { id: "terrain-subbasins", type: "line", source: "terrain-subbasins", minzoom: 9, paint: {
          "line-color": theme === "dark" ? "#c3acd8" : "#69617a", "line-opacity": .65,
          "line-dasharray": [4, 3], "line-width": 1.15,
        } },
      ] satisfies maplibregl.LayerSpecification[]) : []),
      { id: "labels-top", type: "raster", source: "carto-labels", paint: { "raster-opacity": labelOpacity } },
      ...(terrain ? contourLayers(theme === "dark") : []),
    ],
  };
}

function normalizeProperties<T extends { features?: Array<{ properties?: object | null }> }>(data: T): T {
  if (data && Array.isArray(data.features)) {
    for (const f of data.features) {
      if (f.properties === null || f.properties === undefined) {
        (f as Record<string, unknown>).properties = {};
      }
    }
  }
  return data;
}

// One flaky-4G dropout must not silently disable a feature for the whole
// session (a dead 2.1 MB road-levels fetch would kill the flood scenario
// with no error and no retry). Attempts back off 2s → 8s → 20s, then give up.
const GEO_RETRY_DELAYS_MS = [2_000, 8_000, 20_000];

/** Fetch a static geo asset. Pass `null` to skip (lazy-gated heavy assets —
 *  the fetch starts when the path becomes non-null and is cached by the
 *  browser thereafter). Retries transient failures with backoff. */
type AssetStatus = "loading" | "ready" | "unavailable";
function useGeoJson<T extends { features?: Array<{ properties?: object | null }> }>(path: string | null, onStatus?: (status: AssetStatus) => void) {
  const [asset, setAsset] = useState<{ path: string; data: T } | null>(null);
  useEffect(() => {
    if (!path || asset?.path === path) return;
    onStatus?.("loading");
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const attempt = (n: number) => {
      const { url, cache } = geometryRequest(path, n > 0);
      fetch(url, { cache, signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(10_000)]) })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((j) => {
          if (!validGeoAsset(j, path)) throw new Error("Invalid geographic asset");
          if (ctrl.signal.aborted) return;
          setAsset({ path, data: normalizeProperties(j as T) });
          onStatus?.("ready");
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          if (n < GEO_RETRY_DELAYS_MS.length) {
            timer = setTimeout(() => attempt(n + 1), GEO_RETRY_DELAYS_MS[n]);
          } else onStatus?.("unavailable");
        });
    };
    attempt(0);

    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [path, onStatus, asset]);
  return asset && (!path || path === asset.path) ? asset.data : null;
}


// Mounted by the expanded rail section only. The map shares the UNOSAT poll.
function FloodHistory() {
  const historicalRainfall = useFeed<HistoricalRainfallRecord>(`${API_BASE}/api/rainfall/historical`, 24 * 60 * 60_000);
  const nationalFloodProne = useFeed<NationalFloodProneFeed>(`${API_BASE}/api/flood/national-prone`, 24 * 60 * 60_000);
  const unosatExposure = useFeed<UnositRecord>(`${API_BASE}/api/flood/unosat-2021`, 7 * 24 * 60 * 60_000);
  return (
    <FloodAnalysisPanel
      rainfall={historicalRainfall.data[0] ?? null}
      rainfallAge={historicalRainfall.ageMinutes}
      rainfallFallback={historicalRainfall.fallbackTier}
      floodProne={nationalFloodProne.data[0] ?? null}
      unosat={unosatExposure.data[0] ?? null}
      unosatAge={unosatExposure.ageMinutes}
      unosatFallback={unosatExposure.fallbackTier}
    />
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const MemoTopBar = memo(TopBar);
const MemoLayerPalette = memo(LayerPalette);
const MemoKpiStrip = memo(KpiStrip);
const MemoPmcuBrief = memo(PmcuBrief);
// Neutral architectural lighting, not a real-time solar simulation.
const MAP_LIGHTS = [new LightingEffect({
  ambient: new AmbientLight({ color: [255, 255, 255], intensity: .9 }),
  key: new DirectionalLight({ color: [255, 250, 240], intensity: 1.15, direction: [-2, -3, -4] }),
})];
const MemoWorldStrip = memo(WorldStrip);
const MemoPredictivePanel = memo(PredictivePanel);
const MemoTrendsPanel = memo(TrendsPanel);
const MemoExecutiveBriefing = memo(ExecutiveBriefing);

export default function App({ onFlip }: { onFlip?: () => void } = {}) {
  const { theme, toggle: toggleTheme } = useTheme();
  const { health: systemHealth, error: systemHealthError } = useSystemHealth(60_000);
  // Municipal boundary for Nakhon Si Thammarat, from /geo/nst/boundary.geojson.
  const campus = useGeoJson<CampusZoneCollection>("/geo/nst/boundary.geojson");
  const buildings = useGeoJson<FeatureCollection<Polygon | MultiPolygon, BuildingProperties>>(
    "/geo/nst/buildings.geojson",
  );
  // Computed once at mount — feeds traffic simulation; no longer interactive
  const [hour] = useState<number>(() => new Date().getHours());
  const [isWeekend] = useState<boolean>(() => {
    const d = new Date().getDay();
    return d === 0 || d === 6;
  });

  // Lens + per-layer toggles
  const [lens, setLens] = useState<LensId>("operations");
  const [mapViewState, setMapViewState] = useState<MapViewState>({ kind: "lens", lensId: "operations" });
  const [enabledLayers, setEnabledLayers] = useState<Set<LayerId>>(
    () => enforceLayerExclusivity(LENSES.find((l) => l.id === "operations")!.layers.filter((id) => layerCanEnable(id))),
  );
  type ViewMode = "2D" | "3D";
  const [viewMode, setViewMode] = useState<ViewMode>("2D");
  const is3D = viewMode === "3D";
  const [oldTown, setOldTown] = useState(false);
  const [mapSupported] = useState(canRenderMap);
  const townZoom = useRef<HTMLOutputElement>(null);
  const pendingTown = useRef(false);
  const updateScale = useCallback((zoom: number) => {
    const el = townZoom.current;
    const label = zoom.toFixed(1).replace(/\.0$/, "");
    if (el && el.value !== label) el.value = label;
  }, []);
  const relief = is3D && enabledLayers.has("terrain-3d");
  const [terrainGrid, setTerrainGrid] = useState<TerrainGrid | null>(null);
  useEffect(() => {
    if (!relief || terrainGrid) return;
    const controller = new AbortController();
    const { url, cache } = geometryRequest("/geo/nst/terrain-grid.json", false);
    fetch(url, { cache, signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((g: TerrainGrid | null) => { if (!controller.signal.aborted && g?.cells?.length) setTerrainGrid(g); })
      .catch(() => {});
    return () => controller.abort();
  }, [relief, terrainGrid]);
  const transitStations = useGeoJson<FeatureCollection<Point, StationProps>>(
    enabledLayers.has("transit-stations") ? "/geo/nst/transit-stations.geojson" : null,
  );
  const transitLines = useGeoJson<FeatureCollection<LineString, TransitLineProps>>(
    enabledLayers.has("transit-lines") ? "/geo/nst/transit-lines.geojson" : null,
  );
  const terrainOn = enabledLayers.has("satellite-terrain");
  const basemap: Basemap = terrainOn ? "terrain" : enabledLayers.has("satellite-esri") ? "aerial"
    : SATELLITE_BASE_LAYERS.some(id => (id !== "terrain-3d" || is3D) && enabledLayers.has(id)) ? "other" : "streets";
  const mapStyle = useMemo(() => basemapStyle(theme, terrainOn), [theme, terrainOn]);
  const terrainLabels = useContourOverviewLabels(terrainOn);
  const [terrainUnavailable, setTerrainUnavailable] = useState(false);
  useEffect(() => { if (!terrainOn) setTerrainUnavailable(false); }, [terrainOn]);
  const changeBasemap = useCallback((base: Exclude<Basemap, "other">) => {
    setEnabledLayers(previous => {
      const next = new Set([...previous].filter(id => !SATELLITE_BASE_LAYERS.includes(id)));
      if (base === "terrain") next.add("satellite-terrain");
      if (base === "aerial") next.add("satellite-esri");
      return next;
    });
  }, []);
  const isSubstructure = false;

  const [infillStatus, setInfillStatus] = useState<AssetStatus>("loading");
  const infillBuildings = useGeoJson<FeatureCollection<Polygon | MultiPolygon, BuildingProperties>>(
    is3D && enabledLayers.has("municipality-buildings") ? "/geo/nst/buildings-infill.geojson" : null, setInfillStatus,
  );
  const cityBuildings = useMemo(() => buildings ? {
    ...buildings, features: [...buildings.features, ...(infillBuildings?.features ?? [])],
  } : null, [buildings, infillBuildings]);

  const [catalogOpen, setCatalogOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [floodGuideOpen, setFloodGuideOpen] = useState(false);
  const [whitepaperOpen, setWhitepaperOpen] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [atlasOpen, setAtlasOpen] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [heritage3dOpen, setHeritage3dOpen] = useState(false);
  const [sheetsConfigured, setSheetsConfigured] = useState(() => {
    try { return Boolean(localStorage.getItem(SHEETS_STORAGE_KEY)); } catch { return false; }
  });
  // Forecast alerts — metrics whose p50 has breached alertThreshold
  const [forecastAlerts, setForecastAlerts] = useState<Set<string>>(new Set());
  const [forecastMetrics, setForecastMetrics] = useState<ForecastMetric[]>([]);

  // Mobile: 1-column stack with bottom segmented nav to swap panels.
  const isMobile = useIsMobile();
  const online = useOnlineStatus();
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>(() => {
    const hash = typeof window === "undefined" ? "" : window.location.hash;
    return hash === "#rail-left" ? "brief" : hash === "#map-tools-panel" ? "layers" : "map";
  });
  const [mapToolsOpen, setMapToolsOpen] = useState(false);
  const [demoStep, setDemoStep] = useState<number | null>(null);
  const [demoPlaying, setDemoPlaying] = useState(false);
  const demoRestore = useRef<{ layers: Set<LayerId>; view: typeof NST.defaultView; mode: "2D" | "3D"; mapState: MapViewState; scenario: number | null; panel: MobilePanel } | null>(null);
  const demoRestoring = useRef(false);


  // ── Map camera: UNCONTROLLED (deck.gl owns the live camera) ─────────────
  // `initialViewState` is the COMMAND channel — deck resets its internal camera
  // only when this object's identity changes, so we set a fresh one solely for
  // programmatic flights (building search, click-to-fly, compass, 2D/3D, GPS,
  // zoom buttons). During an ordinary drag/zoom gesture deck moves the camera
  // itself at native refresh with ZERO React round-trip — the previous
  // controlled setup gated every frame behind a full App re-render, which was
  // the finger-to-pixel lag. Bounds/min/max zoom are enforced on the
  // `controller` prop, so the camera stays clamped without a controlled state.
  const [initialViewState, setInitialViewState] = useState({
    ...NST.defaultView,
    transitionDuration: 0,
  });

  // Live camera mirror — updated synchronously (free, no re-render) on every
  // onViewStateChange so click/flyTo handlers always read the true position.
  const mapHostRef = useRef<HTMLDivElement>(null);
  const baseMapRef = useRef<MapRef>(null);
  useEffect(() => {
    const host = mapHostRef.current;
    if (!host) return;
    let frame = 0;
    // Deck sizes its overlay from the host. MapLibre also needs to hear about
    // layout changes that do not fire a window resize, such as a growing alert.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => baseMapRef.current?.resize());
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const viewStateRef = useRef({ ...NST.defaultView });
  const bucketOf = (zoom: number): 0 | 1 | 2 => (zoom >= 16.5 ? 2 : zoom >= 15.2 ? 1 : 0);


  // The ONLY camera-derived values a render actually needs: the zoom LOD bucket
  // (building roof density) and the compass bearing. We setState these only when
  // they genuinely change — so a pure PAN produces no React re-render at all,
  // and a zoom crosses a bucket only a handful of times. rAF-coalesced so a
  // 240 Hz trackpad still can't exceed one check per frame.
  const [observed, setObserved] = useState({
    zoomBucket: bucketOf(NST.defaultView.zoom),
    bearing: NST.defaultView.bearing,
  });
  // Drag/zoom gesture flag — a REF, never setState. A React update on
  // pointer-down rebuilt the whole App (and deck.gl) and froze the first pan.
  // While true we skip tooltips and freeze flow animations so a pan is just
  // the camera, not a tooltip + 10 Hz layer rebuild.
  const mapBusyRef = useRef(false);
  const observedRef = useRef(observed);
  observedRef.current = observed;
  const rafScheduledRef = useRef(false);
  // Monotonic command sequence — stamped onto every programmatic initialViewState
  // so deck's deepEqual(prev, next, 3) always differs and the flight is honored
  // even when the target equals the last command (e.g. re-centering on the same
  // landmark after a pan, or repeated +/− zoom clicks). Without it, deck silently
  // drops a value-identical command.
  const cmdSeqRef = useRef(0);
  const handleViewStateChange = useCallback(({ viewState: vs }: { viewState: Record<string, unknown> }) => {
    const longitude = vs.longitude as number;
    const latitude = vs.latitude as number;
    const zoom = vs.zoom as number;
    const pitch = vs.pitch as number;
    const bearing = vs.bearing as number;
    // Free: keep the live-camera mirror current for synchronous readers.
    viewStateRef.current = { longitude, latitude, zoom, pitch, bearing };
    updateScale(zoom);
    if (rafScheduledRef.current) return;
    rafScheduledRef.current = true;
    requestAnimationFrame(() => {
      rafScheduledRef.current = false;
      const cur = observedRef.current;
      const nextBucket = bucketOf(viewStateRef.current.zoom);
      const nextBearing = viewStateRef.current.bearing;
      // Only re-render when an observer actually moved — a pan changes neither.
      if (nextBucket !== cur.zoomBucket || Math.abs(nextBearing - cur.bearing) >= 0.5) {
        setObserved({ zoomBucket: nextBucket, bearing: nextBearing });
      }
    });
  }, []);

  /** Command a programmatic camera move — sets a fresh initialViewState (which
   *  deck resets to) built from the LIVE camera so it preserves current
   *  pitch/bearing/zoom unless overridden. */
  const flyCamera = useCallback((patch: Partial<typeof NST.defaultView> & { transitionDuration?: number; transitionInterpolator?: unknown }) => {
    const base = viewStateRef.current;
    const next = {
      longitude: patch.longitude ?? base.longitude,
      latitude: patch.latitude ?? base.latitude,
      zoom: patch.zoom ?? base.zoom,
      pitch: patch.pitch ?? base.pitch,
      bearing: patch.bearing ?? base.bearing,
    };
    // A programmatic initialViewState jump does NOT emit onViewStateChange (only
    // interactive gestures and interpolated transitions do), so sync the live
    // mirror to the commanded target here — otherwise chained commands (e.g.
    // three +zoom clicks) would all read the same frozen starting camera.
    viewStateRef.current = next;
    updateScale(next.zoom);
    if (prefersReducedMotion()) patch = { ...patch, transitionDuration: 0 };
    // Dev/E2E-only: expose the commanded camera so a Playwright regression test
    // can assert repeated flights (zoom buttons, re-centering) actually advance.
    // Enabled in production-mode browser tests only with VITE_E2E=1; deployment leaves it unset.
    if (import.meta.env.DEV || import.meta.env.VITE_E2E === "1") (window as unknown as { __mapCam?: typeof next }).__mapCam = next;
    cmdSeqRef.current += 1;
    const duration = patch.transitionDuration ?? 0;
    if (!duration) setObserved({ zoomBucket: bucketOf(next.zoom), bearing: next.bearing });
    setInitialViewState({
      ...next,
      transitionDuration: duration,
      // Glide, don't snap: any timed flight without an explicit interpolator
      // gets a Linear one, so building-search / click-to-fly / zoom buttons
      // ease into place like the 2D/3D toggle (which brings its own FlyTo).
      // The transition also emits onViewStateChange, keeping the camera mirror
      // fed frame-by-frame.
      transitionInterpolator:
        patch.transitionInterpolator ?? (duration > 0 ? new LinearInterpolator(["longitude", "latitude", "zoom", "pitch", "bearing"]) : undefined),
      _cmd: cmdSeqRef.current, // forces deck's deepEqual to differ every command
    } as unknown as typeof initialViewState);
  }, []);

  // Selected building for the popup card.
  const [selectedBuilding, setSelectedBuilding] = useState<BuildingProperties | null>(null);
  // [lng, lat] where the building was picked — feeds the Street View thumbnail.
  const [selectedCoord, setSelectedCoord] = useState<[number, number] | null>(null);
  // Selected incident — drives the IncidentCard with its "Open report ↗" link.
  const [selectedIncident, setSelectedIncident] = useState<IncidentFeature | null>(null);
  const [selectedCctv, setCameraDialog] = useState<CctvCamera | null>(null);
  const [mapWatchCamera, setMapWatchCamera] = useState<CctvCamera | null>(null);
  const [cameraWaterSignal, setCameraWaterSignal] = useState<CameraWaterSignal | null>(null);
  const cameraWatchFocusPending = useRef(false);
  const attachCameraWatchMarker = useCallback((node: HTMLButtonElement | null) => {
    if (node && cameraWatchFocusPending.current) {
      node.focus({ preventScroll: true });
      cameraWatchFocusPending.current = false;
    }
  }, []);
  const mapWatchId = mapWatchCamera?.id;
  const setSelectedCctv = useCallback((camera: CctvCamera | null) => {
    if (!camera || camera.id !== mapWatchId) {
      setMapWatchCamera(null);
      setCameraWaterSignal(null);
    }
    setCameraDialog(camera);
  }, [mapWatchId]);
  const [cctvCommandOpen, setCctvCommandOpen] = useState(false);
  // Highlighted camera — when a map dot or wall thumbnail is clicked, both
  // pulse in sync so the operator can find "the one I just clicked" on
  // the other side. Auto-clears after 2.4 s (a couple of pulses) so the
  // map doesn't keep re-rendering forever.
  const [highlightedCctvId, setHighlightedCctvId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const highlightCamera = useCallback((id: string) => {
    setHighlightedCctvId(id);
    if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedCctvId(null);
      highlightTimerRef.current = null;
    }, 2400);
  }, []);
  useEffect(() => () => {
    if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
  }, []);



  // Camera helpers — all command the uncontrolled camera via flyCamera.
  // prefers-reduced-motion: camera commands jump instead of gliding.
  const flyTo = useCallback((longitude: number, latitude: number, zoom = 17) => {
    flyCamera({ longitude, latitude, zoom, transitionDuration: prefersReducedMotion() ? 0 : 700 });
  }, [flyCamera]);

  const showCameraWatchOnMap = () => {
    if (!selectedCctv) return;
    cameraWatchFocusPending.current = true;
    setMapWatchCamera(selectedCctv);
    setCameraDialog(null);
    setCctvCommandOpen(false);
    setMobilePanel("map");
    setEnabledLayers(current => new Set(current).add("cctv-water-level"));
    flyTo(selectedCctv.lng, selectedCctv.lat, Math.max(viewStateRef.current.zoom, 15));

  };

  // Reset map rotation to true north (compass click).
  const resetNorth = useCallback(() => {
    flyCamera({ bearing: 0, transitionDuration: prefersReducedMotion() ? 0 : 500 });
  }, [flyCamera]);

  // Live lat/long readout under the cursor. Written imperatively to a DOM ref so
  // pointer-rate updates (60–240 Hz) never re-render the ~1300-line App. deck.gl
  // already runs a hover pick for getTooltip, so onHover adds no extra cost.
  const coordRef = useRef<HTMLSpanElement>(null);
  const handleMapHover = useCallback((info: { coordinate?: number[] }) => {
    if (mapBusyRef.current) return;
    const el = coordRef.current;
    if (!el) return;
    const c = info?.coordinate;
    if (c && c.length >= 2) {
      const [lng, lat] = c;
      el.textContent =
        `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? "N" : "S"}  ` +
        `${Math.abs(lng).toFixed(5)}°${lng >= 0 ? "E" : "W"}`;
    } else {
      el.textContent = "—";
    }
  }, []);
  // handleMapClick reads viewState from ref to keep the callback identity stable —
  // before this change it was recreated on every pan/zoom frame because viewState
  // coords were in the deps array, forcing deck.gl to rebind its onClick prop.
  const handleMapClick = useCallback((info: { layer?: { id?: string } | null; object?: unknown; coordinate?: number[] }) => {
    if ((info.layer?.id === "municipality-buildings" || info.layer?.id === "campus-buildings") && info.object) {
      const f = info.object as { properties: BuildingProperties; geometry: { coordinates: number[][][] | number[][][][] } };
      setSelectedIncident(null);
      setSelectedBuilding(f.properties);
      const vs = viewStateRef.current;
      const [lng, lat] = info.coordinate ?? [vs.longitude, vs.latitude];
      setSelectedCoord([lng, lat]);
      flyTo(lng, lat, Math.max(vs.zoom, 17));
    } else if ((info.layer?.id === "incidents-city-reports" || info.layer?.id === "incidents-itic") && info.object) {
      // Click an incident → open its card with a deep-link back to the report.
      setSelectedBuilding(null);
      setSelectedIncident(info.object as IncidentFeature);
    } else if ((info.layer?.id === "cctv-cameras" || info.layer?.id === "cctv-water-level" || info.layer?.id === "cctv-water-signal" || info.layer?.id === "cctv-water-signal-anchor") && info.object) {
      // The palette has promised "click for the live stream" — honor it.
      const c = info.object as CctvCamera;
      setSelectedCctv(c);
      // Map→wall sync: pulse the matching wall thumbnail too. Old-school
      // but it works — operator clicks the dot, both the dot AND its tile
      // in the CCTV Command Center wall blink in sync for ~2.4 s, so when
      // the modal closes the wall still shows them what they just clicked.
      highlightCamera(c.id);
    } else if (
      (info.layer?.id === "water-gauges" ||
        info.layer?.id === "rain-stations" ||
        info.layer?.id === "ews-stations") &&
      info.object
    ) {
      // Sensor dot → zoom to the station so its tooltip is comfortably hoverable
      // (and on touch, the tap itself shows the reading).
      const s = info.object as { lng: number; lat: number };
      const vs = viewStateRef.current;
      flyTo(s.lng, s.lat, Math.max(vs.zoom, 12.5));
    } else if (!info.layer) {
      setSelectedBuilding(null);
      setSelectedIncident(null);
    }
  }, [flyTo, setSelectedCctv, highlightCamera]);

  const handleInteractionStateChange = useCallback((state: { isDragging?: boolean; isZooming?: boolean; isRotating?: boolean }) => {
    mapBusyRef.current = Boolean(state.isDragging);
    if (state.isDragging || state.isZooming || state.isRotating) setDemoPlaying(false);
  }, []);

  const zoomBy = (delta: number) => {
    setDemoPlaying(false);
    const z = Math.max(MAP_MIN_ZOOM, Math.min(MAP_MAX_ZOOM, viewStateRef.current.zoom + delta));
    flyCamera({ zoom: z, transitionDuration: 200 });
  };

  // Device GPS presence — drives the on-map pulse + DeviceCheckIn panel.
  const { presence, request: requestDevice, clear: clearDevice } = useDevicePresence();
  const firstFixFlown = useRef(false);
  useEffect(() => {
    if (location.hash !== "#old-town" && !firstFixFlown.current && presence.lng != null && presence.lat != null && presence.insideArea) {
      flyTo(presence.lng, presence.lat, 17);
      firstFixFlown.current = true;
    }
  }, [presence.lng, presence.lat, presence.insideArea, flyTo]);


  const templeFocusRequested = useRef(false);
  const cycleViewMode = useCallback(() => {
    setViewMode((prev) => (prev === "2D" ? "3D" : "2D"));
  }, []);

  const viewModeBooted = useRef(false);
  useEffect(() => {
    // Skip the mount run — defaultView already has the 3D pitch. A boot
    // FlyTo would steal the first drag.
    if (!viewModeBooted.current) {
      viewModeBooted.current = true;
      return;
    }
    if (pendingTown.current) {
      pendingTown.current = false;
      flyCamera(OLD_TOWN);
      return;
    }
    const temple = templeFocusRequested.current;
    templeFocusRequested.current = false;
    if (temple) {
      // Temple focus is an explicit request to frame the chedi: it carries its
      // own heading, because the point is to look AT it.
      flyCamera({
        longitude: MAHATAT_CENTER.lng,
        latitude: MAHATAT_CENTER.lat,
        zoom: 18.2,
        pitch: viewMode === "2D" ? 0 : 60,
        bearing: viewMode === "2D" ? 0 : -18,
        transitionDuration: 700,
        transitionInterpolator: new FlyToInterpolator(),
      });
      return;
    }
    // Pitch only — do not yank bearing back to a canned heading, which made
    // a 2D/3D toggle feel like the city was ripped out from under the cursor.
    flyCamera({
      pitch: viewMode === "2D" ? 0 : 48,
      transitionDuration: 700,
      transitionInterpolator: new FlyToInterpolator(),
    });
  }, [viewMode, flyCamera]);

  // Global keyboard shortcuts.
  //   ?   → open the shortcuts help dialog
  //   1-9 → switch to lens N (matches the order in presets.ts)
  //   ESC → close the topmost overlay (modals, panels, popups)
  //   D   → toggle 2D / 3D view mode
  //   T   → toggle dark / light theme
  useEffect(() => {
    const lensKeys: LensId[] = LENSES.map((l) => l.id);
    const onKey = (e: KeyboardEvent) => {
      // Ignore when the user is typing in a form field
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;

      if (e.key === "Escape") {
        if (manualOpen) setManualOpen(false);
        else if (floodGuideOpen) setFloodGuideOpen(false);
        else if (whitepaperOpen) setWhitepaperOpen(false);
        else if (catalogOpen) setCatalogOpen(false);
        else if (selectedIncident) setSelectedIncident(null);
        else if (selectedBuilding) setSelectedBuilding(null);
        else if (shortcutsOpen) setShortcutsOpen(false);
        return;
      }

      // `?` opens the shortcuts help dialog. (Shift+/ on most keyboards.)
      if (e.key === "?") { setShortcutsOpen(true); return; }

      // `1`–`9` switch lenses by index in the LENSES array.
      if (e.key >= "1" && e.key <= "9") {
        const idx = Number(e.key) - 1;
        const target = lensKeys[idx];
        if (target) { setLens(target); e.preventDefault(); }
        return;
      }

      // `D` toggles 2D / 3D
      if (e.key === "d" || e.key === "D") {
        setViewMode((m) => (m === "2D" ? "3D" : "2D"));
        return;
      }

      // `T` toggles theme
      if (e.key === "t" || e.key === "T") {
        toggleTheme();
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [catalogOpen, selectedBuilding, selectedIncident, manualOpen, floodGuideOpen, whitepaperOpen, shortcutsOpen]);

  // Lookup table for hover tooltips — keeps DeckGL declarative.
  const tooltipForPickMemo = useCallback((info: { layer?: { id?: string } | null; object?: unknown }) => {
    const o = info.object as Record<string, unknown> | undefined;
    if (!info.layer || !o) return null;
    const id = info.layer.id;
    const p = (o as { properties?: Record<string, unknown> }).properties ?? o;
    const pick = (...keys: string[]) => {
      for (const k of keys) {
        const v = (p as Record<string, unknown>)[k];
        if (typeof v === "string" && v.trim()) return v;
        if (typeof v === "number") return String(v);
      }
      return null;
    };
    let title: string | null = null;
    let sub: string | null = null;
    // Multi-line body for sensor dots — each entry renders as its own row so a
    // gauge reading looks like a station card, not a caption (FloodDash popupHtml).
    let lines: string[] = [];
    const num = (k: string): number | null => {
      const v = (p as Record<string, unknown>)[k];
      return typeof v === "number" && Number.isFinite(v) ? v : null;
    };
    switch (id) {
      case "municipality-buildings":
      case "campus-buildings":
        title = pick("nameEn", "name", "nameTh") ?? "Building";
        sub = (() => {
          const lvls = (p as { levels?: number }).levels;
          const h = (p as { height?: number }).height;
          if (h) return `${h} m tall`;
          if (lvls) return `${lvls} floors`;
          return null;
        })();
        break;
      case "incidents-itic":
      case "incidents-city-reports":
        title = pick("title") ?? "Incident";
        sub = pick("category", "severity", "status");
        break;
      case "cctv-water-signal":
      case "cctv-water-signal-anchor":
        title = pick("name") ?? "Water camera";
        sub = pick("signalText");
        break;
      case "cctv-cameras":
      case "cctv-water-level":
        title = pick("name") ?? "CCTV";
        sub = [pick("sourceId"), pick("status")?.toUpperCase(), "click for live view"].filter(Boolean).join(" · ");
        break;
      case "transit-stations":
        title = pick("name") ?? "Transit station";
        sub = `${pick("system") ?? ""} · ${pick("line") ?? ""}`;
        break;
      case "civic-points": {
        const kind = (p as { kind?: string }).kind ?? "other";
        const palette = CIVIC_PALETTE[kind as CivicKind] ?? CIVIC_PALETTE.other;
        const nm = pick("name:en", "name", "name:th") ?? palette.label;
        title = `${palette.glyph} ${nm}`;
        sub = palette.label + (pick("operator") ? ` · ${pick("operator")}` : "");
        break;
      }
      case "waterways": {
        const wt = (p as { waterway?: string }).waterway ?? "stream";
        const nm = pick("name:en", "name", "name:th") ?? wt;
        title = nm;
        sub = wt.toUpperCase() + (pick("intermittent") === "yes" ? " · intermittent" : "");
        // Flow enrichment (scripts/enrich-nst-waterways.mjs): direction + speed.
        const fclass = (p as { flowClass?: string }).flowClass;
        const elevStart = num("elevStart");
        const elevEnd = num("elevEnd");
        if (elevStart != null || elevEnd != null) {
          lines.push(
            `high ${elevStart != null ? Math.round(elevStart) : "—"} m → low ${elevEnd != null ? Math.round(elevEnd) : "—"} m MSL (water runs downhill)`,
          );
        }
        if (fclass) {
          const slope = num("slopePct");
          const confident = (p as { downhillConfident?: boolean }).downhillConfident;
          lines.push(`flow ${fclass.toUpperCase()}${slope != null ? ` · slope ${slope.toFixed(2)}%` : ""}`);
          lines.push(confident ? "direction: downhill (DEM), MODELLED speed unless a nearby gauge rates discharge" : "direction: uncertain (near-flat) — MODELLED");
        }
        break;
      }
      case "datago-points":
        title = pick("name", "nameEn") ?? "data.go.th POI";
        sub = `${(p as { category?: string }).category ?? ""} · ${(p as { source?: string }).source ?? ""}`;
        break;
      case "flood-marks": {
        const set = (p as { set?: string }).set;
        const z = (p as { z?: number }).z;
        title = set === "pabuk" ? "High-water mark · Tropical Storm Pabuk (Jan 2019)" : "High-water mark · normal flood season";
        sub = `${z?.toFixed(2) ?? "—"} m MSL · HII MMS survey 2025`;
        break;
      }
      case "street-flood-sim": {
        const z = (p as { z?: number }).z;
        const level = scenarioLevelRef.current;
        title = `Street level ${z?.toFixed(2) ?? "—"} m MSL`;
        sub =
          level != null && z != null
            ? level > z
              ? `≈ ${(level - z).toFixed(2)} m under water at scenario ${level.toFixed(2)} m`
              : `dry at scenario ${level.toFixed(2)} m (${(z - level).toFixed(2)} m of freeboard)`
            : "HII MMS survey 2025 · route " + ((p as { route?: number }).route ?? "—");
        break;
      }
      case "wrf-rain-grid": {
        const mm = (o as { mm?: number }).mm;
        title = `${mm?.toFixed(1) ?? "—"} mm / 24 h forecast`;
        sub = "WRF-ROMS model (HII) · ~3 km cell";
        break;
      }
      case "air4thai-stations": {
        const pm25 = (p as { pm25?: number | null }).pm25;
        const aqi = (p as { aqi?: number | null }).aqi;
        title = (p as { station?: string }).station ?? "Air4Thai station";
        sub = `PM2.5 ${pm25 ?? "—"} µg/m³ · AQI ${aqi ?? "—"} · PCD`;
        break;
      }
      case "gistda-pois":
        title = pick("name", "nameEn") ?? "GISTDA POI";
        sub = `${(p as { category?: string }).category ?? ""} · ${(p as { road?: string }).road ?? ""}`;
        break;
      case "gistda-solar":
        title = `Building #${pick("id") ?? ""}`;
        sub = `${(p as { solarIrr?: number }).solarIrr ?? "—"} kWh/m² · ${(p as { roofType?: string }).roofType ?? ""} · ${(p as { height?: number }).height ?? "—"} m`;
        break;
      case "news-pins": {
        const tags = (p as { tags?: string[] }).tags ?? [];
        title = pick("title") ?? "News";
        sub = `${tags.join(" ")} · ${pick("source") ?? ""}`;
        break;
      }
      case "gistda-landuse": {
        title = pick("name", "nameEn") ?? "Land parcel";
        sub = `${pick("code") ?? ""} · ${Math.round(Number((p as { area?: number }).area ?? 0))} m²`;
        break;
      }
      case "port-infrastructure":
      case "ferry-terminals":
      case "navigation-aids":
        title = pick("name:en", "name", "name:th") ?? "Maritime feature";
        sub = pick("man_made", "amenity", "harbour", "seamark:type") ?? null;
        break;
      case "temple-spires-base":
      case "old-town-district":
        title = pick("name") ?? pick("nameTh") ?? "Heritage site";
        sub = pick("era") ?? null;
        break;
      case "fisheries":
        title = pick("name") ?? "Fishery zone";
        sub = `${pick("kind") ?? ""} · ${pick("boats") ?? ""}${pick("yearly_yield_t") ? ` · ${pick("yearly_yield_t")} t/yr` : ""}`;
        break;
      case "flood-risk":
      case "flood-risk-zones":
        title = pick("name") ?? "Flood-prone area";
        sub = `${(pick("severity") ?? "").toUpperCase()} · ${pick("type") ?? ""}${pick("households") ? ` · ${pick("households")} households` : ""}`;
        break;
      case "ring-roads":
        title = pick("name", "nameEn", "nameTh") ?? "Road";
        sub = `${(p as { ring?: boolean }).ring ? "RING ROAD · " : ""}${pick("highway") ?? ""}`;
        break;
      case "river-buffer":
        title = pick("name") ?? "Tha Dee / canal flood corridor";
        sub = pick("bufferM") ? `${pick("bufferM")} m buffer` : null;
        break;
      case "conflict-incidents":
        title = `${(pick("eventType") ?? "incident").replace(/-/g, " ")}`;
        sub = `${pick("province") ?? ""}${pick("district") ? ` · ${pick("district")}` : ""} · ${(p as { fatalities?: number }).fatalities ?? 0} killed · ${pick("date") ?? ""}`;
        break;
      case "security-news": {
        const tags = (p as { tags?: string[] }).tags ?? [];
        title = pick("title") ?? "Security news";
        sub = `${tags.join(" ")} · ${pick("source") ?? ""}`;
        break;
      }
      case "flood-gauges":
        title = pick("name") ?? "River gauge";
        sub = `${(pick("status") ?? "").toUpperCase()} · ${pick("levelM") ?? "—"} m${pick("warningM") ? ` / ${pick("warningM")} m warn` : ""}`;
        break;
      case "water-gauges": {
        // Live HII telemetry — the FloodDash water-station popup, in full.
        title = pick("name") ?? "Telemetry gauge";
        const situ = num("situationLevel") ?? 3;
        const situLabel =
          ["", "1 — วิกฤติแล้งจัด", "2 — น้ำน้อย", "3 — ปกติ", "4 — น้ำมาก เฝ้าระวัง", "5 — ล้นตลิ่ง"][situ] ?? `${situ}`;
        const trendGlyph = pick("trend") === "rising" ? " ▲ กำลังขึ้น" : pick("trend") === "falling" ? " ▼ กำลังลง" : "";
        lines.push(`สถานการณ์ ${situLabel}${trendGlyph}`);
        const level = num("levelMsl");
        const fullness = num("fullnessPct");
        if (level != null)
          lines.push(`ระดับน้ำ ${level.toFixed(2)} ม.รทก.${fullness != null ? ` · ${Math.round(fullness)}% ของตลิ่ง` : ""}`);
        const bank = num("bankMsl");
        if (bank != null && level != null) {
          const free = bank - level;
          lines.push(free >= 0 ? `เหลือ ${free.toFixed(2)} ม. ถึงตลิ่ง (${bank.toFixed(2)} ม.)` : `สูงกว่าตลิ่ง ${Math.abs(free).toFixed(2)} ม. — ล้นแล้ว`);
        }
        const q = num("dischargeCms");
        const qmax = num("qmaxCms");
        if (q != null || qmax != null)
          lines.push(`อัตราไหล ${q != null ? q.toFixed(1) : "—"}${qmax != null ? ` / ความจุ ${Math.round(qmax)}` : ""} ม³/วิ${q != null && qmax != null && qmax > 0 ? ` (${Math.round((q / qmax) * 100)}%)` : ""}`);
        const parts = [pick("stationCode"), pick("riverName"), pick("amphoe")].filter(Boolean);
        const obs = pick("observedAt");
        lines.push(`${parts.join(" · ")}${obs ? ` · ⏱ ${obs.slice(-5)}` : ""}`);
        break;
      }
      case "flood-extent-2025": {
        title = `🌊 ต.${pick("tambon") ?? "—"} · อ.${pick("amphoe") ?? "—"}`;
        const rai = num("floodAreaRai");
        lines.push(`น้ำท่วม พ.ย. 2568 ${rai != null ? `${Math.round(rai).toLocaleString()} ไร่` : "—"}`);
        lines.push("GISTDA SAR flood extent · Nov 2025 · reference");
        break;
      }
      case "evac-villages": {
        const r = o as unknown as EvacRow;
        const tierWord = r.tier === "move-now" ? "MOVE NOW · ย้ายทันที" : r.tier === "get-ready" ? "GET READY · เตรียมย้าย" : "WATCH · เฝ้าระวัง";
        title = `${tierWord}`;
        lines.push(villageLabel(r.village));
        if (r.signals[0]) lines.push(r.signals[0].text);
        if (r.village.population != null) lines.push(`${r.village.population.toLocaleString()} people · ${r.village.households?.toLocaleString() ?? "—"} homes`);
        if (r.needHelp != null) lines.push(`~${r.est.bedridden} bedridden · ~${r.est.homebound} homebound (estimate)`);
        if (r.village.mustEvacuate) lines.push("Residents must leave when it floods");
        break;
      }
      case "level-posts": {
        title = `📏 ${pick("name") ?? "Level post"}`;
        const vmax = num("vMaxM");
        lines.push(`${pick("river") ?? "—"} · ${pick("kind") === "telemetry" ? "โทรมาตรขนาดเล็ก" : "เสาระดับ"}`);
        lines.push(vmax != null && vmax > 0 ? `ระดับสูงสุดที่เคยบันทึก ${vmax.toFixed(2)} ม.` : "ยังไม่มีระดับสูงสุดบันทึก");
        lines.push(`${pick("amphoe") ?? ""} · GISTDA`);
        break;
      }
      case "rain-stations": {
        title = `☔ ${pick("name") ?? "Rain station"}`;
        const r24 = num("rain24h");
        const r1 = num("rain1h");
        const band = (r24 ?? 0) >= 90 ? " — ฝนหนักมาก" : (r24 ?? 0) >= 35 ? " — ฝนหนัก" : "";
        lines.push(`ฝน 24 ชม. ${r24 != null ? r24.toFixed(1) : "—"} มม.${band}`);
        if (r1 != null && r1 > 0) lines.push(`ฝน 1 ชม. ${r1.toFixed(1)} มม.${r1 >= 30 ? " — ฝนถล่ม เสี่ยงน้ำหลาก" : ""}`);
        const obsR = pick("observedAt");
        lines.push(`อ.${pick("amphoe") ?? "—"}${obsR ? ` · ⏱ ${obsR.slice(-5)}` : ""}`);
        break;
      }
      case "ews-stations": {
        title = `🔔 ${pick("name") ?? "EWS station"}`;
        const st = num("status");
        if ((p as { stale?: boolean }).stale) {
          const obs = pick("observedAt");
          lines.push(`ไม่ได้รายงานข้อมูล — ข้อมูลล่าสุด ${obs ? new Date(obs).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "ไม่ทราบ"} · not reporting`);
        } else if (st == null || !hasDwrClassification({ status: st, statusKnown: p.statusKnown !== false })) {
          lines.push("ไม่ทราบสถานะเตือน DWR · Unknown warning classification");
        } else {
          lines.push(
            ["สถานะ 0 — ปกติ", "สถานะ 1 — เฝ้าระวัง", "สถานะ 2 — เตรียมพร้อม/เตรียมอพยพ", "สถานะ 3 — วิกฤติ/อพยพ"][st] ?? `สถานะ ${st}`,
          );
        }
        const soil = num("soilMoisture");
        const r12 = num("rain12h");
        const wl = num("waterLevel");
        const readings = [
          soil != null ? `ดินชื้น ${Math.round(soil)}%${soil >= 85 ? " — อิ่มตัว" : ""}` : null,
          r12 != null && r12 > 0 ? `ฝน 12 ชม. ${r12.toFixed(1)} มม.` : null,
          wl != null ? `ระดับน้ำ ${wl.toFixed(2)} ม.` : null,
        ].filter(Boolean) as string[];
        if (readings.length > 0) lines.push(readings.join(" · "));
        const warnTxt = pick("warn");
        if (warnTxt) lines.push(`⚠ ${warnTxt}`);
        lines.push(`ต.${pick("tambon") ?? "—"} อ.${pick("amphoe") ?? "—"} · สถานีเตือนภัยชุมชน DWR`);
        break;
      }
      case "watershed-nodes": {
        title = `${pick("name") ?? ""} ${pick("nameEn") ?? ""}`.trim() || "Watershed node";
        const bits = [pick("statusLabel"), pick("role")].filter(Boolean);
        const toBank = (p as { toBankM?: number | null }).toBankM;
        // toBankM = -diffFromBank: negative ⇒ above bank (overbank/flooding).
        if (typeof toBank === "number")
          bits.push(toBank < 0 ? `${Math.abs(toBank).toFixed(1)} m OVERBANK` : `${toBank.toFixed(1)} m to bank`);
        const rain = (p as { rain24h?: number | null }).rain24h;
        if (typeof rain === "number" && rain > 0) bits.push(`☔ ${Math.round(rain)} mm/24h`);
        const soil = (p as { soil?: number | null }).soil;
        if (typeof soil === "number") bits.push(`soil ${Math.round(soil)}%`);
        sub = bits.join(" · ");
        break;
      }
      case "dam-status":
        title = pick("name") ?? "Khao Luang runoff";
        sub = `${(pick("status") ?? "").toUpperCase()} · ${pick("storagePct") ?? "—"}% · ${pick("outflowCms") ?? "—"} m³/s`;
        break;
      case "alphaearth-landcover":
        title = pick("class") ?? "Land cover";
        sub = pick("note") ?? "AlphaEarth (derived)";
        break;
      case "alphaearth-floodprone":
        title = `Flood risk · ${(pick("risk") ?? "").toUpperCase()}`;
        sub = pick("note") ?? "AlphaEarth (derived)";
        break;
      default:
        return null;
    }
    return {
      html:
        `<div class="picker-tooltip"><div class="picker-title">${escapeHtml(title ?? "")}</div>` +
        (sub ? `<div class="picker-sub">${escapeHtml(sub)}</div>` : "") +
        lines.map((l) => `<div class="picker-sub">${escapeHtml(l)}</div>`).join("") +
        `</div>`,
      style: {
        background: "transparent",
        border: "none",
        padding: "0",
      },
    };
  }, []);

  const onLensChange = useCallback((id: LensId) => {
    setLens(id);
    setMapViewState({ kind: "lens", lensId: id });
    const next = LENSES.find((l) => l.id === id);
    if (next) setEnabledLayers(enforceLayerExclusivity(next.layers.filter((layerId) => layerCanEnable(layerId))));
    setForecastAlerts(new Set()); // clear stale alert badges on lens switch
  }, []);

  // OPS board "apply model level": drive the street-flood scenario with the
  // ledger's suggested ponding level and land on the FLOOD lens (which
  // includes the street-flood-sim layer) so the map shows it immediately.
  const onApplyModelScenario = useCallback((levelM: number) => {
    setScenarioLevel(levelM);
    onLensChange("flood");
    setOpsOpen(false);
  }, [onLensChange]);

  const handleForecastMetricClick = useCallback((metric: string) => {
    const entry = METRIC_LAYER_MAP[metric];
    if (!entry) return;
    setEnabledLayers((prev) => {
      const next = new Set(prev);
      entry.layers.forEach((id) => next.add(id));
      return enforceLayerExclusivity(next, entry.layers.find((id) => exclusiveGroupOf(id)));
    });
    if (entry.flyToCoast) flyTo(100.20, 8.35, 13.5); // Pak Phanang estuary (NST coast)
  }, [flyTo]);

  const handleForecastAlert = useCallback((metric: string) => {
    setForecastAlerts((prev) => prev.has(metric) ? prev : new Set([...prev, metric]));
  }, []);

  const handleForecastsLoaded = useCallback((f: ForecastMetric[]) => {
    setForecastMetrics(f);
  }, []);
  // Transient toast — gives a layer toggle visible feedback when it would
  // otherwise render nothing (no features yet, or a feed that needs an API key).
  // Kills the "I clicked it and nothing happened" embarrassment.
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  // Latest layer feedback (counts + feed health), read by onToggleLayer without
  // making the callback depend on every feed poll. Assigned during render below.
  const layerFeedbackRef = useRef<{
    counts: Partial<Record<LayerId, number>>;
    statuses: Partial<Record<LayerId, LayerStatus>>;
    enabled: Set<LayerId>;
  }>({ counts: {}, statuses: {}, enabled: new Set() });

  const onToggleLayer = useCallback((id: LayerId) => {
    if (!layerCanEnable(id)) return;
    const fb = layerFeedbackRef.current;
    const turningOn = !fb.enabled.has(id);
    if (turningOn && !hasGoogleKey() && ["google-satellite", "google-traffic", "tile3d-buildings"].includes(id)) {
      showToast("Google imagery unavailable — no Google Maps key configured. Current map kept; use Satellite (Esri HD).");
      return;
    }
    setEnabledLayers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); return next; }
      next.add(id);
      // Base satellite + full-area colorizers are radio groups — the layer the
      // user just tapped wins, the rest of its group switches off.
      return enforceLayerExclusivity(next, id);
    });
    if (turningOn) {
      const label = ALL_LAYERS.find((l) => l.id === id)?.label ?? id;
      const group = exclusiveGroupOf(id);
      const removed = group ? group.filter((g) => g !== id && fb.enabled.has(g)) : [];
      const status = fb.statuses[id];
      const count = fb.counts[id];
      if (removed.length) {
        const names = removed.map((r) => ALL_LAYERS.find((l) => l.id === r)?.label ?? r).join(", ");
        showToast(`${label} — switched off ${names} (one overlay at a time keeps the map readable)`);
      } else if (status?.tier === "unavailable") {
        showToast(`${label} — no live data (${status.note ?? "needs API key"})`);
      } else if (status?.tier === "loading") {
        showToast(`${label} — loading…`);
      } else if (count === 0) {
        showToast(`${label} — no features to show right now`);
      }
    }
  }, [showToast]);
  const restoreLens = useCallback(() => {
    const next = LENSES.find((l) => l.id === lens);
    setMapViewState({ kind: "lens", lensId: lens });
    if (next) setEnabledLayers(enforceLayerExclusivity(next.layers.filter((layerId) => layerCanEnable(layerId))));
  }, [lens]);
  const clearOverlays = useCallback(() => {
    setViewMode("2D");
    setMapViewState({ kind: "custom", label: "Overlays hidden" });
    setEnabledLayers(previous => new Set<LayerId>([
      ...[...previous].filter(id => SATELLITE_BASE_LAYERS.includes(id)), "municipality-boundary-line",
    ]));
  }, []);

  // Feeds
  const briefVisible = demoStep == null && !cctvCommandOpen && (!isMobile || mobilePanel === "brief");
  const toolsVisible = demoStep == null && !cctvCommandOpen && (isMobile ? mobilePanel === "layers" : mapToolsOpen);
  const demand = resourceDemand(lens, enabledLayers, briefVisible, toolsVisible);
  const roads = useGeoJson<FeatureCollection<LineString, RoadProps>>(
    enabledLayers.has("road-network") || enabledLayers.has("traffic-heatmap") || demand.left("municipal-ops")
      ? "/geo/nst/roads.geojson" : null,
  );
  const cityReports = useFeed<IncidentFeature>(`${API_BASE}/api/incidents/city-reports`, 5 * 60_000);
  const iticEvents = useFeed<IncidentFeature>(`${API_BASE}/api/incidents/itic`, 3 * 60_000);
  const news = useFeed<IntelligenceItem>(`${API_BASE}/api/news`, 3 * 60_000);
  const weather = useFeed<WeatherSnapshot>(`${API_BASE}/api/weather`, 30 * 60_000);
  const airQuality = useFeed<AirQualityPoint>(demand.air ? `${API_BASE}/api/air-quality` : "", 15 * 60_000);
  const air4thai = useFeed<AirQualityPoint>(demand.airStations ? `${API_BASE}/api/air-quality/air4thai` : "", 30 * 60_000);
  const cctv = useFeed<CctvCamera>(`${API_BASE}/api/cctv`, 10 * 60_000);
  // CCTV water-gauge watch — reads WL-camera stills on water lenses and posts
  // `water-rising` cv-events where telemetry doesn't reach.
  useGaugeWatch(cctv.data, API_BASE, true);

  // CCTV pulse radius — when a camera is highlighted, a separate halo
  // layer renders on the map with an oscillating radius (rAF). The radius
  // sits in its own state so the main `layers` useMemo doesn't rebuild per
  // frame; only the pulse layer recomputes (via `allLayers`).
  const [cctvPulseRadius, setCctvPulseRadius] = useState(20);
  useEffect(() => {
    if (!highlightedCctvId) {
      setCctvPulseRadius(20);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      // 2 Hz blink, ease-in-out via cosine — old-school radar pulse.
      const t = ((now - start) / 1000) * Math.PI * 2 * 1.0; // 1 cycle / sec
      const eased = 0.5 - 0.5 * Math.cos(t);
      setCctvPulseRadius(16 + eased * 22); // 16 → 38 → 16
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [highlightedCctvId]);

  // CCTV Command Center — compute the bbox of every camera position plus
  // the city centre, then fly to a zoom that fits them all. Called from
  // the small TopBar button; opens the wall overlay that replaces both rails.
  // CCTV Command Center — TOGGLE. Click once → open the wall, fly the
  // map to a bbox covering every camera + the city centre. Click again
  // (or use the EXIT CCTV MODE button at the bottom of each rail wall) →
  // close the wall and restore the normal rails. The map stays where
  // it was — we don't fly back, so the operator doesn't lose their
  // place when they exit.
  const closeCctvCommandCenter = useCallback(() => {
    setCctvCommandOpen(false);
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>('.mobile-nav [aria-selected="true"]')
        ?? document.querySelector<HTMLElement>('button[aria-label^="Open CCTV command center"]');
      target?.focus();
    });
  }, []);
  const openCctvCommandCenter = useCallback(() => {
    if (cctvCommandOpen) {
      // Already open → close (the natural toggle behavior).
      closeCctvCommandCenter();
      return;
    }
    if (cctv.data.length === 0) {
      setCctvCommandOpen(true);
      return;
    }
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const c of cctv.data) {
      if (c.lng < minLng) minLng = c.lng;
      if (c.lng > maxLng) maxLng = c.lng;
      if (c.lat < minLat) minLat = c.lat;
      if (c.lat > maxLat) maxLat = c.lat;
    }
    // Always include the city centre so the operator sees the urban focus,
    // even when the camera set is biased to the periphery.
    const cityLng = NST.center[0];
    const cityLat = NST.center[1];
    minLng = Math.min(minLng, cityLng); maxLng = Math.max(maxLng, cityLng);
    minLat = Math.min(minLat, cityLat); maxLat = Math.max(maxLat, cityLat);
    const cx = (minLng + maxLng) / 2;
    const cy = (minLat + maxLat) / 2;
    const spanKm = Math.max(maxLat - minLat, (maxLng - minLng) * 1.012) * 111;
    const zoom = Math.max(11.0, Math.min(15.0, 11.5 - Math.log2(spanKm / 9)));
    flyCamera({
      longitude: cx,
      latitude: cy,
      zoom,
      bearing: 0,
      pitch: 0,
      transitionDuration: prefersReducedMotion() ? 0 : 1100,
    });
    setCctvCommandOpen(true);
  }, [cctvCommandOpen, cctv.data, flyCamera, prefersReducedMotion, closeCctvCommandCenter]);
  const aqiTrend = useFeed<AqiTrend>(`${API_BASE}/api/air-quality/trend`, 15 * 60_000);
  const trends = useFeed<TrendsSnapshot>(demand.right("right-trends") ? `${API_BASE}/api/trends` : "", 15 * 60_000);
  const executive = useFeed<ExecutiveSnapshot>(demand.executive ? `${API_BASE}/api/executive` : "", 15 * 60_000);
  const markets = useFeed<MarketSnapshot>(demand.executive ? `${API_BASE}/api/markets` : "", 10 * 60_000);
  const precip = useFeed<PrecipNowcast>(`${API_BASE}/api/precip-nowcast`, 5 * 60_000);
  const precipZones = useFeed<ZonePrecipNowcast>(demand.left("upstream-watershed") ? `${API_BASE}/api/precip-nowcast/zones` : "", 5 * 60_000);
  // FLOOD COMMAND scenario + WRF-ROMS model outlook (runs land twice a day).
  const [scenarioLevel, setScenarioLevel] = useState<number | null>(null);
  const [wrfDay, setWrfDay] = useState<1 | 2 | 3>(1);
  const [opsOpen, setOpsOpen] = useState(false);
  const wrfOutlook = useFeed<WrfRainDay>(opsOpen || demand.left("flood-command") ? `${API_BASE}/api/wrf/rain-outlook` : "", 30 * 60_000);
  const wrfGrid = useFeed<WrfRainGrid>(enabledLayers.has("wrf-rain-grid") ? `${API_BASE}/api/wrf/rain-grid?day=${wrfDay}` : "", 30 * 60_000);
  // Basin water-balance ledger (inflow vs. conveyance + reservoir headroom).
  const waterBalance = useFeed<BasinWaterBalance>(`${API_BASE}/api/water/balance`, 10 * 60_000);
  // Mirror for the (dependency-free) tooltip callback.
  const scenarioLevelRef = useRef<number | null>(null);
  scenarioLevelRef.current = scenarioLevel;
  const datago = useFeed<DatagoPoint>(enabledLayers.has("datago-points") ? `${API_BASE}/api/datago/points` : "", 30 * 60_000);
  const facebook = useFeed<FacebookPost>(demand.right("right-news") ? `${API_BASE}/api/social/facebook` : "", 10 * 60_000);
  const reservoirs = useFeed<ReservoirStatus>(demand.reservoirs ? `${API_BASE}/api/datago/reservoirs` : "", 60 * 60_000);
  const provincialKPIs = useFeed<ProvincialKPIsType>(demand.left("provincial-kpis") ? `${API_BASE}/api/datago/provincial-kpis` : "", 6 * 60 * 60_000);
  const tourismVisitors = useFeed<TourismFeedRecord>(demand.left("tourism-visitors") ? `${API_BASE}/api/tourism-visitors` : "", 30 * 24 * 60 * 60_000);
  // Static crawl snapshot (see localCatalog.ts) — daily poll is plenty.
  const localCatalog = useFeed<LocalCatalogEntry>(demand.left("local-catalog") ? `${API_BASE}/api/datago/local-catalog` : "", 24 * 60 * 60_000);
  const gistdaPois = useFeed<GistdaPoi>(demand.pois ? `${API_BASE}/api/gistda/poi` : "", 60 * 60_000);
  const gistdaSolar = useFeed<GistdaSolarBuilding>(demand.solar ? `${API_BASE}/api/gistda/solar` : "", 6 * 60 * 60_000);
  const gistdaLandUse = useFeed<GistdaLandUse>(demand.landUse ? `${API_BASE}/api/gistda/landuse` : "", 60 * 60_000);
  const nasaEarth = useFeed<NasaEarthReadings>(demand.nasa ? `${API_BASE}/api/nasa/earth-readings` : "", 6 * 60 * 60_000);
  // Shuttle and academic calendar not available in this deployment
  const shuttle = { data: [] as ShuttleVehicle[], fallbackTier: "unavailable" as const, ageMinutes: 0 };
  const academic = { data: [] as AcademicSnapshot[] };

  // Maritime infrastructure (static OSM GeoJSON)
  const maritimePorts = useGeoJson<FeatureCollection<Polygon | MultiPolygon | LineString, Record<string, unknown>>>(
    enabledLayers.has("port-infrastructure") ? "/geo/nst/ports.geojson" : null,
  );
  const maritimeFerries = useGeoJson<FeatureCollection<Point, Record<string, unknown>>>(
    enabledLayers.has("ferry-terminals") ? "/geo/nst/ferries.geojson" : null,
  );
  const maritimeNavAids = useGeoJson<FeatureCollection<Point, Record<string, unknown>>>(
    enabledLayers.has("navigation-aids") ? "/geo/nst/nav-aids.geojson" : null,
  );
  const maritime = { ports: maritimePorts, ferries: maritimeFerries, navAids: maritimeNavAids };

  // Deep South province + Yala district boundaries — for the LEGACY aggregate
  // choropleths (conflict/poverty), which no NST lens uses. Lazy-gated: these
  // two files are 4.3 MB — by far the heaviest geo assets — and fetching them
  // on every boot for layers that can't currently be enabled was pure waste
  // on a phone connection.
  const provinceBoundaries = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("conflict-choropleth") ? "/geo/nst/boundaries/provinces.geojson" : null,
  );
  const districtBoundaries = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("poverty-choropleth") ||
    enabledLayers.has("district-boundaries") ||
    enabledLayers.has("hydro-flow-arrows")
      ? "/geo/nst/boundaries/districts.geojson"
      : null,
  );
  // Hand-authored major canals (Tha Dee, Tha Wang, Royal Project Canal,
  // Pak Phanang, Cha Uat, Nakhon Noi, Phra Phrom, Ban Na). OSM doesn't cover
  // these — the dataset was hand-traced from the RID hydrology chart.
  const namedCanals = useGeoJson<FeatureCollection<LineString, Record<string, unknown>>>(
    enabledLayers.has("named-canals") ? "/geo/nst/named-canals.geojson" : null,
  );
  // Hand-authored REGIONAL rivers — bigger than NST municipality canals,
  // cross province boundaries. Currently: แม่น้ำตาปี (Tapi River, 230 km,
  // longest in southern Thailand).
  const regionalRivers = useGeoJson<FeatureCollection<LineString, Record<string, unknown>>>(
    enabledLayers.has("regional-rivers") ? "/geo/nst/regional-rivers.geojson" : null,
  );
  // Hand-authored HISTORICAL flood polygons — GISTDA Sentinel-1 SAR flood
  // detection, 16-18 Dec 2024 southern Thailand flood. Province-scale only;
  // at city/street zoom the live data is what matters.
  const historicalFloods = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("historical-floods") ? "/geo/nst/historical-floods-2024-12.geojson" : null,
  );
  // Hand-authored CITY POIs — the 48 important places from the official
  // Nakhon Si Thammarat City Municipality Map (hotels, temples, hospitals,
  // markets, important places, tourist attractions, restaurants).
  const cityPois = useGeoJson<FeatureCollection<Point, Record<string, unknown>>>(
    enabledLayers.has("city-pois") ? "/geo/nst/city-pois.geojson" : null,
  );
  // Hand-authored PROVINCIAL HIGHWAYS — the 22 major routes from the
  // panteethai.com road map (Hwy 41, Hwy 4, plus 20 provincial routes).
  const provincialRoads = useGeoJson<FeatureCollection<LineString, Record<string, unknown>>>(
    enabledLayers.has("provincial-roads") ? "/geo/nst/provincial-roads.geojson" : null,
  );

  // Civic POIs + waterways — Yala municipal OSM extract.
  const civicPoints = useGeoJson<FeatureCollection<Point, Record<string, unknown>>>(
    enabledLayers.has("civic-points") ? "/geo/nst/civic-pois.geojson" : null,
  );
  // Waterways is the second-largest static asset (~1.9 MB after slimming).
  // Fetch it when a layer that draws from it is on — not by lens name, which
  // silently left the default OPS view without its rivers (the map showed the
  // basemap's own dark river lines instead). `null` makes the hook a no-op.
  const needsWaterways =
    enabledLayers.has("waterways") ||
    enabledLayers.has("waterway-flow") ||
    enabledLayers.has("flood-risk-overlay") ||
    enabledLayers.has("hydro-flow-arrows") ||
    enabledLayers.has("watershed-nodes");
  const waterwaysPath = needsWaterways ? "/geo/nst/waterways.geojson" : null;
  const waterways = useGeoJson<FeatureCollection<LineString, Record<string, unknown>>>(
    waterwaysPath,
  );
  const fisheries = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    demand.earth || enabledLayers.has("fisheries") ? "/geo/nst/fisheries.geojson" : null,
  );
  const heritage = useGeoJson<FeatureCollection<Point | Polygon | MultiPolygon, HeritageFeatureProps>>(
    "/geo/nst/heritage.geojson",
  );
  const floodRisk = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    demand.earth || demand.left("flood-brief") || enabledLayers.has("flood-risk-zones") ? "/geo/nst/flood-risk.geojson" : null,
  );

  // ── Yala-specific static GeoJSON ──────────────────────────────────────────
  const ringRoads = useGeoJson<FeatureCollection<LineString, Record<string, unknown>>>(
    enabledLayers.has("ring-roads") ? "/geo/nst/ring-roads.geojson" : null,
  );
  const riverBuffer = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("river-buffer") ? "/geo/nst/river-buffer.geojson" : null,
  );
  // AlphaEarth EO layers — may be absent in some deployments; fail gracefully.
  const alphaLandcover = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("alphaearth-landcover") ? "/geo/nst/alphaearth/landcover.geojson" : null,
  );
  const alphaFloodProne = useGeoJson<FeatureCollection<Polygon | MultiPolygon, Record<string, unknown>>>(
    enabledLayers.has("alphaearth-floodprone") ? "/geo/nst/alphaearth/floodprone.geojson" : null,
  );
  // HII 2025 MMS survey — flood marks + street elevations (m MSL); built by
  // apps/web/scripts/build_hii_geo.py from the HII open-data shapefiles.
  const floodMarks = useGeoJson<FeatureCollection<Point, FloodMarkProps>>(
    scenarioLevel != null || demand.left("flood-command") || enabledLayers.has("flood-marks") ? "/geo/nst/hii/flood-marks.geojson" : null,
  );
  // 2.1 MB — the heaviest single asset. Lazy: fetched the first time the
  // street layer is enabled (FLOOD lens) or a scenario is activated, then
  // browser-cached. FloodCommand shows a loading line until it lands.
  const [surveyStatus, setSurveyStatus] = useState<AssetStatus>("loading");
  const roadLevels = useGeoJson<FeatureCollection<Point, RoadLevelProps>>(
    enabledLayers.has("street-flood-sim") || scenarioLevel != null
      ? "/geo/nst/hii/road-levels.geojson"
      : null, setSurveyStatus,
  );

  const startCityDemo = useCallback(() => {
    if (!demoRestore.current) demoRestore.current = { layers: new Set(enabledLayers), view: { ...viewStateRef.current }, mode: viewMode, mapState: mapViewState, scenario: scenarioLevel, panel: mobilePanel };
    setCctvCommandOpen(false);
    setSelectedBuilding(null);
    setMobilePanel("map");
    setViewMode("3D");
    setScenarioLevel(null);
    setMapViewState({ kind: "custom", label: "City flyover" });
    setDemoStep(0);
    requestAnimationFrame(() => document.getElementById("city-flyover-controls")?.focus());
    setDemoPlaying(!prefersReducedMotion());
    const url = new URL(window.location.href); url.searchParams.set("demo", "city");
    window.history.replaceState(null, "", url);
  }, [enabledLayers, viewMode, mapViewState, scenarioLevel, mobilePanel]);
  const endCityDemo = useCallback(() => {
    const previous = demoRestore.current;
    setDemoPlaying(false);
    if (previous) {
      demoRestoring.current = true;
      setEnabledLayers(previous.layers); setViewMode(previous.mode);
      setMapViewState(previous.mapState); setScenarioLevel(previous.scenario); setMobilePanel(previous.panel);
    }
    setDemoStep(null);
    const url = new URL(window.location.href); url.searchParams.delete("demo");
    window.history.replaceState(null, "", url);
    queueMicrotask(() => document.querySelector<HTMLButtonElement>('button[aria-controls="topbar-more-menu"]')?.focus());
  }, []);
  useEffect(() => {
    if (demoStep == null) {
      if (demoRestoring.current && demoRestore.current) {
        flyCamera({ ...demoRestore.current.view, transitionDuration: 0 });
        demoRestoring.current = false; demoRestore.current = null;
      }
      return;
    }
    const { longitude, latitude, zoom, pitch, bearing } = CITY_FLYOVER[demoStep]!;
    setEnabledLayers(new Set<LayerId>(["satellite-esri", "municipality-buildings", "mahatat-3d", "waterways", ...(demoStep === CITY_FLYOVER.length - 1 ? ["street-flood-sim" as const, "flood-marks" as const] : [])]));
    flyCamera({ longitude, latitude, zoom, pitch, bearing, transitionDuration: prefersReducedMotion() ? 0 : 4500, transitionInterpolator: new FlyToInterpolator() });
  }, [demoStep, flyCamera]);
  useEffect(() => {
    if (!demoPlaying || demoStep == null) return;
    if (demoStep === CITY_FLYOVER.length - 1) { setDemoPlaying(false); return; }
    const timer = window.setTimeout(() => setDemoStep(demoStep + 1), 10000);
    return () => window.clearTimeout(timer);
  }, [demoPlaying, demoStep]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && demoStep != null) endCityDemo(); };
    const onVisibility = () => { if (document.hidden) setDemoPlaying(false); };
    window.addEventListener("keydown", onKey); document.addEventListener("visibilitychange", onVisibility);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("visibilitychange", onVisibility); };
  }, [demoStep, endCityDemo]);
  useEffect(() => {
    if (demoStep != null && (viewMode === "2D" || mapViewState.kind !== "custom" || mapViewState.label !== "City flyover")) {
      // A new operator task wins over the presentation; never fly back over it.
      setDemoPlaying(false); setDemoStep(null); demoRestore.current = null;
      const url = new URL(window.location.href); url.searchParams.delete("demo"); window.history.replaceState(null, "", url);
    }
  }, [demoStep, viewMode, mapViewState]);
  const demoBooted = useRef(false);
  useEffect(() => {
    if (demoBooted.current) return;
    demoBooted.current = true;
    if (new URLSearchParams(window.location.search).get("demo") === "city") startCityDemo();
  }, [startCityDemo]);
  const demoRoadIndex = useMemo(() => roadLevels ? buildScenarioIndex(roadLevels) : null, [roadLevels]);
  const demoStats = useMemo(() => scenarioLevel != null && demoRoadIndex ? floodScenarioStats(demoRoadIndex, floodMarks?.features ?? [], scenarioLevel) : null, [scenarioLevel, demoRoadIndex, floodMarks]);

  // ── Yala live feeds (API; render nothing if the endpoint 404s) ────────────
  // Deep South conflict feed retained as a no-op (NST is not an insurgency
  // province); the layer stays in the union but receives no data.
  const conflictIncidents = useFeed<ConflictIncident>(enabledLayers.has("conflict-incidents") ? `${API_BASE}/api/security/incidents` : "", 30 * 60_000);
  const floodGauges = useFeed<FloodGauge>(`${API_BASE}/api/flood/gauges`, 15 * 60_000);
  const damStatus = useFeed<DamStatus>(`${API_BASE}/api/flood/dam`, 30 * 60_000);
  const waterGaugesFeed = useFeed<WaterGauge>(`${API_BASE}/api/water/gauges`, 60_000, 25_000);
  const waterRainFeed = useFeed<RainfallStation>(`${API_BASE}/api/water/rain`, 60_000, 25_000);
  const ewsStations = useFeed<EwsStation>(`${API_BASE}/api/water/ews`, 60_000, 25_000);
  // Recheck observation clocks even if a failed poll retains the same array.
  const [observationNow, setObservationNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setObservationNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const gaugeDecision = useMemo(() => selectFloodGauge(waterGaugesFeed.data, waterGaugesFeed.fallbackTier, observationNow),
    [waterGaugesFeed.data, waterGaugesFeed.fallbackTier, observationNow]);
  const currentGauges = gaugeDecision.current;
  const currentRain = useMemo(() => !isObservationTier(waterRainFeed.fallbackTier) ? [] : waterRainFeed.data.filter(r => hasRainReading(r) && isCurrentObservation(r.observedAt, observationNow)), [waterRainFeed.data, waterRainFeed.fallbackTier, observationNow]);
  const waterGauges = { ...waterGaugesFeed, data: currentGauges };
  const waterRain = { ...waterRainFeed, data: currentRain };
  // Stale EWS remains on the map as historical evidence, never in current analysis.
  const dwrReports = useMemo(() => latestDwrReports(ewsStations.data, observationNow), [ewsStations.data, observationNow]);
  const ewsCurrent = useMemo(() => ewsStations.fallbackTier !== "live" ? [] : dwrReports.filter(st => !st.stale && isCurrentObservation(st.observedAt, observationNow)), [dwrReports, ewsStations.fallbackTier, observationNow]);
  const ewsMap = useMemo(() => dwrReports.map(st => ({...st, stale: ewsStations.fallbackTier !== "live" || st.stale || !isCurrentObservation(st.observedAt, observationNow)})), [dwrReports, ewsStations.fallbackTier, observationNow]);
  const modelBasins = useMemo(() => {
    const fetchedAge = (observationNow - Date.parse(waterBalance.loadedAt ?? "")) / 60_000;
    if (!["live", "scenario"].includes(waterBalance.fallbackTier) || waterBalance.ageMinutes > 10 || !Number.isFinite(fetchedAge) || fetchedAge < -5 || fetchedAge > 10) return [];
    const ids = new Set(waterGauges.data.map(g => g.id));
    return waterBalance.data.map(b => {
      const gauges = b.gauges.filter(g => ids.has(g.id));
      const etas = gauges.map(g => g.etaOvertopH).filter((h): h is number => h != null && Number.isFinite(h) && h > 0);
      return {...b, gauges, worstEtaOvertopH: etas.length ? Math.min(...etas) : null,
        suggestedScenarioM: gauges.length === b.gauges.length ? b.suggestedScenarioM : null};
    });
  }, [waterBalance.data, waterBalance.loadedAt, waterBalance.fallbackTier, waterBalance.ageMinutes, waterGauges.data, observationNow]);
  // The adapter labels its derived ledger as scenario even with live inputs.
  // Preserve that explicitly labelled model view, but never promote a scenario
  // into current warnings, village priorities or map hazard decisions.
  const currentBasins = useMemo(() => waterBalance.fallbackTier === "live" ? modelBasins : [], [waterBalance.fallbackTier, modelBasins]);
  const { locale } = useLocale();
  const waterCameras = useMemo(() => cctv.data.filter(camera => camera.category === "water"), [cctv.data]);
  const stationReading = useMemo(() => buildSituationHeadline({
    gauges: gaugeDecision.gauge ? [gaugeDecision.gauge] : [], now: observationNow, basins: currentBasins, cameras: waterCameras,
    ageMinutes: currentGauges.length ? waterGaugesFeed.ageMinutes : null,
    tier: waterGaugesFeed.fallbackTier, lang: locale === "th" ? "th" : "en",
  }), [gaugeDecision, currentGauges, observationNow, currentBasins, waterCameras, waterGaugesFeed.ageMinutes, waterGaugesFeed.fallbackTier, locale]);
  const selectedGauge = gaugeDecision.gauge;

  const locateGauge = (gauge: WaterGauge) => {
    setEnabledLayers(previous => previous.has("water-gauges") ? previous : new Set([...previous, "water-gauges"]));
    setMobilePanel("map");
    flyTo(gauge.lng, gauge.lat, 14);
    requestAnimationFrame(() => document.getElementById("city-map")?.focus());
  };
  const showWatershed = () => {
    const [sw, ne] = areas["tha-dee"].bounds;
    const camera = baseMapRef.current?.getMap().cameraForBounds([[...sw], [...ne]], { padding: 34, bearing: 0 });
    if (!camera?.center || camera.zoom == null) return;
    const [longitude, latitude] = maplibregl.LngLat.convert(camera.center).toArray();
    changeBasemap("terrain");
    setViewMode("2D");
    setMobilePanel("map");
    flyCamera({ longitude, latitude, zoom: camera.zoom, bearing: 0, pitch: 0 });
    requestAnimationFrame(() => document.getElementById("city-map")?.focus());
  };
  const openTerrainSources = () => {
    if (isMobile) setMobilePanel("layers");
    else { setCctvCommandOpen(false); setMapToolsOpen(true); }
    requestAnimationFrame(() => {
      const details = document.querySelector<HTMLDetailsElement>("#map-tools-panel .terrain-source");
      if (!details) return;
      details.open = true;
      details.querySelector("summary")?.focus();
    });
  };
  const openGaugeBrief = () => {
    setMobilePanel("brief");
    requestAnimationFrame(() => document.getElementById("gauge-brief")?.focus());
  };
  const closeTown = useCallback(() => {
    setOldTown(false);
    if (location.hash === "#old-town") window.history.replaceState(null, "", location.pathname + location.search);
  }, []);
  const returnToCity = () => {
    closeTown();
    setSelectedBuilding(null);
    setViewMode("2D");
    setEnabledLayers(new Set(LENSES.find(l => l.id === lens)!.layers.filter(id => layerCanEnable(id))));
    flyCamera({ ...NST.defaultView, pitch: 0, bearing: 0 });
    document.getElementById("city-map")?.focus();
  };
  const framedRef = useRef(false);
  const openTown = useCallback(() => {
    setMobilePanel("map");
    if (!mapSupported) return;
    // Deep links can run before a first pointer event or a late gauge response.
    framedRef.current = true;
    setDemoPlaying(false);
    setDemoStep(null);
    demoRestore.current = null;
    setSelectedBuilding(null);
    setOldTown(true);
    setEnabledLayers(previous => new Set<LayerId>([
      ...[...previous].filter(id => !SATELLITE_BASE_LAYERS.includes(id)), "municipality-buildings", "mahatat-3d"
    ]));
    if (is3D) flyCamera(OLD_TOWN);
    else {
      pendingTown.current = true;
      setViewMode("3D");
    }
    const url = new URL(location.href);
    url.searchParams.delete("demo");
    url.hash = "old-town";
    history.replaceState(null, "", url);
    requestAnimationFrame(() => document.getElementById("city-map")?.focus());
  }, [is3D, flyCamera, mapSupported]);
  const initialTown = useRef(true);
  useEffect(() => {
    const followLink = () => {
      if (location.hash === "#old-town") openTown();
      else closeTown();
    };
    if (initialTown.current && location.hash === "#old-town") openTown();
    initialTown.current = false;
    window.addEventListener("nst:old-town", openTown);
    window.addEventListener("hashchange", followLink);
    return () => {
      window.removeEventListener("nst:old-town", openTown);
      window.removeEventListener("hashchange", followLink);
    };
  }, [openTown, closeTown]);
  const focusTemple = () => {
    closeTown();
    if (demoStep != null) {
      setDemoPlaying(false);
      setDemoStep(null);
      demoRestore.current = null;
      const url = new URL(window.location.href);
      url.searchParams.delete("demo");
      window.history.replaceState(null, "", url);
    }
    setMobilePanel("map");
    if (!is3D) {
      templeFocusRequested.current = true;
      setViewMode("3D");
    } else {
      flyCamera({ longitude: MAHATAT_CENTER.lng, latitude: MAHATAT_CENTER.lat, zoom: 18.2, pitch: 60, bearing: -18, transitionDuration: prefersReducedMotion() ? 0 : 700, transitionInterpolator: new FlyToInterpolator() });
    }
    setEnabledLayers(previous => new Set([...previous, "municipality-buildings", "mahatat-3d"]));
    setSelectedBuilding(null);
  };

  // Who to move first: the provincial flood-risk village register joined with
  // population + district bedridden/homebound/disabled counts
  // (scripts/buildEvacData.py), ranked live against the gauges below.
  const [evacData, setEvacData] = useState<EvacData | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/data/evac/villages.json", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: EvacData) => setEvacData(j))
      .catch(() => { /* panel shows its loading/empty note; map layer stays empty */ });
    return () => ctrl.abort();
  }, []);
  // First open: frame the city AND its worst gauge, once, so the first map a
  // mayor sees shows the water that matters. A user who has already touched
  // the map (or asked for a view) is never overridden.
  const mapTouchedRef = useRef(false);
  useEffect(() => {
    const touched = () => { mapTouchedRef.current = true; };
    window.addEventListener("pointerdown", touched, { capture: true, once: true });
    window.addEventListener("wheel", touched, { capture: true, once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", touched, { capture: true });
      window.removeEventListener("wheel", touched, { capture: true });
    };
  }, []);
  useEffect(() => {
    if (framedRef.current || mapTouchedRef.current || !stationReading.gauge) return;
    framedRef.current = true;
    const base = viewStateRef.current;
    const box = mapHostRef.current?.getBoundingClientRect();
    const px = box ? Math.min(box.width - 120, box.height - 190) : 360;
    const gauge = stationReading.gauge;
    const frame = frameCityAndWorstGauge(waterGauges.data, { lng: base.longitude, lat: base.latitude }, px, gauge);
    if (frame) flyTo(frame.lng, frame.lat, frame.zoom);
  }, [waterGauges.data, flyTo, stationReading.gauge]);

  const evacCoverage = useMemo(
    () => ({
      // null until the feed has answered — 0 must mean "offline", never "not loaded yet".
      rivers: waterGauges.fallbackTier === "loading" ? null : waterGauges.data.filter(hasRiverReading).length,
      rain: waterRain.fallbackTier === "loading" ? null : waterRain.data.filter(hasRainReading).length,
      warnings: ewsStations.fallbackTier === "loading" ? null : ewsCurrent.filter(hasDwrClassification).length,
    }),
    [waterGauges.fallbackTier, waterGauges.data, waterRain.fallbackTier, waterRain.data, ewsStations.fallbackTier, ewsCurrent],
  );
  const evacRows = useMemo<EvacRow[]>(
    () =>
      evacData
        ? rankEvacuation({
            data: evacData,
            gauges: waterGauges.data,
            basins: currentBasins,
            ews: ewsCurrent,
            rain: waterRain.data,
            cameras: cctv.data.filter((c) => c.category === "water"),
          })
        : [],
    [evacData, waterGauges.data, currentBasins, ewsCurrent, waterRain.data, cctv.data],
  );
  const evacSummary = useMemo(() => summarizeEvacuation(evacRows), [evacRows]);
  const ridReservoirs = useFeed<RidReservoir>(`${API_BASE}/api/water/reservoirs-rid`, 60 * 60_000);
  // GISTDA water-level posts (static reference, 2021 upload) — daily is plenty.
  const levelPosts = useFeed<GistdaLevelPost>(demand.levelPosts ? `${API_BASE}/api/gistda/level-posts` : "", 24 * 60 * 60_000);
  // GISTDA SAR flood footprint (Nov 2025 event, static) — daily.
  const floodExtent = useFeed<GistdaFloodExtentTambon>(enabledLayers.has("flood-extent-2025") ? `${API_BASE}/api/gistda/flood-extent` : "", 24 * 60 * 60_000);
  const nationalWaterways = useFeed<WaterwayFeature>(enabledLayers.has("national-waterways") ? `${API_BASE}/api/water/national-waterways` : "", 7 * 24 * 60 * 60_000);
  // NOTE: keep this under ~24.8 days (setInterval's 32-bit-ms ceiling — see
  // useFeed's MAX_SAFE_INTERVAL_MS clamp) even though this is static 2021 data.
  const unosatExposure = useFeed<UnositRecord>(enabledLayers.has("unosat-2021-exposure") ? `${API_BASE}/api/flood/unosat-2021` : "", 7 * 24 * 60 * 60_000);
  const southernRisk = useFeed<SouthernFloodRiskFeed>(`${API_BASE}/api/flood/south/risk`, 2 * 60_000, 25_000, 15 * 60_000);
  const southernRivers = useFeed<SouthernRiverCascadeFeed>(`${API_BASE}/api/flood/south/rivers`, 10 * 60_000, 25_000, 30 * 60_000);
  const regionalRisk = currentRisk(southernRisk, Date.now());
  const currentCascade = currentRivers(southernRivers, Date.now());
  const floodRiskVillages = useFeed<FloodRiskVillage>(demand.left("flood-risk-villages") ? `${API_BASE}/api/flood-risk-villages` : "", 24 * 60 * 60_000);
  const damageHotspots = useFeed<DamageHotspotSummary>(demand.left("damage-hotspots") ? `${API_BASE}/api/damage-hotspots` : "", 7 * 24 * 60 * 60_000);
  const flights = useFeed<FlightFids>(demand.left("flights-panel") ? `${API_BASE}/api/flights` : "", 90 * 60_000);

  const worldWeather = useWorldWeather();
  const hostWeather = useMemo(() => {
    // Prefer browser-side Open-Meteo data (richer fields).
    const city = worldWeather.find((c) => c.city.id === "nst");
    if (city) {
      const { city: _city, fetchedAt: _fetchedAt, ...rest } = city;
      return rest;
    }
    // Fall back to backend /api/weather when browser fetch fails (Safari, CSP, offline).
    const snap = weather.data?.[0];
    if (!snap) return null;
    return {
      tempC: snap.tempC,
      apparentTempC: snap.feelsLikeC,
      humidity: snap.humidity,
      rainNow: snap.precipMm,
      windKmh: snap.windKmh,
      windDeg: null,
      uv: null,
      cloudPct: null,
      pressurehPa: null,
      visKm: null,
      isDay: null,
      condition: snap.condition,
      sunrise: null,
      sunset: null,
      daily: [],
    };
  }, [worldWeather, weather.data]);

  const hostPulse = useMemo(() => {
    const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const openReports = cityReports.data.filter((r) => r.status !== "resolved").length;
    const news24h = news.data.filter((n) => {
      const t = new Date(n.publishedAt).getTime();
      return !Number.isNaN(t) && t >= oneDayAgo;
    }).length;
    return {
      iticEvents: iticEvents.data.length,
      openReports,
      news24h,
      shuttleLive: shuttle.data.length,
    };
  }, [iticEvents.data, cityReports.data, news.data, shuttle.data]);

  // Traffic samples — recomputed when hour or roads change
  const trafficSamples = useMemo(() => {
    if (!roads) return [];
    return buildTrafficSamples(roads, hour, { isWeekend });
  }, [roads, hour, isWeekend]);

  // ── Mobile-GPU resilience ────────────────────────────────────────────────
  // deck.gl's HeatmapLayer needs float-texture render targets, and its KDE
  // shaders fail to COMPILE outright on a range of Android drivers (observed
  // in production: "traffic-heatmap-weights-transform-fragment" rejected on a
  // phone, killing the whole map on the default OPS lens). Two guards:
  //  1. proactive — when the device doesn't advertise float32 render support,
  //     never construct the HeatmapLayer at all;
  //  2. reactive — if any layer still throws (exotic driver quirks the feature
  //     flags don't capture), Deck's onError flips the same switch, swapping
  //     in the ScatterplotLayer fallback on the next frame instead of letting
  //     luma's shader-error output replace the mayor's dashboard.
  const [gpuHeatmapOk, setGpuHeatmapOk] = useState(true);
  const handleDeviceInitialized = useCallback((device: unknown) => {
    try {
      // luma.gl Device.features is Set-like; typed structurally so we don't
      // have to add @luma.gl/core as a direct dependency for one type.
      const features = (device as { features?: { has(f: string): boolean } } | null)?.features;
      if (features && !features.has("float32-renderable-webgl")) setGpuHeatmapOk(false);
    } catch {
      // Leave optimistic — the onError fallback below still protects us.
    }
  }, []);
  const handleDeckError = useCallback((error: Error, layer?: { id?: string }) => {
    const layerId = String(layer?.id ?? "");
    const msg = error?.message ?? String(error);
    // Picking/context-loss noise during a drag is not an operator-facing
    // failure — swapping heatmaps or logging every frame is what froze the
    // canvas after a shader hiccup.
    if (/context lost|CONTEXT_LOST|picking/i.test(msg)) return;
    if (layerId.includes("heatmap") || /shader|compil/i.test(msg)) {
      setGpuHeatmapOk(false);
      return;
    }
    console.error("[deck.gl]", layerId, error);
  }, []);

  // Photorealistic 3D Tiles (Google) — must be called at top level (Rules of Hooks)
  const tile3d = useTile3DLayer({
    visible: enabledLayers.has("tile3d-buildings"),
    source: "google",
  });

  // Watershed cascade summaries — the ONE canonical computation, shared by the
  // static flow line/nodes (watershedNodesLayer, below) and the animated flow
  // dots, so both always agree on current status.
  const watershedSummaries = useMemo(
    () => summarizeWatershed(waterGauges.data, waterRain.data, ewsCurrent, floodGauges.data),
    [waterGauges.data, waterRain.data, ewsCurrent, floodGauges.data],
  );

  // Per-amphoe FFPI rollup — feeds both the on-map pins (overflow band ↑
  // visible) and the FlashFloodAlert popup. Computed once at memo so the
  // pins don't recompute per render.
  const ffpiRank = useMemo(() => {
    const buckets = new Map<string, WaterGauge[]>();
    for (const g of waterGauges.data) {
      const key = (g.amphoe ?? "").toLowerCase().replace(/\s+/g, " ").trim();
      if (!key) continue;
      let l = buckets.get(key);
      if (!l) { l = []; buckets.set(key, l); }
      l.push(g);
    }
    return rankFfpi({ rain: waterRain.data, ews: ewsCurrent, gaugesByAmphoe: buckets, limit: 12 });
  }, [waterRain.data, ewsCurrent, waterGauges.data]);
  // Live sensor signal cards — recomputed whenever any telemetry feed lands.
  const sensorInsights = useMemo(
    () =>
      buildSensorInsights({
        gauges: waterGauges.data,
        rain: waterRain.data,
        ews: ewsCurrent,
        reservoirs: ridReservoirs.data,
        basins: currentBasins,
      }),
    [waterGauges.data, waterRain.data, ewsCurrent, ridReservoirs.data, currentBasins],
  );
  // The REAL คลองท่าดี geometry (lib/thaDee.ts) — the animated dots and the
  // cascade line follow the river, not straight segments between zone
  // centroids. Falls back to the centroid path only until waterways load.
  const thaDeeFlow = useMemo(() => {
    const real = stitchThaDeePath(waterways as Parameters<typeof stitchThaDeePath>[0]);
    return real.length >= 2 ? real : thaDeeFlowPath(watershedSummaries);
  }, [waterways, watershedSummaries]);
  // Dots reuse the cascade's real live status color (not a new invented
  // signal) — flood-state cascade animates red, calm animates green/blue.
  const thaDeeFlowColor = ZONE_STATUS_RGB[worstStatus(watershedSummaries.filter(isThaDeeZone))];
  const flowAnim = useFlowAnimation({
    visible: enabledLayers.has("watershed-nodes"),
    pausedRef: mapBusyRef,
    flowPath: thaDeeFlow,
    color: thaDeeFlowColor,
  });

  // ALL-waterways blinking arrows (direction + amount). Prepared once per
  // waterway/gauge change, then blinked by useWaterwayFlow into ONE TextLayer
  // appended in allLayers so a 10 Hz tick never rebuilds the rest of the map.
  // Thickness = live discharge (or fullness × qmax) when a gauge is near the
  // reach; MODELLED from slope class otherwise.
  const waterwayFlowEnabled = enabledLayers.has("waterway-flow");
  // The branch's arrow system supersedes the dot-cloud + chevron renderers:
  // the same job (which way, how much) with discharge instead of a flow class,
  // plus labels and a city-inflow number. Its own MAX_TOTAL_ARROWS cap is the
  // scale guard, so main's trunk-thinning LOD is not needed here.
  const preparedArrows = useMemo(() => {
    if (!waterways?.features?.length) return [] as PreparedRiver[];
    return prepareRiverArrows(
      waterways.features as unknown as Feature<LineString | MultiLineString, WaterwayArrowProps>[],
      waterGauges.data,
    );
  }, [waterways, waterGauges.data]);
  const cityInflow = useMemo(() => summarizeCityInflow(waterGauges.data), [waterGauges.data]);
  const waterwayFlow = useWaterwayFlow(preparedArrows, waterwayFlowEnabled, mapBusyRef);
  const riverLabels = useMemo(() => {
    if (!waterwayFlowEnabled || preparedArrows.length === 0) return [] as Layer[];
    return [riverTypographyLayer(riverTypographyData(preparedArrows, cityInflow))];
  }, [waterwayFlowEnabled, preparedArrows, cityInflow]);


  // RainViewer live radar nowcast (animated precipitation).
  const rainRadar = useRainRadar(enabledLayers.has("precip-radar"));

  // Google Map Tiles sessions — minted lazily when the layer is first enabled.
  const googleSatSession = useGoogleTileSession("satellite", enabledLayers.has("google-satellite"));
  const googleTrafficSession = useGoogleTileSession("traffic", enabledLayers.has("google-traffic"));

  // Quantized zoom level — only changes when crossing the discrete thresholds
  // used for maxRoofs. Prevents the layers useMemo from firing on every zoom tick.
  const zoomBucket = observed.zoomBucket;
  // waterway-flow layer is gated on zoomBucket (skipped at province/city scale
  // so the ~4k-dot animation doesn't drown the watershed cascade). Use the
  // bucket here too — same LOD contract as the buildings/roads above.
  const flowOverview = zoomBucket !== 2;

  // Pre-memoize the two largest layers (20,877 buildings each). The umbrella
  // `layers` memo below has ~40 deps including SWR feed polls — if any of those
  // change, the buildings/roofs GeoJsonLayer would otherwise be re-instantiated
  // and deck.gl would re-tessellate. With a stable reference, deck.gl sees the
  // same layer object and skips the diff entirely.
  // The dedicated chedi mesh replaces its footprint prism, rather than being
  // hidden inside a duplicate 56m box. Keep the source feature for search.
  const chediModelEnabled = enabledLayers.has("mahatat-3d");
  const buildingGeometryEnabled = enabledLayers.has("municipality-buildings") || enabledLayers.has("campus-buildings");
  const automaticChedi = is3D && buildingGeometryEnabled;
  const renderedBuildings = useMemo(() => cityBuildings && (chediModelEnabled || automaticChedi) && is3D
    ? { ...cityBuildings, features: cityBuildings.features.filter(f => f.properties.id !== "hand/mahatat-chedi" && f.properties.id !== "way/774945305") }
    : cityBuildings, [cityBuildings, chediModelEnabled, automaticChedi, is3D]);
  const memoizedBuildingsLayer = useMemo<Layer | null>(
    // zoomBucket is in the deps so the layer re-creates when the camera crosses
    // a bucket boundary — that's when the LOD filter (zoom 0 keeps only landmarks,
    // zoom 1 keeps all but drops pickable, zoom 2 keeps everything) changes. The
    // re-tessellation cost is paid only at the few bucket boundaries the user
    // actually crosses, not on every pan/zoom tick.
    () => buildingGeometryEnabled && renderedBuildings ? (buildingsLayer(renderedBuildings, { extruded: is3D, ghosted: isSubstructure, zoomBucket }) as Layer) : null,
    [renderedBuildings, is3D, isSubstructure, zoomBucket, buildingGeometryEnabled],
  );
  const memoizedRoofsLayer = useMemo<Layer | null>(
    () => {
      if (!buildingGeometryEnabled || !renderedBuildings || !is3D || isSubstructure) return null;
      return buildingRoofsLayer(renderedBuildings, { zoomBucket }) as Layer;
    },
    [renderedBuildings, is3D, isSubstructure, zoomBucket, buildingGeometryEnabled],
  );

  const aerialRoofsOn = is3D && !isSubstructure && buildingGeometryEnabled && enabledLayers.has("satellite-esri") && zoomBucket > 0;
  const memoizedAerialRoofs = useMemo(() => aerialRoofsOn && renderedBuildings ? aerialRoofsLayer(renderedBuildings.features) : null, [aerialRoofsOn, renderedBuildings]);

  const layers = useMemo<Layer[]>(() => {
    const out: Layer[] = [];
    // Imagery first — renders beneath all vector data. ALL satellite rasters
    // ride deck.gl's TileLayer + BitmapLayer: MapLibre raster <Source> overlays
    // don't paint in this <DeckGL><Map> setup (verified: 0 tile requests), so
    // the proven deck.gl pattern (terrain/himawari) is used for every raster.
    // 3D topographic relief (Khao Luang) — extruded elevation grid, at TRUE
    // scale so the ground the city stands on is the same ground the buildings
    // are extruded from. See the note block on terrain3dLayer: at 6× the 5 m
    // coastal plain lifted to 30 m and swallowed the median 13 m building.
    if (is3D && enabledLayers.has("terrain-3d") && terrainGrid) out.push(terrain3dLayer(terrainGrid) as Layer);
    if (enabledLayers.has("satellite-himawari")) out.push(himawariInfraredLayer(0.55) as Layer);
    if (enabledLayers.has("satellite-esri")) out.push(esriSatelliteLayer(1) as Layer);
    // AirDash air-quality field (WAQI raster, token proxied through the API).
    if (enabledLayers.has("air-waqi-field")) out.push(waqiAirFieldLayer(API_BASE, 0.55) as Layer);
    for (const g of GIBS_LAYERS) {
      if (enabledLayers.has(g.id as LayerId))
        out.push(gibsLayer(g.product, undefined, g.opacity, { format: g.format, level: g.level as 6 | 7 | 8 | 9 }) as Layer);
    }
    // Google satellite/traffic need a minted session token (lazy); the layer is
    // only added once the token resolves so we never request tiles unauthenticated.
    if (enabledLayers.has("google-satellite") && googleSatSession)
      out.push(googleTilesLayer(googleTileTemplate(googleSatSession), 1, "google-satellite") as Layer);
    if (enabledLayers.has("google-traffic") && googleTrafficSession)
      out.push(googleTilesLayer(googleTileTemplate(googleTrafficSession), 0.85, "google-traffic") as Layer);
    const showBoundaryFill =
      enabledLayers.has("municipality-boundary-fill") ||
      enabledLayers.has("municipality-boundary");
    const showBoundaryLine = enabledLayers.has("municipality-boundary-line") || showBoundaryFill;
    if ((showBoundaryLine || showBoundaryFill) && campus)
      out.push(campusBoundaryLayer(campus, { filled: showBoundaryFill, stroked: showBoundaryLine }) as Layer);
    if ((enabledLayers.has("municipality-buildings") || enabledLayers.has("campus-buildings")) && memoizedBuildingsLayer)
      out.push(memoizedBuildingsLayer);
    if ((enabledLayers.has("municipality-buildings") || enabledLayers.has("campus-buildings")) && memoizedRoofsLayer)
      out.push(memoizedRoofsLayer);
    if (memoizedAerialRoofs) out.push(memoizedAerialRoofs);
    // Nomination-dimensioned parametric chedi, at 1:1 scale. Its duplicate
    // footprint prism is excluded above when this model is enabled in 3D.
    out.push(...(mahatat3DLayer(enabledLayers.has("mahatat-3d"), 1) as Layer[]));
    if (!chediModelEnabled && automaticChedi)
      out.push(...mahatat3DLayer(true, 1));
    // Photorealistic 3D Tiles (Google) — textured glTF mesh streamed by deck.gl
    if (tile3d.layer) out.push(tile3d.layer as Layer);
    if (enabledLayers.has("road-network") && roads)
      out.push(roadNetworkLayer(roads as unknown as FeatureCollection<LineString, ClassifiedRoadProps>, { zoomBucket }) as Layer);
    if (enabledLayers.has("transit-lines") && transitLines)
      out.push(transitLinesLayer(transitLines) as Layer);
    if (enabledLayers.has("traffic-heatmap") && trafficSamples.length > 0)
      out.push((gpuHeatmapOk ? trafficHeatmapLayer(trafficSamples) : trafficDensityFallbackLayer(trafficSamples)) as Layer);
    if (enabledLayers.has("transit-stations") && transitStations) out.push(transitStationsLayer(transitStations) as Layer);
    if (enabledLayers.has("cctv-cameras")) out.push(cctvLayer(cctv.data) as Layer);
    if (enabledLayers.has("cctv-water-level"))
      out.push(cctvLayer(cctv.data.filter((c) => c.category === "water"), "cctv-water-level") as Layer);
    if (enabledLayers.has("level-posts") && levelPosts.data.length > 0)
      out.push(levelPostsLayer(levelPosts.data) as Layer);
    if (enabledLayers.has("evac-villages") && evacRows.length > 0)
      out.push(evacVillagesLayer(evacRows, terrainOn ? .64 : 1) as Layer);
    if (enabledLayers.has("flood-extent-2025") && floodExtent.data.length > 0)
      out.push(floodExtentLayer(floodExtent.data) as Layer);
    if (enabledLayers.has("incidents-city-reports")) out.push(incidentLayer("incidents-city-reports", cityReports.data) as Layer);
    if (enabledLayers.has("incidents-itic")) out.push(incidentLayer("incidents-itic", iticEvents.data) as Layer);
    // Maritime
    if (enabledLayers.has("maritime-overlay")) out.push(maritimeOverlayLayer() as Layer);
    if (enabledLayers.has("port-infrastructure") && maritime?.ports) out.push(portInfrastructureLayer(maritime.ports) as Layer);
    if (enabledLayers.has("ferry-terminals") && maritime?.ferries) out.push(ferryTerminalsLayer(maritime.ferries) as Layer);
    if (enabledLayers.has("navigation-aids") && maritime?.navAids) out.push(navigationAidsLayer(maritime.navAids) as Layer);
    // Open data
    if (enabledLayers.has("datago-points") && datago.data.length > 0) out.push(datagoPointsLayer(datago.data) as Layer);
    // AirDash concentration wash + Air4Thai station dots
    if (enabledLayers.has("air-heatmap")) {
      const airPts = [...air4thai.data, ...airQuality.data];
      if (airPts.length > 0) {
        out.push(
          (gpuHeatmapOk ? airPm25HeatmapLayer(airPts) : airPm25DensityFallbackLayer(airPts)) as Layer,
        );
      }
    }
    if (enabledLayers.has("air4thai-stations") && air4thai.data.length > 0) out.push(air4thaiLayer(air4thai.data) as Layer);
    // GISTDA POI Digital Twin (authoritative Thai government POIs)
    if (enabledLayers.has("gistda-pois") && gistdaPois.data.length > 0) out.push(gistdaPoiLayer(gistdaPois.data) as Layer);
    // GISTDA LOD2 Solar Irradiance (building rooftop solar potential)
    if (enabledLayers.has("gistda-solar") && gistdaSolar.data.length > 0) out.push(gistdaSolarLayer(gistdaSolar.data) as Layer);
    // GISTDA Land Use / Land Cover
    if (enabledLayers.has("gistda-landuse") && gistdaLandUse.data.length > 0) out.push(gistdaLandUseLayer(gistdaLandUse.data) as Layer);
    // News pins — geocoded headlines so the mayor sees "which market" at a glance
    if (enabledLayers.has("news-pins") && news.data.length > 0) out.push(newsPinsLayer(news.data) as Layer);
    // Civic POIs (province-wide OSM: hospitals/schools/police/fire/temples/markets/...)
    if (enabledLayers.has("civic-points") && civicPoints) out.push(civicPointsLayer(civicPoints, { zoomBucket }) as Layer);
    // Waterways (canals + rivers + drains)
    if (enabledLayers.has("waterways") && waterways) out.push(waterwaysLayer(waterways, terrainOn) as Layer);
    // Unreviewed reaches stay neutral. Current measurements remain on station markers.
    if (enabledLayers.has("flood-risk-overlay") && waterways) {
      out.push(...(floodRiskOverlayLayer(waterways, waterGauges.data) as Layer[]));
    }
    // River thickness by discharge — the amount signal on the water itself.
    // A separate toggle from the arrow layer so the operator can turn the
    // "how much" signal off.
    if (waterwayFlowEnabled && preparedArrows.length > 0)
      out.push(riverFlowWidthLayer(preparedArrows) as Layer);

    // National waterways (NST province from Overpass API)
    if (enabledLayers.has("national-waterways") && nationalWaterways.data.length > 0)
      out.push(nationalWaterwaysLayer(nationalWaterways.data) as Layer);

    // UNOSAT 2021 population exposure
    if (enabledLayers.has("unosat-2021-exposure") && unosatExposure.data.length > 0)
      out.push(unosatExposureLayer(unosatExposure.data[0]!.tambonRecords) as Layer);
    // Fishing zones
    if (enabledLayers.has("fisheries") && fisheries) out.push(fisheriesLayer(fisheries) as Layer);
    // Heritage: explicit toggles so operators can remove these overlays for a clean aerial view.
    if (heritage) {
      const districtFc = {
        type: "FeatureCollection" as const,
        features: heritage.features.filter(f => f.properties.kind === "old-town-district"),
      } as FeatureCollection<Polygon | MultiPolygon, HeritageFeatureProps>;
      const spiresFc = {
        type: "FeatureCollection" as const,
        features: heritage.features.filter(f => f.properties.kind !== "old-town-district"),
      } as FeatureCollection<Point, HeritageFeatureProps>;
      if (enabledLayers.has("heritage-old-town")) {
        const dist = oldTownDistrictLayer(districtFc);
        if (dist) out.push(dist as Layer);
      }
      if (enabledLayers.has("heritage-temple-spires")) {
        out.push(...(templeSpiresLayer(spiresFc) as Layer[]));
      }
    }
    // Flood-risk polygons
    if (enabledLayers.has("flood-risk-zones") && floodRisk) out.push(floodRiskLayer(floodRisk) as Layer);
    // WRF-ROMS forecast-rain grid — a translucent wash; push before the
    // vector flood layers so marks/gauges/streets stay readable above it.
    if (enabledLayers.has("wrf-rain-grid") && wrfGrid.data.length > 0)
      out.push(wrfRainGridLayer(wrfGrid.data[0]) as Layer);
    // Surveyed high-water marks (HII 2025) — the ground truth.
    if (enabledLayers.has("flood-marks") && floodMarks)
      out.push(...(floodMarksLayer(floodMarks) as Layer[]));

    // ── Yala — circular-city signature + hydrology + EO ───────────────────
    // AlphaEarth EO polygons render beneath the vector signature layers.
    if (enabledLayers.has("alphaearth-landcover") && alphaLandcover)
      out.push(alphaEarthLandcoverLayer(alphaLandcover) as Layer);
    if (enabledLayers.has("alphaearth-floodprone") && alphaFloodProne)
      out.push(alphaEarthFloodProneLayer(alphaFloodProne) as Layer);
    if (enabledLayers.has("river-buffer") && riverBuffer) out.push(riverBufferLayer(riverBuffer) as Layer);
    if (enabledLayers.has("ring-roads") && ringRoads)
      out.push(ringRoadsLayer(ringRoads as unknown as Parameters<typeof ringRoadsLayer>[0]) as Layer);
    // ── Yala — Deep South security (aggregate choropleth, never points) ───
    if (enabledLayers.has("conflict-choropleth") && provinceBoundaries)
      out.push(...(conflictChoroplethLayer(provinceBoundaries) as Layer[]));
    if (enabledLayers.has("poverty-choropleth") && districtBoundaries)
      out.push(povertyChoroplethLayer(districtBoundaries) as Layer);
    // Legacy point-incident layer retained for non-SEC contexts; SEC lens uses the choropleth.
    if (enabledLayers.has("conflict-incidents") && conflictIncidents.data.length > 0)
      out.push(conflictIncidentsLayer(conflictIncidents.data) as Layer);
    if (enabledLayers.has("security-news") && news.data.length > 0)
      out.push(securityNewsLayer(news.data) as Layer);
    // ── Watershed upstream→city cascade (Tha Dee flow nodes) ──────────────
    // ETA-arc rings render first so the markers/verdict pills stay on top:
    // the rings are the "exposure envelope" backdrop, the markers carry the
    // per-zone status + verdict. Both come from the same `summaries` so they
    // share their lifecycle (turn on/off together when `watershed-nodes`
    // toggles). (The animated flow dots are composed OUTSIDE this memo —
    // see allLayers below — so their ~10 Hz layer swaps never rebuild this
    // whole array.)
    // The cascade line now follows the real river (thaDeeFlow). The ETA
    // rings + wide status bands that used to stack on top were the "random
    // geometry" complaint — three concentric circles and straight bands
    // between centroids read as nothing on a map. The zone markers stay (they
    // are the sensor readouts on the line); the ring/band info lives in the
    // rail panels (WATERSHED // UPSTREAM → CITY, Water Balance).
    // Watershed cascade nodes + metro subway line — PROVINCE SCALE ONLY.
    // The cascade path spans ~50 km from Khao Luang to Pak Phanang Bay;
    // at city zoom (zoomBucket >= 1) it crosses the entire viewport as a
    // giant curve that competes with the actual city buildings + streets.
    // Hide at city zoom so the user sees the real rivers + roads in the
    // city, not a metaphor drawn over them. The metro infographic modal
    // is still available if the user wants the cascade metaphor.
    if (
      enabledLayers.has("watershed-nodes") &&
      waterGauges.data.length > 0 &&
      zoomBucket === 0
    ) {
      out.push(...(watershedNodesLayer(watershedSummaries, currentBasins, thaDeeFlow) as Layer[]));
      // Kid-readable "subway" line on top of the cascade — same data, but
      // rendered with the metro-map metaphor (rounded status-coloured stroke
      // + station markers at KW / LS / CITY / Bay + bilingual labels). The
      // headline "kindergarten water flowing" visual — the operator (and a
      // 5-year-old) sees the cascade as a subway line, not a plain connector.
      // Gated to province zoom so it doesn't dominate the city view.
      out.push(...(metroRouteLayer(watershedSummaries, { translucent: true }) as Layer[]));
    }
    // ── Province-scale hydrology: district boundaries + flow arrows + mountain + bay ──
    // The Songkhla-style printed-map view. Renders ON TOP of the basemap but
    // BELOW the watershed cascade (so the cascade markers don't get hidden by
    // a sea of arrows). The arrows are static triangle polygons computed from
    // each waterway's geometry — they always point downstream regardless of
    // the user's panning direction.
    if (
      (enabledLayers.has("district-boundaries") || enabledLayers.has("hydro-flow-arrows")) &&
      waterways?.features?.length &&
      zoomBucket === 0
    ) {
      if (enabledLayers.has("hydro-flow-arrows")) {
        out.push(...(hydroFlowArrowsLayer(waterways) as Layer[]));
      }
      if (enabledLayers.has("district-boundaries") && districtBoundaries) {
        // The fetched districtBoundaries is a Polygon | MultiPolygon
        // collection — narrow to Polygon for the label centroid math.
        const polyOnly = {
          type: "FeatureCollection",
          features: districtBoundaries.features.filter(
            (f) => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon",
          ),
        } as FeatureCollection<Polygon, { id: string; name: string | null; nameTh: string | null; admin_level: number }>;
        out.push(...(districtBoundariesLayer(polyOnly) as Layer[]));
      }
    }
    // Khao Luang summit + Pak Phanang Bay — province-scale source/destination
    // icons. At city zoom (>= 1) the 1835m pyramid + bay disc crowd the
    // city view as giant floating shapes — gate them to zoomBucket === 0.
    // The user still sees the actual rivers at city zoom via hydroFlowArrowsLayer.
    if (enabledLayers.has("hydro-flow-arrows") && zoomBucket === 0) {
      out.push(...(mountainIconLayer(
        { position: { lng: 99.733, lat: 8.500 }, heightM: 1835, labelEn: "KHAO LUANG", labelTh: "เขาหลวง" },
        is3D ? 1.65 : 1,
      ) as Layer[]));
      out.push(...(bayIconLayer(
        { lng: 100.184, lat: 8.4942 }, "PAK PHANANG BAY", "อ่าวปากพนัง",
      ) as Layer[]));
    }
    // Named canals (Tha Dee, Tha Wang, Royal Project Canal, etc.) — the
    // headline canals of the RID watershed chart, drawn thicker than the
    // OSM waterways so they read as the main channels. PROVINCE SCALE ONLY
    // — at city zoom (>= 1) the canal thick strokes crowd the actual city
    // streets + buildings so we skip them in favour of the OSM waterways
    // + city POIs which are the city-scale signal.
    if (
      enabledLayers.has("named-canals") &&
      namedCanals?.features?.length &&
      zoomBucket === 0
    ) {
      out.push(...(namedCanalsLayer(namedCanals as unknown as FeatureCollection<LineString, { id: string; name: string | null; nameEn: string | null; nameTh: string | null; waterway: string; flowClass: string; _canalStatus?: "complete" | "under-construction" | "planned"; _plannedReach?: [number, number] | null }>) as Layer[]));
    }
    // Regional rivers — bigger than canals, drawn in dark navy with the
    // "Longest in southern Thailand" badge on the Tapi. Cross province
    // boundaries so the user can see NST as part of the bigger watershed.
    // PROVINCE SCALE ONLY — at city zoom the Tapi's 230 km line crosses
    // the viewport as a giant diagonal that obscures everything.
    if (
      enabledLayers.has("regional-rivers") &&
      regionalRivers?.features?.length &&
      zoomBucket === 0
    ) {
      out.push(...(regionalRiversLayer(regionalRivers as unknown as FeatureCollection<LineString, { id: string; name: string | null; nameEn: string | null; nameTh: string | null; waterway: string; flowClass: string; _riverLengthKm?: number; _riverBadge?: string; _riverSource?: { en: string; th: string }; _riverMouth?: { en: string; th: string } }>) as Layer[]));
    }
    // Historical floods — GISTDA SAR-derived polygons from the Dec 2024
    // southern Thailand flood. PROVINCE SCALE ONLY — at city zoom the
    // 117k-household polygon washes overlap the actual city streets.
    if (
      enabledLayers.has("historical-floods") &&
      historicalFloods?.features?.length &&
      zoomBucket === 0
    ) {
      // Narrow to Polygon (MultiPolygon rare in hand-authored data)
      const polyOnly = {
        type: "FeatureCollection",
        features: historicalFloods.features.filter((f) => f.geometry.type === "Polygon"),
      } as FeatureCollection<Polygon, { id: string; name: string | null; nameEn: string | null; nameTh: string | null; district: string; severity: "high" | "medium" | "low"; households: number; source: string; eventStart: string; eventEnd: string }>;
      out.push(...(historicalFloodsLayer(polyOnly) as Layer[]));
    }
    // City POIs — 48 important places from the official NST City Map.
    // Colour-coded by category (gold=landmark, gold=temple, blue=hotel,
    // red=hospital, orange=market, slate=government, green=tourist,
    // pink=restaurant). Visible from city zoom down so the operator can
    // find the hospital, market, temple, etc. without a search.
    if (enabledLayers.has("city-pois") && cityPois?.features?.length) {
      out.push(...(cityPoisLayer(cityPois as unknown as FeatureCollection<Point, { id: string; name: string | null; nameEn: string | null; nameTh: string | null; category: string }>) as Layer[]));
    }
    // Provincial highways — the 22 major routes from the NST road map.
    // National highways (Hwy 41 N-S, Hwy 4 Phetkasem) render as yellow-
    // orange double-stroke; provincials render as grey. Highway shield
    // numbers (41, 401, 403, etc.) shown as labels at each route midpoint.
    if (enabledLayers.has("provincial-roads") && provincialRoads?.features?.length) {
      out.push(...(provincialRoadsLayer(provincialRoads as unknown as FeatureCollection<LineString, { id: string; routeNumber: string; class: "national" | "provincial"; name: string | null; nameEn: string | null; nameTh: string | null }>) as Layer[]));
    }
    // Picture-book framing (mountain / city / bay icons anchored at real
    // lng/lat) — gates independently so OPS can opt in without the heavier
    // watershed-nodes stack. Also rides the watershed-nodes toggle so it
    // vanishes together with the bands when the operator turns them off.
    //
    // The picture's shapes are a FIXED geographic size (~4.4 km, see SCALE in
    // waterSystemPictureLayer) so they read as a small pictogram at province
    // zoom — but at city / street scale that same ~4.4 km "city block"
    // cartoon dwarfs the real buildings and roads underneath it, rendering
    // as an opaque grey slab over several real city blocks. Drop it once
    // the operator has zoomed in far enough that the real map should
    // carry the detail instead of the picture-book stand-in. Only show at
    // zoomBucket 0 (province scale) where the cartoon is a small icon.
    if (
      enabledLayers.has("water-pictures") &&
      waterGauges.data.length > 0 &&
      zoomBucket === 0
    ) {
      out.push(...(waterSystemPictureLayer(watershedSummaries) as Layer[]));
      // Flood story — 7 numbered stages from rain to bay. Tells the
      // "how does a flood happen" picture-book story in geographic form;
      // rides the same toggle as the picture so they appear together.
      out.push(...(floodStoryLayer(watershedSummaries) as Layer[]));
      // FFPI pins — top at-risk sub-districts by flash-flood score, sized
      // + coloured per band. Renders only when the watershed toggle is
      // on (same condition as the picture + story above) so the user gets
      // a coherent water-system view without toggling each layer.
      if (enabledLayers.has("ffpi-pins")) {
        out.push(...(ffpiPinsLayer(ffpiRank) as Layer[]));
      }
    }
    // ── Live sensor telemetry dots — every dot hovers to a real reading ────
    if (enabledLayers.has("rain-stations") && waterRain.data.length > 0)
      out.push(rainStationsLayer(waterRain.data) as Layer);
    if (enabledLayers.has("ews-stations") && ewsStations.data.length > 0)
      out.push(ewsStationsLayer(ewsMap) as Layer);
    // FloodDash water concentration wash — CITY SCALE ONLY.
    // At province scale the orange/blue blobs paint over the rivers the
    // user is trying to read. Skip at bucket 0.
    if (enabledLayers.has("water-heatmap") && waterGauges.data.length > 0 && zoomBucket !== 0) {
      out.push(
        (gpuHeatmapOk
          ? waterLevelHeatmapLayer(waterGauges.data)
          : waterLevelDensityFallbackLayer(waterGauges.data)) as Layer,
      );
    }
    if (enabledLayers.has("water-gauges") && waterGauges.data.length > 0)
      out.push(waterGaugesLayer(waterGauges.data) as Layer);
    // ── Yala — flood gauges + Bang Lang Dam (API-backed) ──────────────────
    if (enabledLayers.has("flood-gauges") && floodGauges.data.length > 0)
      out.push(floodGaugesLayer(floodGauges.data) as Layer);
    if (enabledLayers.has("dam-status") && damStatus.data.length > 0)
      out.push(damStatusLayer(damStatus.data) as Layer);
    if (enabledLayers.has("south-province-watch") && regionalRisk)
      out.push(southProvinceWatchLayer(regionalRisk.provinces) as Layer);
    if (enabledLayers.has("south-river-cascade") && currentCascade)
      out.push(...southRiverCascadeLayer(currentCascade.reaches));

    // Distance grid (1·5·10 km)
    if (enabledLayers.has("distance-grid")) {
      out.push(distanceGridLayer(NST.center, [1, 5, 10]) as Layer);
      out.push(distanceGridLabelsLayer(NST.center, [1, 5, 10]) as Layer);
    }

    // Device GPS pulse — always above everything else when a fix is available.
    if (presence.lng != null && presence.lat != null) {
      const [accDisk, dot] = devicePresenceLayer(presence.lng, presence.lat, presence.accuracyM);
      out.push(accDisk as Layer, dot as Layer);
    }

    return out;
  }, [
    enabledLayers, terrainOn, zoomBucket, is3D, isSubstructure, campus, buildings,
    memoizedBuildingsLayer, memoizedRoofsLayer, memoizedAerialRoofs, chediModelEnabled, automaticChedi,
    trafficSamples,
    transitStations, transitLines, roads,
    cctv.data, cityReports.data,
    iticEvents.data,
    civicPoints, waterways, fisheries, floodRisk, heritage,
    maritimePorts, maritimeFerries, maritimeNavAids, datago.data,
    gistdaPois.data, gistdaSolar.data, gistdaLandUse.data, news.data,
    ringRoads, riverBuffer, alphaLandcover, alphaFloodProne,
    provinceBoundaries, districtBoundaries,
    conflictIncidents.data, floodGauges.data, damStatus.data,
    waterGauges.data, waterRain.data, ewsStations.data, ewsMap,
    air4thai.data, airQuality.data,
    regionalRisk, currentCascade,
    thaDeeFlow, levelPosts.data, floodExtent.data, evacRows,
    watershedSummaries,
    currentBasins,
    floodMarks, wrfGrid.data, nationalWaterways.data, unosatExposure.data,
    namedCanals, regionalRivers, historicalFloods, cityPois, provincialRoads,
    presence.lng, presence.lat, presence.accuracyM,
    tile3d.layer, gpuHeatmapOk, terrainGrid,
    googleSatSession, googleTrafficSession,
    waterwayFlowEnabled, preparedArrows,
  ]);

  // Street-flood scenario layer — composed OUTSIDE the big memo above so a
  // slider drag re-colors only this one layer instead of rebuilding all ~30
  // (same isolation reasoning as flowAnim/tile3d, but here the trigger is
  // user input rather than an animation clock).
  const streetFloodSimLayer = useMemo<Layer | null>(
    () =>
      enabledLayers.has("street-flood-sim") && roadLevels
        ? (streetFloodLayer(roadLevels, scenarioLevel) as Layer)
        : null,
    [enabledLayers, roadLevels, scenarioLevel],
  );
  // Fast-cadence layers are concatenated OUTSIDE the big memo above: the
  // street comparison and radar follow raster basemaps but precede vectors; blinking
  // river arrows APPENDED then labelled on top. This concat is the ONLY work
  // their updates cost — the ~30 builder calls above never re-run for a slider
  // tick or an animation frame.
  const watchedCamera = cctv.data.find(camera => camera.id === mapWatchId) ?? mapWatchCamera;
  const cameraSignalText = cameraWaterSignal ? {
    waiting: "CV waiting for image",
    unavailable: "CV comparison unavailable",
    stale: "CV frame stale",
    reference: "CV reference set",
    "inspect-rise": "CV edge rose · verify water",
    "no-significant-change": "CV edge shift below threshold",
  }[cameraWaterSignal.state] : "CV paused";
  const signalClock = cameraWaterSignal?.receivedAt && new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit",
  }).format(cameraWaterSignal.receivedAt);
  const signalText = signalClock ? `${cameraSignalText} · received ${signalClock} ICT` : cameraSignalText;
  const mapWatchVisible = demoStep == null && enabledLayers.has("cctv-water-level") && (!isMobile || mobilePanel === "map");
  const showMapWatch = watchedCamera && mapWatchVisible;
  useEffect(() => {
    if (mapWatchId && !mapWatchVisible) {
      setMapWatchCamera(null);
      setCameraWaterSignal(null);
    }
  }, [mapWatchId, mapWatchVisible]);
  useEffect(() => {
    if (mapWatchId && mapWatchVisible && !selectedCctv) {
      const marker = document.getElementById("map-camera-water-watch");
      if (marker) {
        marker.focus({ preventScroll: true });
        cameraWatchFocusPending.current = false;
      }
    }
  }, [mapWatchId, mapWatchVisible, selectedCctv]);
  const closeCameraDialog = () => {
    const stopsWatch = selectedCctv != null && selectedCctv.id === mapWatchId;
    setSelectedCctv(null);
    if (stopsWatch) requestAnimationFrame(() => document.getElementById("city-map")?.focus());
  };
  const allLayers = useMemo<Layer[]>(() => {
    // Each animated/hook layer is already null when its layer is disabled —
    // the hooks own those gates. Rain radar sits under the vectors; arrows
    // sit on the waterways; typography sits above the arrows.
    const radar = rainRadar.layer as Layer | null;
    const wwFlow = waterwayFlow.layer as Layer | null;
    const cctvPulse = cctvPulseLayer(highlightedCctvId, cctv.data, cctvPulseRadius);
    if (!streetFloodSimLayer && !flowAnim.layer && !radar && !wwFlow && riverLabels.length === 0 && !cctvPulse) {
      return layers;
    }
    let backgroundEnd = 0;
    layers.forEach((layer, i) => { if (layer instanceof TileLayer && layer.id !== "aerial-roof-surfaces") backgroundEnd = i + 1; });
    return [
      ...layers.slice(0, backgroundEnd),
      ...(radar ? [radar] : []),
      ...(streetFloodSimLayer ? [streetFloodSimLayer] : []),
      ...layers.slice(backgroundEnd),
      ...(wwFlow ? [wwFlow] : []),
      ...riverLabels,
      ...(cctvPulse ? [cctvPulse] : []),
      ...(flowAnim.layer ? [flowAnim.layer as Layer] : []),
    ];
  }, [layers, streetFloodSimLayer, flowAnim.layer, rainRadar.layer, waterwayFlow.layer, riverLabels, highlightedCctvId, cctv.data, cctvPulseRadius]);

  // Feature counts — passed to LayerPalette so every toggle shows a number,
  // making it immediately obvious whether the layer has data or not.
  const layerCounts = useMemo(() => ({
    "municipality-boundary-line": campus?.features.length,
    "municipality-boundary-fill": campus?.features.length,
    "municipality-boundary":      campus?.features.length,
    "municipality-buildings": cityBuildings?.features.length,
    "building-roofs":         cityBuildings?.features.length,
    "heritage-old-town":      heritage?.features.filter((f) => f.properties.kind === "old-town-district").length ?? 0,
    "heritage-temple-spires": heritage?.features.filter((f) => f.properties.kind !== "old-town-district").length ?? 0,
    "road-network":           roads?.features.length,
    "transit-stations":       transitStations?.features.length,
    "transit-lines":          transitLines?.features.length,
    "civic-points":           civicPoints?.features.length,
    "waterways":              waterways?.features.length,
    "fisheries":              fisheries?.features.length,
    "flood-risk-zones":       floodRisk?.features.length,
    "port-infrastructure":    maritimePorts?.features.length,
    "ferry-terminals":        maritimeFerries?.features.length,
    "navigation-aids":        maritimeNavAids?.features.length,
    "cctv-cameras":           cctv.data.length,
    "cctv-water-level":       cctv.data.filter((c) => c.category === "water").length,
    "level-posts":            levelPosts.data.length,
    "evac-villages":          evacRows.filter((r) => r.tier !== "calm").length,
    "flood-extent-2025":      floodExtent.data.length,
    "incidents-itic":         iticEvents.data.length,
    "incidents-city-reports": cityReports.data.length,
    "datago-points":          datago.data.length,
    "air4thai-stations":      air4thai.data.length,
    "air-heatmap":            air4thai.data.length + airQuality.data.length,
    "water-heatmap":          waterGauges.data.length,
    "water-gauges":           waterGauges.data.length,
    "gistda-pois":            gistdaPois.data.length,
    "gistda-solar":           gistdaSolar.data.length,
    "gistda-landuse":         gistdaLandUse.data.length,
    "news-pins":              news.data.filter((n) => n.lat != null).length,
    "ring-roads":             ringRoads?.features.length,
    "river-buffer":           riverBuffer?.features.length,
    "alphaearth-landcover":   alphaLandcover?.features.length,
    "alphaearth-floodprone":  alphaFloodProne?.features.length,
    "conflict-incidents":     conflictIncidents.data.length,
    "security-news":          news.data.filter((n) => n.lat != null && n.tags.includes("SEC")).length,
    "flood-gauges":           floodGauges.data.length,
    "dam-status":             damStatus.data.length,
    "watershed-nodes":        waterGauges.data.length > 0 ? 4 : 0,
    "flood-marks":            floodMarks?.features.length,
    "street-flood-sim":       roadLevels?.features.length,
  } satisfies Partial<Record<LayerId, number>>), [
    campus, buildings, cityBuildings, roads, transitStations, transitLines, civicPoints, waterways,
    fisheries, floodRisk, heritage, maritimePorts, maritimeFerries, maritimeNavAids,
    cctv.data, iticEvents.data, cityReports.data, datago.data,
    air4thai.data, airQuality.data, gistdaPois.data, gistdaSolar.data, gistdaLandUse.data, news.data,
    ringRoads, riverBuffer, alphaLandcover, alphaFloodProne,
    conflictIncidents.data, floodGauges.data, damStatus.data, waterGauges.data,
    floodMarks, roadLevels, levelPosts.data, floodExtent.data, evacRows,
  ]);

  // Feed health per map layer — drives the "needs key" pill in the palette and
  // the toast on toggle. Only layers backed by a live feed appear here.
  const layerStatuses = useMemo<Partial<Record<LayerId, LayerStatus>>>(() => ({
    ...(!hasGoogleKey() ? {
      "google-satellite": { tier: "unavailable" as const, note: "Google Maps key not configured; use Esri HD" },
      "google-traffic": { tier: "unavailable" as const, note: "Google Maps key not configured" },
      "tile3d-buildings": { tier: "unavailable" as const, note: "Google Maps key not configured; use local 3D buildings" },
    } : {}),
    "cctv-cameras":           { tier: cctv.fallbackTier, note: cctv.note },
    "cctv-water-level":       { tier: cctv.fallbackTier, note: cctv.note },
    "level-posts":            { tier: levelPosts.fallbackTier, note: levelPosts.note },
    "flood-extent-2025":      { tier: floodExtent.fallbackTier, note: floodExtent.note },
    "incidents-itic":         { tier: iticEvents.fallbackTier, note: iticEvents.note },
    "incidents-city-reports": { tier: cityReports.fallbackTier, note: cityReports.note },
    "datago-points":          { tier: datago.fallbackTier, note: datago.note },
    "air4thai-stations":      { tier: air4thai.fallbackTier, note: air4thai.note },
    "air-heatmap":            { tier: air4thai.fallbackTier, note: air4thai.note },
    "water-heatmap":          { tier: waterGauges.fallbackTier, note: waterGauges.note },
    "water-gauges":           { tier: waterGauges.fallbackTier, note: waterGauges.note },
    "gistda-pois":            { tier: gistdaPois.fallbackTier, note: gistdaPois.note },
    "gistda-solar":           { tier: gistdaSolar.fallbackTier, note: gistdaSolar.note },
    "gistda-landuse":         { tier: gistdaLandUse.fallbackTier, note: gistdaLandUse.note },
    "news-pins":              { tier: news.fallbackTier, note: news.note },
    "security-news":          { tier: news.fallbackTier, note: news.note },
    "conflict-incidents":     { tier: conflictIncidents.fallbackTier, note: conflictIncidents.note },
    "flood-gauges":           { tier: floodGauges.fallbackTier, note: floodGauges.note },
    "dam-status":             { tier: damStatus.fallbackTier, note: damStatus.note },
    "watershed-nodes":        { tier: waterGauges.fallbackTier, note: waterGauges.note },
    "wrf-rain-grid":          { tier: wrfGrid.fallbackTier, note: wrfGrid.note },
  }), [
    cctv.fallbackTier, cctv.note,
    iticEvents.fallbackTier, iticEvents.note, cityReports.fallbackTier, cityReports.note,
    datago.fallbackTier, datago.note, air4thai.fallbackTier, air4thai.note,
    gistdaPois.fallbackTier, gistdaPois.note,
    gistdaSolar.fallbackTier, gistdaSolar.note, gistdaLandUse.fallbackTier, gistdaLandUse.note,
    news.fallbackTier, news.note,
    conflictIncidents.fallbackTier, conflictIncidents.note,
    floodGauges.fallbackTier, floodGauges.note, damStatus.fallbackTier, damStatus.note,
    waterGauges.fallbackTier, waterGauges.note,
    wrfGrid.fallbackTier, wrfGrid.note, levelPosts.fallbackTier, levelPosts.note, floodExtent.fallbackTier, floodExtent.note,
  ]);

  // Keep the toggle handler's view of feedback fresh without re-creating it.
  layerFeedbackRef.current = { counts: layerCounts, statuses: layerStatuses, enabled: enabledLayers };

  // Average GISTDA Solar irradiance across all buildings (kWh/m²/month)
  const avgSolarIrrKWh = useMemo(() => {
    const vals = gistdaSolar.data
      .map((b) => b.solarIrr)
      .filter((v): v is number => typeof v === "number" && v > 0);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }, [gistdaSolar.data]);

  const topbarConditions = useMemo(() => ({
    tempC: hostWeather?.tempC ?? null,
    condition: hostWeather?.condition ?? null,
    aqi: aqiTrend.data[0]?.current.aqi ?? null,
  }), [hostWeather, aqiTrend.data]);

  const feedHealth = useMemo(() => [
    { label: "NEWS", tier: news.fallbackTier, ageMinutes: news.ageMinutes },
    { label: "CR", tier: cityReports.fallbackTier, ageMinutes: cityReports.ageMinutes },
    { label: "iTIC", tier: iticEvents.fallbackTier, ageMinutes: iticEvents.ageMinutes },
    { label: "CCTV", tier: cctv.fallbackTier, ageMinutes: cctv.ageMinutes },
    ...(enabledLayers.has("datago-points") ? [{ label: "DATA", tier: datago.fallbackTier, ageMinutes: datago.ageMinutes }] : []),
    { label: "AQ", tier: aqiTrend.fallbackTier, ageMinutes: aqiTrend.ageMinutes },
    { label: "WX", tier: weather.fallbackTier, ageMinutes: weather.ageMinutes },
    ...(demand.executive ? [{ label: "EX", tier: executive.fallbackTier, ageMinutes: executive.ageMinutes }] : []),
    ...(demand.executive ? [{ label: "MK", tier: markets.fallbackTier, ageMinutes: markets.ageMinutes }] : []),
  ], [enabledLayers, demand.executive, news.fallbackTier, news.ageMinutes, cityReports.fallbackTier, cityReports.ageMinutes, iticEvents.fallbackTier, iticEvents.ageMinutes, cctv.fallbackTier, cctv.ageMinutes, datago.fallbackTier, datago.ageMinutes, aqiTrend.fallbackTier, aqiTrend.ageMinutes, weather.fallbackTier, weather.ageMinutes, executive.fallbackTier, executive.ageMinutes, markets.fallbackTier, markets.ageMinutes]);

  const floodSources = {
    river: floodSourceCoverage(waterGaugesFeed.data, hasRiverReading, waterGaugesFeed.fallbackTier, waterGaugesFeed.excludedStationCount, waterGaugesFeed.note ?? waterGaugesFeed.error ?? undefined),
    rain: floodSourceCoverage(waterRainFeed.data, hasRainReading, waterRainFeed.fallbackTier, waterRainFeed.excludedStationCount, waterRainFeed.note ?? waterRainFeed.error ?? undefined),
    official: floodSourceCoverage(dwrReports, row => !row.stale && hasDwrClassification(row), ewsStations.fallbackTier, ewsStations.excludedStationCount, ewsStations.note ?? ewsStations.error ?? undefined),
  };

  const mapController = useMemo(
    () =>
      ({
        minZoom: MAP_MIN_ZOOM,
        maxZoom: MAP_MAX_ZOOM,
        scrollZoom: MAP_SCROLL_ZOOM,
        dragPan: true,
        dragRotate: true,
        touchRotate: false,
        inertia: true,
      }) as ControllerProps & {
        minZoom?: number;
        maxZoom?: number;
        inertia?: boolean;
        touchRotate?: boolean;
      },
    [],
  );

  const getMapTooltip = useCallback(
    (info: { layer?: { id?: string } | null; object?: unknown }) => {
      if (mapBusyRef.current) return null;
      return tooltipForPickMemo(info);
    },
    [tooltipForPickMemo],
  );

  return (
    <div
      className={`shell ${demoStep != null ? "city-demo" : ""} ${isMobile ? `mobile mobile-panel-${mobilePanel}` : !mapToolsOpen && !cctvCommandOpen ? "map-tools-closed" : ""}`}
      data-mobile={isMobile ? "true" : "false"}
    >
      {toast && (
        <div className="layer-toast mono" role="status" aria-live="polite">
          {toast}
        </div>
      )}
      <a className="skip-link" href={demoStep != null ? "#city-flyover-controls" : isMobile && mobilePanel === "map" ? "#city-map" : isMobile && mobilePanel === "layers" ? "#map-tools-panel" : "#rail-left"}>{demoStep != null ? "Skip to flyover controls" : isMobile && mobilePanel === "map" ? "Skip to city map" : isMobile && mobilePanel === "layers" ? "Skip to map tools" : "Skip to city panels"}</a>
      {/* ── Header stack: offline banner · top bar · system banner ── */}
      <div className="shell-top">
      {!online && (
        <div className="offline-banner" role="alert">
          Offline — feeds are stale until the connection returns
        </div>
      )}
      <MemoTopBar observationNow={observationNow} feeds={feedHealth} floodSources={floodSources} decision={gaugeDecision} gaugeSource={waterGaugesFeed.source}
        onOpenCatalog={useCallback(() => setCatalogOpen(true), [])}
        catalogCount={ALL_LAYERS.length}
        viewMode={viewMode}
        onCycleViewMode={cycleViewMode}
        onOpenManual={useCallback(() => setManualOpen(true), [])}
        onOpenShortcuts={useCallback(() => setShortcutsOpen(true), [])}
        onOpenFloodGuide={useCallback(() => setFloodGuideOpen(true), [])}
        onOpenCctvCommand={openCctvCommandCenter}
        onStartCityFlyover={startCityDemo}
        onFocusTemple={focusTemple}
        onOpenHeritage3D={useCallback(() => setHeritage3dOpen(true), [])}
        onOpenWhitepaper={useCallback(() => setWhitepaperOpen(true), [])}
        onOpenAtlas={useCallback(() => setAtlasOpen(true), [])}
        onOpenPlatform={useCallback(() => setPlatformOpen(true), [])}
        onFlip={onFlip}
        onOpenSheets={useCallback(() => setSheetsOpen(true), [])}
        sheetsConfigured={sheetsConfigured}
        academic={academic.data[0] ?? null}
        systemStatus={systemHealth?.system.status ?? "unknown"}
        conditions={topbarConditions}
      />

      {/* Critical system banner — full-width only when the system is genuinely
          DOWN. A merely "degraded" state (peripheral feeds like markets/social/
          GISTDA needing keys) is reported calmly by the TopBar status badge +
          per-feed chips instead of a screen-dominating alarm over the world strip. */}
      {systemHealth && systemHealth.system.status === "down" && (
        <div className={`system-banner banner-${systemHealth.system.status}`}>
          <span className="mono">
            SYSTEM {systemHealth.system.status.toUpperCase()} — {" "}
            {systemHealth.system.down > 0 && `${systemHealth.system.down} adapter${systemHealth.system.down > 1 ? "s" : ""} down`}
            {systemHealth.system.down > 0 && systemHealth.system.degraded > 0 && ", "}
            {systemHealth.system.degraded > 0 && `${systemHealth.system.degraded} degraded`}
            {" · "}
            <a href={`${API_BASE}/api/health/detailed`} target="_blank" rel="noreferrer" className="banner-link">
              View details →
            </a>
          </span>
        </div>
      )}
      {!systemHealth && systemHealthError && (
        <div className="system-banner banner-down">
          <span className="mono">
            {locale === "th" ? "ตรวจสอบสถานะระบบไม่ได้ · ดูแหล่งข้อมูลและเวลาที่วัด" : "System status unavailable · Check each source and observation time."}
          </span>
        </div>
      )}

      </div>

      {/* ── Left sidebar: provincial Chonburi brief.
          EXEC vs OPS share the same sidebar — the lens only changes the map
          layer set (EXEC = strategic, OPS = day-to-day). The legacy Chula
          ExecutiveBrief / StrategicAlerts / PeerComparison panels were built
          for a university and don't belong on a city mayor's desk. ── */}
      <aside id="rail-left" tabIndex={-1} className={`left-bar ${cctvCommandOpen ? "is-cctv-mode" : ""}`} aria-label="City panels" aria-hidden={demoStep != null || (isMobile && mobilePanel !== "brief")} inert={demoStep != null || (isMobile && mobilePanel !== "brief")}>
        {/* ── RIGHT NOW: worst gauge + time to overtop, suggested action, data
            age. First in the rail on every lens so the answer to "is the city
            OK?" is always above the fold. ── */}
        <SituationHeadline
          reading={stationReading} state={gaugeDecision.state}
          source={waterGauges.source}
          onFocus={locateGauge}
          onOpenCamera={(c) => { highlightCamera(c.id); setSelectedCctv(c); }}
        />
        {sectionVisible("evacuation", lens) && <div id="village-priorities">
          <RailSection sectionKey="evacuation" lens={lens} title={locale === "th"
            ? `ช่วยคนก่อน${evacSummary.getReady ? ` · เตรียมพร้อม ${evacSummary.getReady}` : ""}`
            : `People First${evacSummary.getReady ? ` · ${evacSummary.getReady} to prepare` : ""}`}>
            <EvacuationPanel
              rows={evacRows}
              summary={evacSummary}
              loading={evacData == null}
              years={evacData?.years ?? null}
              onFocus={(lng, lat) => { setMobilePanel("map"); flyTo(lng, lat, 14.5); requestAnimationFrame(() => document.getElementById("city-map")?.focus()); }}
              onOpenCamera={(c) => { highlightCamera(c.id); setSelectedCctv(c); }}
              coverage={evacCoverage}
              ageMinutes={waterGauges.ageMinutes}
              fallbackTier={waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier}
            />
          </RailSection>
        </div>}
        {/* The freshness rule speaks only when it changed the picture — a
            grey caveat ABOVE the headline was the first thing anyone read. */}
        {waterGaugesFeed.data.length > waterGauges.data.length && (
          <p className="flood-meta" role="status">
            {waterGaugesFeed.data.length - waterGauges.data.length} {locale === "th" ? "สถานีไม่มีข้อมูลที่ใช้ได้ใน 2 ชม. · ไม่ได้ยืนยันว่าปลอดภัย" : "gauges lack usable readings within 2 h. Missing evidence cannot establish safety."}
          </p>
        )}
        {isMobile && (
          // Same "start here" as the desktop header's DESK: the one-screen
          // summary, which links on to the full evidence at /flood-ops.
          <a className="btn btn--block" href="/mayor-desk">
            Mayor's desk · <span lang="th">สรุปสำหรับนายกฯ</span>
          </a>
        )}
        {/* The flash-flood and watershed-metro openers belong to the rail, with
            the rest of the situation content. Rendered at shell level they had
            no grid area, so the shell auto-placed them in an implicit row
            under the page — below the bottom bar on a desktop, behind the
            fixed tab bar on a phone, where they could not be reached. */}
        {(lens === "flood" || lens === "environment" || lens === "intelligence" || ewsCurrent.some(st => st.status >= 2)) && (
          <div className="rail-triggers">
            <FlashFloodAlert
              rain={waterRain.data}
              ews={ewsCurrent}
              gauges={waterGauges.data}
            />
            <MetroInfographic summaries={watershedSummaries} />
          </div>
        )}
        <CameraEyes pm25={aqiTrend.data[0]?.current.pm25 ?? null} />
        {/* ── Mobile only: the world strip (weather + clocks) relocates here so
            the Map tab stays a clean, full-screen map. Feed health is the dot
            in the header; Sources/Atlas/Flood guide live in its More menu. ── */}
        {isMobile && (
          <div className="mobile-brief-top">
            <details className="mobile-brief-context">
              <summary>Weather &amp; city context</summary>
              <MemoWorldStrip
                hostAqi={aqiTrend.data[0]?.current.aqi ?? null}
                hostPm25={aqiTrend.data[0]?.current.pm25 ?? null}
                hostWeather={hostWeather}
                hostPulse={hostPulse}
                precipNowcast={precip.data[0] ?? null}
              />
            </details>
          </div>
        )}
        {!isMobile && (
          <RailSection sectionKey="weather" lens={lens} title="Weather">
            <WeatherPanel
              weather={hostWeather}
              aqi={aqiTrend.data[0]?.current.aqi ?? null}
              pm25={aqiTrend.data[0]?.current.pm25 ?? null}
              nowcast={precip.data[0] ?? null}
            />
          </RailSection>
        )}
        {lens === "intelligence" && (
          <RailSection sectionKey="situation-digest" lens={lens} title="Situation Digest">
            <Suspense fallback={null}>
              <SituationDigest
                nasaReadings={nasaEarth.data[0] ?? null}
                avgSolarIrrKWh={avgSolarIrrKWh}
                forecastAlerts={forecastAlerts}
                forecasts={forecastMetrics}
              />
            </Suspense>
          </RailSection>
        )}
        {lens === "executive" && (
          <RailSection sectionKey="executive-brief" lens={lens} title="Executive Brief">
            <MemoExecutiveBriefing
              executive={executive.data[0] ?? null}
              weather={weather.data[0] ?? null}
              airQuality={airQuality.data[0] ?? null}
              openIncidents={cityReports.data.filter((r) => r.status !== "resolved").length + iticEvents.data.length}
              reservoirs={reservoirs.data}
              markets={markets.data[0] ?? null}
              adapterHealth={systemHealth?.adapters}
              ageMinutes={executive.ageMinutes}
              fallbackTier={executive.fallbackTier === "loading" ? undefined : executive.fallbackTier}
            />
          </RailSection>
        )}
        {provincialKPIs.data.length > 0 && (
          <RailSection sectionKey="provincial-kpis" lens={lens} title="Provincial KPIs">
            <ProvincialKPIs
              data={provincialKPIs.data[0] ?? null}
              loading={provincialKPIs.fallbackTier === "loading"}
              ageMinutes={provincialKPIs.ageMinutes}
              fallbackTier={provincialKPIs.fallbackTier === "loading" ? undefined : provincialKPIs.fallbackTier}
            />
          </RailSection>
        )}
        {tourismVisitors.data.length > 0 && (
          <RailSection sectionKey="tourism-visitors" lens={lens} title="Tourism Visitors">
            <TourismVisitorsPanel
              records={tourismVisitors.data}
              loading={tourismVisitors.fallbackTier === "loading"}
              ageMinutes={tourismVisitors.ageMinutes}
              fallbackTier={tourismVisitors.fallbackTier === "loading" ? undefined : tourismVisitors.fallbackTier}
            />
          </RailSection>
        )}
        {localCatalog.data.length > 0 && (
          <RailSection sectionKey="local-catalog" lens={lens} title="Open Data · NST">
            <LocalCatalogPanel
              entries={localCatalog.data}
              loading={localCatalog.fallbackTier === "loading"}
              ageMinutes={localCatalog.ageMinutes}
              fallbackTier={localCatalog.fallbackTier === "loading" ? undefined : localCatalog.fallbackTier}
              note={localCatalog.note}
            />
          </RailSection>
        )}
        <RailSection sectionKey="sensor-situation" lens={lens} title="Water & Air Details">
          <SensorSituationBoard
            waterGauges={waterGauges.data}
            rainfall={waterRain.data}
            airStations={isObservationTier(air4thai.fallbackTier) ? air4thai.data.filter(row => isCurrentObservation(row.observedAt, observationNow)) : []}
            ageMinutes={waterGauges.data.length > 0 ? waterGauges.ageMinutes : air4thai.ageMinutes}
            fallbackTier={
              waterGauges.data.length > 0
                ? (waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier)
                : (air4thai.fallbackTier === "loading" ? undefined : air4thai.fallbackTier)
            }
            onFocus={(lng, lat) => flyTo(lng, lat, 12.5)}
            onShowWaterHeat={() => onLensChange("flood")}
            onShowAirHeat={() => onLensChange("environment")}
          />
        </RailSection>

        <RailSection sectionKey="air-quality" lens={lens} title="Air Quality · AirDash">
          <AqiBadge trend={aqiTrend.data[0] ?? null} loading={aqiTrend.fallbackTier === "loading"} />
        </RailSection>

        <RailSection sectionKey="sensor-signals" lens={lens} title="Sensor Signals">
          <SensorInsightsPanel
            insights={sensorInsights}
            ageMinutes={waterGauges.ageMinutes}
            fallbackTier={waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier}
            onFocus={(lng, lat) => flyTo(lng, lat, 12.5)}
          />
        </RailSection>

        {/* LEVEL WATCH — every gauge / post above its watch, critical or bank
            level, with the nearest water-level camera one click away. */}
        {/* WHO TO MOVE FIRST — villages ranked by live flood signals × people
            who can't move alone (bedridden / homebound elderly). */}


        <RailSection sectionKey="level-watch" lens={lens} title="Gauges Near Their Limit">
          <LevelWatchPanel
            gauges={waterGauges.data}
            posts={levelPosts.data}
            cameras={cctv.data.filter((c) => c.category === "water")}
            ageMinutes={waterGauges.ageMinutes}
            fallbackTier={waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier}
            onOpenCamera={(c) => { highlightCamera(c.id); setSelectedCctv(c); }}
            onFocus={(lng, lat) => flyTo(lng, lat, 14.5)}
          />
        </RailSection>

        <RailSection sectionKey="live-cascade" lens={lens} title="Live Cascade">
          <LiveCascadeReadout
            summaries={watershedSummaries}
            fallbackTier={waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier}
            className="lcr"
          />
        </RailSection>

        {waterGauges.data.length > 0 && (
          <RailSection sectionKey="flood-story" lens={lens} title="How a Flood Happens">
            <FloodStoryCard
              summaries={watershedSummaries}
              peakRain24hMm={
                waterRain.data.reduce<number>((m, s) => Math.max(m, s.rain24h ?? 0), 0) || null
              }
              className="fsc"
            />
          </RailSection>
        )}

        {/* ThaiWater-style 'top stations to watch' rail — anchored inside the
            left rail (NOT overlay on the map) so it lives next to the cascade
            / flood-story panels instead of floating over the city. */}
        <RailSection sectionKey="top-stations" lens={lens} title="Top Stations to Watch · สถานีต้องเฝ้าระวัง">
          <TopStationsRail gauges={waterGauges.data} />
        </RailSection>

        <RailSection sectionKey="water-balance" lens={lens} title="Water Balance">
          <WaterBalancePanel
            basins={modelBasins}
            ageMinutes={waterBalance.ageMinutes}
            fallbackTier={waterBalance.fallbackTier === "loading" ? undefined : waterBalance.fallbackTier}
            note={waterBalance.note}
            onOpenOps={() => setOpsOpen(true)}
          />
        </RailSection>

        <RailSection sectionKey="water-network" lens={lens} title="Water Network">
          <WaterNetwork
            watershedSummaries={watershedSummaries}
            reservoirs={ridReservoirs.data}
            runoffProxy={damStatus.data[0] ?? null}
            basins={currentBasins}
            ageMinutes={waterBalance.ageMinutes}
            fallbackTier={waterBalance.fallbackTier === "loading" ? undefined : waterBalance.fallbackTier}
          />
        </RailSection>

        <RailSection sectionKey="flood-brief" lens={lens} title="Flood Brief">
          <FloodBrief
            gauges={floodGauges.data}
            waterGauges={waterGauges.data}
            dam={damStatus.data[0] ?? null}
            precip={precip.data[0] ?? null}
            floodRiskFeatures={floodRisk?.features ?? null}
            ageMinutes={waterGauges.data.length > 0 ? waterGauges.ageMinutes : floodGauges.ageMinutes}
            fallbackTier={waterGauges.data.length > 0
              ? (waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier)
              : (floodGauges.fallbackTier === "loading" ? undefined : floodGauges.fallbackTier)}
          />
        </RailSection>

        <RailSection sectionKey="flood-posture" lens={lens} title="Flood Posture">
          <FloodPosture
            waterGauges={waterGauges.data}
            rainfall={waterRain.data}
            ews={ewsCurrent}
            dam={damStatus.data[0] ?? null}
            precip={precip.data[0] ?? null}
            ageMinutes={waterGauges.data.length > 0 ? waterGauges.ageMinutes : waterRain.ageMinutes}
            fallbackTier={waterGauges.data.length > 0
              ? (waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier)
              : (waterRain.fallbackTier === "loading" ? undefined : waterRain.fallbackTier)}
          />
        </RailSection>

        {floodRiskVillages.data.length > 0 && (
          <RailSection sectionKey="flood-risk-villages" lens={lens} title="Flood Risk Villages">
            <FloodRiskPanel
              villages={floodRiskVillages.data}
              ageMinutes={floodRiskVillages.ageMinutes}
              fallbackTier={floodRiskVillages.fallbackTier === "loading" ? undefined : floodRiskVillages.fallbackTier}
            />
          </RailSection>
        )}

        {damageHotspots.data.length > 0 && (
          <RailSection sectionKey="damage-hotspots" lens={lens} title="Road Restoration">
            <DamageHotspotPanel
              data={damageHotspots.data}
              ageMinutes={damageHotspots.ageMinutes}
              fallbackTier={damageHotspots.fallbackTier === "loading" ? undefined : damageHotspots.fallbackTier}
            />
          </RailSection>
        )}

        <RailSection sectionKey="upstream-watershed" lens={lens} title="Upstream Watershed">
          <UpstreamWatershed
            waterGauges={waterGauges.data}
            rainfall={waterRain.data}
            ews={ewsCurrent}
            floodGauges={floodGauges.data}
            precipZones={precipZones.data}
            ageMinutes={waterGauges.data.length > 0 ? waterGauges.ageMinutes : waterRain.ageMinutes}
            fallbackTier={waterGauges.data.length > 0
              ? (waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier)
              : (waterRain.fallbackTier === "loading" ? undefined : waterRain.fallbackTier)}
          />
        </RailSection>

        <RailSection sectionKey="southern-flood-intel" lens={lens} title="Southern Flood Intel">
          <SouthernFloodIntel
            risk={regionalRisk}
            rivers={currentCascade}
            riskLoading={southernRisk.fallbackTier === "loading"}
            riversLoading={southernRivers.fallbackTier === "loading"}
            riskTime={southernRisk.loadedAt}
            riverTime={southernRivers.loadedAt}
            onRetry={() => { southernRisk.refetch(); southernRivers.refetch(); }}
          />
        </RailSection>

        <RailSection sectionKey="flood-command" lens={lens} title="Flood Command">
          <FloodCommand
            scenarioLevel={scenarioLevel}
            onScenarioChange={setScenarioLevel}
            roadLevels={roadLevels}
            floodMarks={floodMarks}
            scenarioLayerOn={enabledLayers.has("street-flood-sim")}
            wrfOutlook={wrfOutlook.data}
            wrfDay={wrfDay}
            onWrfDayChange={setWrfDay}
            wrfLayerOn={enabledLayers.has("wrf-rain-grid")}
            onToggleWrfLayer={() => onToggleLayer("wrf-rain-grid")}
            wrfNote={wrfOutlook.note}
            modelSuggestedM={currentBasins.find((b) => b.basinId === "city_tha_dee")?.suggestedScenarioM ?? null}
          />
        </RailSection>

        <RailSection sectionKey="flood-analysis" lens={lens} title="Flood Analysis">
          {briefVisible && <FloodHistory />}
        </RailSection>

        <RailSection sectionKey="earth-alpha" lens={lens} title="Earth Observation">
          <EarthAlphaBrief
            enabledLayers={enabledLayers}
            onToggleLayer={onToggleLayer}
            gistdaPoiCount={gistdaPois.data.length}
            gistdaSolarCount={gistdaSolar.data.length}
            gistdaLandUseCount={gistdaLandUse.data.length}
            floodZoneCount={floodRisk?.features.length ?? 0}
            waterwayCount={waterways?.features.length ?? 0}
            fisheryZoneCount={fisheries?.features.length ?? 0}
            openIncidentCount={cityReports.data.filter((r) => r.status !== "resolved").length + iticEvents.data.length}
            sheetsConfigured={sheetsConfigured}
            nasaReadings={nasaEarth.data[0] ?? null}
            avgSolarIrrKWh={avgSolarIrrKWh}
            ageMinutes={nasaEarth.ageMinutes}
            fallbackTier={nasaEarth.fallbackTier === "loading" ? undefined : nasaEarth.fallbackTier}
          />
        </RailSection>

        <RailSection sectionKey="water-panel" lens={lens} title="Water & Reservoirs">
          <WaterPanel
            reservoirs={reservoirs.data}
            ridReservoirs={ridReservoirs.data}
            waterGauges={waterGauges.data}
            waterRain={waterRain.data}
            loading={reservoirs.fallbackTier === "loading" && waterGauges.fallbackTier === "loading"}
            ageMinutes={waterGauges.data.length > 0 ? waterGauges.ageMinutes : reservoirs.ageMinutes}
            fallbackTier={waterGauges.data.length > 0
              ? (waterGauges.fallbackTier === "loading" ? undefined : waterGauges.fallbackTier)
              : (reservoirs.fallbackTier === "loading" ? undefined : reservoirs.fallbackTier)}
          />
          <CvGaugePanel
            cameras={cctv.data}
            apiBase={API_BASE}
            ageMinutes={cctv.ageMinutes}
            fallbackTier={cctv.fallbackTier === "loading" ? undefined : cctv.fallbackTier}
          />
        </RailSection>

        <RailSection sectionKey="flights-panel" lens={lens} title="Airport Flights">
          <FlightsPanel
            flights={flights.data}
            loading={flights.fallbackTier === "loading"}
            ageMinutes={flights.ageMinutes}
            fallbackTier={flights.fallbackTier === "loading" ? undefined : flights.fallbackTier}
            note={flights.note}
          />
        </RailSection>

        <RailSection sectionKey="predictive-panel" lens={lens} title="Predictive Forecast">
          <MemoPredictivePanel
            apiBase={API_BASE}
            onMetricClick={handleForecastMetricClick}
            onAlert={handleForecastAlert}
            onForecastsLoaded={handleForecastsLoaded}
          />
        </RailSection>

        <RailSection sectionKey="municipal-ops" lens={lens} title="Municipal Operations">
          <MemoPmcuBrief
            hour={hour}
            isWeekend={isWeekend}
            iticEvents={iticEvents.data}
            cityReports={cityReports.data}
            trafficSampleCount={trafficSamples.length}
          />
        </RailSection>

        <RailSection sectionKey="device-checkin" lens={lens} title="Device Check-In">
          <DeviceCheckIn presence={presence} onRequest={requestDevice} onClear={clearDevice} />
        </RailSection>

        <RailSection sectionKey="speed-test" lens={lens} title="Speed Test">
          <SpeedTestPanel />
        </RailSection>

        <RailSection sectionKey="municipal-brief" lens={lens} title="Municipal Brief">
          <MemoKpiStrip
            cityReports={cityReports.data}
            floodGauges={floodGauges.data}
            airQuality={airQuality.data}
            weather={weather.data}
          />
        </RailSection>

        {/* CCTV Command Center — replaces the entire left rail when active.
            The map stays visible in the centre; this rail becomes the
            "even-indexed" half of the wall. */}
        {cctvCommandOpen && (
          <CctvCommandCenter
            side="even"
            cameras={cctv.data}
            highlightedId={highlightedCctvId}
            onSelect={(c) => { highlightCamera(c.id); setSelectedCctv(c); }}
            onExit={closeCctvCommandCenter}
          />
        )}
      </aside>

      {/* ── Map center — nothing overlaps this ── */}
      <main id="city-map" tabIndex={-1} aria-label="City map" className={`map-area ${isMobile && demoStep == null ? "map-area--with-reading" : ""}`} aria-hidden={isMobile && mobilePanel !== "map"} inert={isMobile && mobilePanel !== "map"}>
        <div className="map-host" ref={mapHostRef}>
          <div className="sr-only" role="status" aria-live="polite">
            Nakhon Si Thammarat map. {mapViewState.kind === "custom" ? mapViewState.label : `Current lens: ${LENSES.find((l) => l.id === lens)?.label ?? lens}`}.
            {enabledLayers.size} layers are currently enabled. {demoStep != null ? "Use flyover controls to pause, choose a stop, explore a water-level what-if, or restore the previous map." : "Change the basemap in map layers."}
          </div>
          {!mapSupported ? <section className="map-unavailable" role="status">
            <strong>{locale === "th" ? "อุปกรณ์นี้เปิดแผนที่ WebGL ไม่ได้" : "WebGL map unavailable on this device"}</strong>
            <a href="/flood-ops">{locale === "th" ? "ดูข้อมูลสถานีและเวลาเฝ้าระวัง" : "Check station readings and times"}</a>
            <a href="/city-atlas">{locale === "th" ? "แผนที่ผังเมือง" : "Open the Urban Atlas"}</a>
          </section> : <>
          <DeckGL
            initialViewState={initialViewState}
            onViewStateChange={handleViewStateChange}
            onInteractionStateChange={handleInteractionStateChange}
            controller={mapController}
            layers={allLayers}
            effects={MAP_LIGHTS}
            pickingRadius={5}
            useDevicePixels={MAP_DEVICE_PIXELS}
            getTooltip={getMapTooltip}

            onClick={handleMapClick}
            onHover={handleMapHover}
            onDeviceInitialized={handleDeviceInitialized}
            onError={handleDeckError}
            // luma.gl's debugShaders default is "errors" — on a shader compile
            // failure it injects a full-page "Copy source / Close" dump over
            // the app, IN PRODUCTION (exactly what ate the dashboard on a
            // phone GPU). Never show that to an operator: onError above
            // handles recovery invisibly instead.
            deviceProps={{ debugShaders: "never" }}
          >
            <MapLibreMap
              ref={baseMapRef}
              mapStyle={mapStyle}
              mapLib={maplibregl as unknown as typeof maplibregl}
              attributionControl={false}
              onError={event => {
                if (terrainOn && /contours|relief|terrain-subbasins/i.test(String(
                  ("sourceId" in event && event.sourceId) || event.error?.message,
                ))) setTerrainUnavailable(true);
              }}
              renderWorldCopies={false}
            >
              {/* All satellite raster layers (Esri, GIBS, Google satellite/traffic)
                  are now deck.gl TileLayer + BitmapLayer — see the layers useMemo
                  above. MapLibre raster <Source> overlays don't paint in this
                  <DeckGL><Map> interleave (0 tile requests, verified), so they
                  had to move to deck.gl's canvas. The Carto base + labels stay
                  here in the MapLibre style spec (they render reliably as static
                  style sources, unlike dynamically-added <Source> overlays). */}

            </MapLibreMap>
            {(({ viewport }: { viewport: Viewport }) => {
              if (!terrainOn || viewport.zoom < 9 || viewport.zoom >= 11.5 || (isMobile && mobilePanel !== "map")) return null;
              return terrainLabels.map(label => {
                const [x, y] = viewport.project(label.geometry.coordinates);
                if (x < 24 || x > viewport.width - 24 || y < 60 || y > viewport.height - 60) return null;
                return <span className="terrain-elevation" key={label.properties.elev}
                  style={{ left: x, top: y }}>{label.properties.elev} m</span>;
              });
            }) as unknown as ReactNode}
            {(({ viewport }: { viewport: Viewport }) => {
              if (!selectedGauge || demoStep != null || !enabledLayers.has("water-gauges") ||
                  (isMobile && mobilePanel !== "map")) return null;
              const [x, y] = viewport.project([selectedGauge.lng, selectedGauge.lat]);
              if (!Number.isFinite(x) || !Number.isFinite(y) || x < 20 ||
                  x > viewport.width - 20 || y < 100 || y > viewport.height - 55) return null;
              const labelHalf = selectedGauge.stationCode ? 45 : 95;
              const labelOffset = Math.min(viewport.width - labelHalf, Math.max(labelHalf, x)) - x;
              return <div className="gauge-map-anchor" style={{ left: x, top: y }}>
                <span className="gauge-map-leader" aria-hidden="true" style={{
                  width: Math.hypot(labelOffset, 14), transform: `rotate(${Math.atan2(14, labelOffset)}rad)`,
                }} />
                <button className="gauge-map-label" type="button" onClick={openGaugeBrief}
                  aria-label={`${locale === "th" ? "หลักฐานสถานี" : "Station evidence"} ${selectedGauge.name} ${selectedGauge.stationCode ?? ""}`}
                  style={{ left: labelOffset }}>
                  {selectedGauge.stationCode || selectedGauge.name}
                </button>
              </div>;
            }) as unknown as ReactNode}
            {/* DeckGL supports render callbacks beside the map. Its child array
                typing is narrower than the supported callback-array runtime. */}
            {(({ viewport }: { viewport: Viewport }) => {
              if (!showMapWatch || !watchedCamera) return null;
              const [x, y] = viewport.project([watchedCamera.lng, watchedCamera.lat]);
              // Off-map geography must not leave an invisible keyboard target.
              // Management remains available in the fixed CV control.
              if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > viewport.width || y <= 6 || y > viewport.height) return null;
              return <div className="camera-water-overlay"><div className="camera-water-anchor" style={{ left: x, top: y - 6 }}>
                <button type="button" id="map-camera-water-watch" className="camera-water-marker" ref={attachCameraWatchMarker}
                  aria-label={`${watchedCamera.name}: ${signalText}. Manage camera watch`}
                  onClick={event => { event.stopPropagation(); setSelectedCctv(watchedCamera); }}>
                  <strong>{watchedCamera.name}</strong>
                  <span>{cameraSignalText}</span>
                  {signalClock && <small>Received {signalClock} ICT · รับภาพ</small>}
                </button>
              </div></div>;
            }) as unknown as ReactNode}
          </DeckGL>
          <BuildingSearch
            buildings={cityBuildings}
            onSelect={(centroid, props) => {
              setSelectedBuilding(props);
              setSelectedCoord([centroid[0], centroid[1]]);
              flyTo(centroid[0], centroid[1], 17.5);
            }}
          />
          {demoStep == null && <MapOverlayControls
            mapViewState={mapViewState}
            basemap={basemap}
            onBasemap={changeBasemap}
            thai={locale === "th"}
            onRestoreLens={restoreLens}
            onTogglePanel={!isMobile ? () => {
              const open = cctvCommandOpen || !mapToolsOpen;
              setCctvCommandOpen(false);
              setMapToolsOpen(open);
              if (open) requestAnimationFrame(() => document.getElementById("lens-select")?.focus());
            } : undefined}
            panelOpen={mapToolsOpen && !cctvCommandOpen}
          />}
          {demoStep != null && <CityFlyover step={demoStep} playing={demoPlaying} reducedMotion={prefersReducedMotion()} onStep={step => { setDemoPlaying(false); setDemoStep(step); }} onPlay={() => { if (demoPlaying) { setDemoPlaying(false); flyCamera({ ...viewStateRef.current, transitionDuration: 0 }); } else { if (demoStep === CITY_FLYOVER.length - 1) setDemoStep(0); setDemoPlaying(true); } }} onClose={endCityDemo} level={scenarioLevel} onLevel={setScenarioLevel} stats={demoStats} coverage={infillBuildings ? "ready" : infillStatus} surveyStatus={roadLevels ? "ready" : surveyStatus} />}
          {terrainOn && demoStep == null && (!isMobile || mobilePanel === "map") && (
            <div className="terrain-credit">
              {terrainUnavailable && <span role="status">{locale === "th" ? "แสดงถนนในพื้นที่ที่ขาดข้อมูลภูมิประเทศ" : "Streets shown where terrain is unavailable"}</span>}
              <button type="button" onClick={openTerrainSources}>Copernicus GLO-30{terrainUnavailable ? " · !" : ""}</button>
            </div>
          )}
          <div className="map-navigation">
            {/* Compass and zoom share one edge and flow without offsets. */}
            <MapCompass bearing={observed.bearing} onResetNorth={() => { setDemoPlaying(false); resetNorth(); }} />
            <div className="zoom-controls" aria-label="Map zoom controls">
              <button onClick={() => zoomBy(oldTown ? 1 : 0.6)} aria-label="Zoom in" className="zoom-btn">+</button>
              <button onClick={() => zoomBy(oldTown ? -1 : -0.6)} aria-label="Zoom out" className="zoom-btn">−</button>
            </div>
            {showMapWatch && watchedCamera && <button type="button" className="zoom-btn"
              aria-label="Manage active camera watch" title="Manage active camera watch"
              onClick={() => setSelectedCctv(watchedCamera)}>CV</button>}
          </div>
          {/* Bottom-left HUD: building-type legend (when buildings are shown) + live coordinate readout */}
          <div className="map-hud-bl">
            <MapLegend enabled={enabledLayers} />
            <div className="coord-readout" aria-hidden="true">
              <span className="coord-label">⌖</span>
              <span className="coord-val" ref={coordRef}>—</span>
            </div>
          </div>
          {/* Google Photorealistic 3D Tiles — attribution + honest coverage state.
              Google requires attribution when its tiles render; over Nakhon Si
              Thammarat there is no 3D mesh, so this badge tells the operator why
              nothing appeared instead of leaving the toggle looking broken. */}
          {enabledLayers.has("tile3d-buildings") && (
            <div className="map-3d-badge mono" role="status" aria-live="polite">
              {tile3d.loaded ? (
                <>
                  <span className="map-3d-attr">{tile3d.attribution}</span>
                  <span className="map-3d-note">
                    Photorealistic 3D covers Bangkok &amp; major metros — no mesh over Nakhon Si Thammarat yet.
                  </span>
                </>
              ) : (
                <span>Loading Google 3D tiles…</span>
              )}
            </div>
          )}
          <BuildingCard
            building={selectedBuilding}
            coord={selectedCoord}
            onClose={() => setSelectedBuilding(null)}
          />
          <IncidentCard
            incident={selectedIncident}
            onClose={() => setSelectedIncident(null)}
          />
          {forecastAlerts.size > 0 && (
            <div className="map-alerts" role="status">
              {[...forecastAlerts].map((m) => (
                <span key={m} className="map-alerts__chip">
                  <span aria-hidden="true">▲ </span>{METRIC_LABEL[m] ?? m} forecast alert
                </span>
              ))}
            </div>
          )}
          {oldTown && demoStep == null && <OldTownTools thai={locale === "th"} scale={townZoom}
            initialZoom={viewStateRef.current.zoom} onExit={returnToCity} onReset={openTown} />}
          <ChatBox apiBase={API_BASE} />
          </>}
        </div>
        {isMobile && demoStep == null && mobilePanel === "map" && <SituationHeadline
          reading={stationReading} state={gaugeDecision.state}
          source={waterGauges.source}
          onFocus={locateGauge}
          onOpenCamera={c => { highlightCamera(c.id); setSelectedCctv(c); }}
          onOpenBrief={openGaugeBrief}
        />}
      </main>

      {/* ── Right sidebar: news (scrollable) + layer controls.
          StrategicAlerts and PeerComparison were Chula-university panels —
          removed until rebuilt with provincial peer data (Rayong, Chachoengsao). ── */}
      <aside id="map-tools-panel" tabIndex={-1} className={`right-bar ${cctvCommandOpen ? "is-cctv-mode" : ""}`} aria-label="Cameras, news and map layers" aria-hidden={demoStep != null || (isMobile ? mobilePanel !== "layers" : !mapToolsOpen && !cctvCommandOpen)} inert={demoStep != null || (isMobile ? mobilePanel !== "layers" : !mapToolsOpen && !cctvCommandOpen)} onKeyDown={e => {
        if (!isMobile && e.key === "Escape") {
          if (cctvCommandOpen) { closeCctvCommandCenter(); return; }
          setMapToolsOpen(false);
          document.querySelector<HTMLButtonElement>(".map-panel-toggle")?.focus();
        }
      }}>
        {/* Tools precede news in both visual and keyboard order. */}
        <div className="right-layers">
          <section className="terrain-tools" aria-label={locale === "th" ? "แผนที่พื้นฐานและลุ่มน้ำ" : "Basemap and watershed"}>
            <div className="terrain-tools__actions">
              {isMobile && <BasemapSelect value={basemap} onChange={changeBasemap} thai={locale === "th"} />}
              {terrainOn && <button type="button" className="btn" onClick={showWatershed}>{locale === "th" ? "ดูลุ่มน้ำ" : "Watershed"}</button>}
              {terrainOn && selectedGauge && <button type="button" className="btn" onClick={() => locateGauge(selectedGauge)}>{locale === "th" ? "กลับไปสถานี" : "Return to gauge"}</button>}
              {!isMobile && (mapViewState.kind === "custom"
                ? <button type="button" className="btn" onClick={restoreLens}>{locale === "th" ? "คืนชั้นข้อมูล" : "Restore overlays"}</button>
                : <button type="button" className="btn" onClick={clearOverlays}>{locale === "th" ? "ซ่อนชั้นข้อมูล" : "Hide overlays"}</button>)}
            </div>
            {terrainOn && <TerrainSource thai={locale === "th"} />}
          </section>
          <MemoLayerPalette
            lens={lens}
            onLensChange={onLensChange}
            enabled={enabledLayers}
            onToggleLayer={onToggleLayer}
            counts={layerCounts}
            statuses={layerStatuses}
          />
        </div>

        <div className="right-sections">
        <RailSection sectionKey="right-cctv" lens={lens} title="CCTV">
          <CctvDirectory
            cameras={cctv.data}
            ageMinutes={cctv.ageMinutes}
            fallbackTier={cctv.fallbackTier === "loading" ? undefined : cctv.fallbackTier}
            note={cctv.note}
            onOpen={(c) => {
              setSelectedCctv(c);
              flyTo(c.lng, c.lat, Math.max(viewStateRef.current.zoom, 16));
            }}
          />
        </RailSection>

        <RailSection sectionKey="right-trends" lens={lens} title="Google Trends">
          <MemoTrendsPanel
            snapshots={trends.data}
            loading={trends.fallbackTier === "loading"}
            ageMinutes={trends.ageMinutes}
            onRefresh={trends.refetch}
            fallbackTier={trends.fallbackTier === "loading" ? undefined : trends.fallbackTier}
          />
        </RailSection>

        <RailSection sectionKey="right-news" lens={lens} title="Live News">
          <NewsDesk
            items={news.data}
            loading={news.fallbackTier === "loading"}
            ageMinutes={news.ageMinutes}
            onRefresh={news.refetch}
          />
          <FacebookPanel
            posts={facebook.data}
            loading={facebook.fallbackTier === "loading"}
            ageMinutes={facebook.ageMinutes}
            fallbackTier={facebook.fallbackTier === "loading" ? undefined : facebook.fallbackTier}
          />
        </RailSection>

        </div>

        {/* CCTV Command Center — right rail half. See left rail for the
            pattern; this is the "odd-indexed" half of the camera list. */}
        {cctvCommandOpen && (
          <CctvCommandCenter
            side="odd"
            cameras={cctv.data}
            highlightedId={highlightedCctvId}
            onSelect={(c) => { highlightCamera(c.id); setSelectedCctv(c); }}
            onExit={closeCctvCommandCenter}
          />
        )}
      </aside>

      {/* ── Bottom bar: ident / traffic timeline / counts ── */}
      <div className="bottom-bar">
        <div className="bottom-ident">
          <span>Nakhon Si Thammarat City Municipality</span>
        </div>
        {/* What the city is being watched with, in plain words. No framework
            codes (DT·L2), no layer counts, and never a zero that only
            advertises a feed that didn't load. */}
        <div className="bottom-stats">
          <span>
            {[
              waterGauges.data.length > 0 ? `${waterGauges.data.length} water gauges` : null,
              cctv.data.length > 0 ? `${cctv.data.length} cameras` : null,
              waterRain.data.length > 0 ? `${waterRain.data.length} rain gauges` : null,
            ].filter(Boolean).join(" · ")}
          </span>
        </div>
        <div className="bottom-partners">
          <a href="https://flood.nonarkara.org" target="_blank" rel="noreferrer">
            Sensor intelligence: FloodDash · AirDash by Dr.Non
          </a>
          <a href="https://www.depa.or.th" target="_blank" rel="noreferrer">
            <img src="/logos/depa.jpg" alt="depa — Digital Economy Promotion Agency" />
          </a>
          <a href="https://www.smartcitythailand.or.th" target="_blank" rel="noreferrer">
            <img src="/logos/smart-city-thailand.jpg" alt="Smart City Thailand" />
          </a>
          <a href="https://axiom.nonarkara.org" target="_blank" rel="noreferrer">
            <img src="/logos/axiom.png" alt="Axiom" />
          </a>
        </div>
      </div>

      <CctvStreamModal
        camera={selectedCctv ?? (mapWatchVisible ? watchedCamera : null)}
        open={selectedCctv != null}
        onClose={closeCameraDialog}
        closeStopsWatch={selectedCctv != null && selectedCctv.id === mapWatchId}
        onSignal={setCameraWaterSignal}
        onShowOnMap={demoStep == null ? showCameraWatchOnMap : undefined}
        apiBase={API_BASE}
      />
      {/* Modals — lazy-loaded chunks, fetched only on first open */}
      <Suspense fallback={null}>
        {catalogOpen && <SourceCatalog health={systemHealth} open={catalogOpen} onClose={() => setCatalogOpen(false)} floodSources={floodSources} decision={gaugeDecision} gaugeSource={waterGaugesFeed.source} now={observationNow} />}
      </Suspense>
      <Suspense fallback={null}>
        {manualOpen && <Manual open={manualOpen} onClose={() => setManualOpen(false)} />}
      </Suspense>
      <Suspense fallback={null}>
        {floodGuideOpen && <FloodKnowledge open={floodGuideOpen} onClose={() => setFloodGuideOpen(false)} />}
        {heritage3dOpen && <Heritage3DDemo open={heritage3dOpen} onClose={() => setHeritage3dOpen(false)} />}
      </Suspense>
      <Suspense fallback={null}>
        {atlasOpen && <AtlasView onClose={() => setAtlasOpen(false)} />}
      </Suspense>
      <Suspense fallback={null}>
        {opsOpen && (
          <FloodOpsBoard
            basins={modelBasins}
            ageMinutes={waterBalance.ageMinutes}
            note={waterBalance.note}
            wrfOutlook={wrfOutlook.data}
            onApplyScenario={onApplyModelScenario}
            onClose={() => setOpsOpen(false)}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {platformOpen && (
          <PlatformView
            onClose={() => setPlatformOpen(false)}
            onOpenLens={(id) => onLensChange(id as LensId)}
            onOpenAtlas={() => { setPlatformOpen(false); setAtlasOpen(true); }}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {whitepaperOpen && <Whitepaper open={whitepaperOpen} onClose={() => setWhitepaperOpen(false)} />}
      </Suspense>
      <Suspense fallback={null}>
        {sheetsOpen && (
          <SheetsPanel
            open={sheetsOpen}
            onClose={() => {
              setSheetsOpen(false);
              try { setSheetsConfigured(Boolean(localStorage.getItem(SHEETS_STORAGE_KEY))); } catch {}
            }}
          />
        )}
      </Suspense>
      {/* LiveCascadeReadout + FloodStoryCard moved into the left rail
          (sections live-cascade / flood-story) — nothing floats over the map
          except map controls. */}
      {/* Flash flood alert — ONWR-style popup surfaced automatically when
          any sub-district crosses `prepare` or `critical` band. The map
          pins surface the same data geographically; the modal explains
          the maths in plain Thai/English. Trigger button stays available
          on FLOOD / ENV / INT lenses regardless of band so a user can
          always see "what's currently the worst?". */}
      {/* FlashFloodAlert and MetroInfographic now live in the left rail. */}

      {/* Metro infographic — watershed-as-subway standalone modal.
          Path follows real lng/lat between stations so the shape agrees
          with the actual map; styling is subway-map (rounded stroke,
          station markers, status-coloured line). Stays on the rail as a
          trigger button so the user can open it any time on FLOOD / ENV
          / INT. */}
      {shortcutsOpen && (
        <ShortcutsDialog
          lenses={LENSES}
          onClose={() => setShortcutsOpen(false)}
        />
      )}
      {isMobile && <MobileNav panel={mobilePanel} onChange={setMobilePanel} />}
    </div>
  );
}
