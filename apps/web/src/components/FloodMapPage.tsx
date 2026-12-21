import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FeatureCollection, Point } from "geojson";
import { hasDwrClassification, hasRainReading, hasRiverReading, OPERATIONAL_OBSERVATION_MAX_MIN } from "@nst/shared";
import type { EwsStation, HiiTambonRisk, RainfallStation, WaterGauge } from "@nst/shared";
import { EWS_TIER_EN, EWS_TIER_TH, type EwsTier } from "../lib/ewsOfficial";
import { FloodSourceDetails } from "./FloodSourceDetails";
import { useFeed, type FeedState } from "../hooks/useFeed";
import { API_BASE } from "../lib/apiBase";
import { bankReadingText, gaugeComparison, gaugeObservationTime, gaugeSource, gaugeTrend } from "../lib/gaugeReading";
import { areas, distanceKm, floodAssets, stationCoverage, stationKey, stationState, terrainAssets, validHistoryDataset } from "../lib/floodMapEvidence";
import type { Area, FloodMode, FloodStation, HistoryDataset, Profile, StationState } from "../lib/floodMapEvidence";
import type { CctvCamera } from "../map/layers";
import type { StationMark } from "./flood-map/FloodMapCanvas";
import { joinSeasonalRecords, type TambonBoundaries } from "../lib/floodSeasonal";
import { SeasonalHistory } from "./flood-map/SeasonalHistory";
import { FloodProfile } from "./flood-map/FloodProfile";
import "../styles/flood-map.css";

const FloodMapCanvas = lazy(() => import("./flood-map/FloodMapCanvas"));
const CameraWaterWatch = lazy(() => import("./CameraWaterWatch").then(m => ({ default: m.CameraWaterWatch })));
const words = {
  current: ["ปัจจุบัน", "Current"], history: ["ประวัติ", "History"], scenario: ["สถานการณ์", "Scenario"],
  river: ["ระดับน้ำ", "River gauge"], rain: ["ฝน", "Rain gauge"], official: ["สถานะ DWR", "DWR status"],
  recent: ["ข้อมูลล่าสุด", "Recent"], retained: ["ข้อมูลเก็บล่าสุด", "Retained"],
  historical: ["ข้อมูลย้อนหลัง", "Historical"], unavailable: ["ข้อมูลไม่พร้อม", "Unavailable"],
} as const;
type Survey = FeatureCollection<Point, { z: number; set: string }>;
type HistoryIndex = { datasets: HistoryDataset[] };

const ASSET_DEADLINE_MS = 12_000;

function useAsset<T>(url: string, enabled: boolean) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false });
  useEffect(() => {
    if (!enabled || state.data || state.failed) return;
    const abort = new AbortController();
    let cancelled = false;
    const deadline = window.setTimeout(() => abort.abort(), ASSET_DEADLINE_MS);
    fetch(url, { signal: abort.signal })
      .then(response => {
        if (!response.ok) throw new Error("Asset unavailable");
        return response.json() as Promise<T>;
      })
      .then(data => { if (!cancelled) setState({ data, failed: false }); })
      .catch(() => { if (!cancelled) setState({ data: null, failed: true }); })
      .finally(() => window.clearTimeout(deadline));
    return () => {
      cancelled = true;
      window.clearTimeout(deadline);
      abort.abort();
    };
  }, [enabled, state.data, state.failed, url]);
  return { ...state, retry: () => setState({ data: null, failed: false }) };
}

type MapStatus = "loading" | "ready" | "unavailable";
type ImageStatus = { request: string; state: "ready" | "failed" };

class MapLoadBoundary extends Component<{ children: ReactNode; onFailure: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function offlineFeed<T>(feed: FeedState<T>, online: boolean): FeedState<T> {
  if (online) return feed;
  if (feed.fallbackTier === "loading") return { ...feed, fallbackTier: "unavailable" };
  return feed.fallbackTier === "live" ? { ...feed, fallbackTier: "cache" } : feed;
}

function webglAvailable(): boolean {
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

export default function FloodMapPage() {
  const [mode, setMode] = useState<FloodMode>(() => new URLSearchParams(location.search).has("history") ? "history" : "current");
  const [view, setHistoryView] = useState<"satellite" | "seasonal" | "survey">(
    () => new URLSearchParams(location.search).get("history") === "seasonal" ? "seasonal" : "satellite",
  );
  const [month, setMonth] = useState(() => Number(new Intl.DateTimeFormat("en", { month: "numeric", timeZone: "Asia/Bangkok" }).format(new Date())));
  const [imageStatus, setImageStatus] = useState<ImageStatus | null>(null);
  const [imageRetry, setImageRetry] = useState(0);
  const seasonalMode = mode === "history" && view === "seasonal";
  const satelliteMode = mode === "history" && view === "satellite";
  const showMarks = mode === "scenario" || (mode === "history" && view === "survey");
  const [area, setArea] = useState<Area>("tha-dee");
  const [thai, setThai] = useState(true);
  const [terrain, setTerrain] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [mapEnabled] = useState(webglAvailable);
  const [mapStatus, setMapStatus] = useState<MapStatus>(mapEnabled ? "loading" : "unavailable");
  const [online, setOnline] = useState(() => navigator.onLine);
  const [showStationRetry, setShowStationRetry] = useState(false);
  const mapUnavailable = mapStatus === "unavailable";
  const [selectedKey, setSelectedKey] = useState("");
  const [stationFilter, setStationFilter] = useState<FloodStation["kind"]>("river");
  const [scenario, setScenario] = useState(150);
  const [historyId, setHistoryId] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileIndex, setProfileIndex] = useState(50);
  const [cameraOpen, setCameraOpen] = useState(false);
  const inspector = useRef<HTMLDetailsElement>(null);
  const inspectorSummary = useRef<HTMLElement>(null);
  const stationApi = (path: string) => mode === "current" ? API_BASE + "/api/water/" + path : "";
  const water = useFeed<WaterGauge>(stationApi("gauges"), 60_000, 25_000);
  const rain = useFeed<RainfallStation>(stationApi("rain"), 60_000, 25_000);
  const ews = useFeed<EwsStation>(stationApi("ews"), 60_000, 25_000);
  const cameras = useFeed<CctvCamera>(cameraOpen && mode === "current" && selectedKey ? API_BASE + "/api/cctv/nst-municipality" : "", 300_000);
  const roads = useAsset<Survey>("/geo/nst/hii/road-levels.geojson", mode === "scenario");
  const marks = useAsset<Survey>("/geo/nst/hii/flood-marks.geojson", showMarks);
  const history = useAsset<HistoryIndex>(floodAssets + "/history-v1.json", satelliteMode);
  const tambons = useAsset<TambonBoundaries>(floodAssets + "/history/tambons.geojson", seasonalMode);
  const hii = useFeed<HiiTambonRisk>(seasonalMode ? API_BASE + "/api/flood/history/monthly" : "", 3_600_000, 12_000);
  const seasonal = useMemo(() => joinSeasonalRecords(tambons.data, hii.data, month), [tambons.data, hii.data, month]);
  const profiles = useAsset<Record<Area, Profile>>(terrainAssets + "/profiles.json", terrain && profileOpen);
  const profile = terrain && profileOpen ? profiles.data?.[area] ?? null : null;
  const label = (th: string, en: string) => thai ? th : en;
  const word = (pair: readonly [string, string]) => pair[thai ? 0 : 1];
  useEffect(() => {
    document.title = thai ? "แผนที่เฝ้าระวังน้ำท่วม · นครศรีธรรมราช" : "Flood map · Nakhon Si Thammarat";
    document.documentElement.lang = thai ? "th" : "en";
  }, [thai]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const stations = useMemo<FloodStation[]>(() => [
    ...water.data.map(row => ({ kind: "river" as const, row })),
    ...rain.data.map(row => ({ kind: "rain" as const, row })),
    ...ews.data.map(row => ({ kind: "official" as const, row })),
  ].filter(({ row }) => Number.isFinite(row.lng) && Number.isFinite(row.lat) && row.lng >= 98 && row.lng <= 102 && row.lat >= 6 && row.lat <= 11),
  [water.data, rain.data, ews.data]);
  const feeds = { river: offlineFeed(water, online), rain: offlineFeed(rain, online), official: offlineFeed(ews, online) };
  const stationFeedFailed = Object.values(feeds).some(feed => feed.error || feed.fallbackTier === "unavailable");
  const filteredFeed = feeds[stationFilter];
  function retryStations() {
    setShowStationRetry(true);
    water.refetch();
    rain.refetch();
    ews.refetch();
  }
  useEffect(() => {
    const disconnect = () => setOnline(false);
    const reconnect = () => {
      setOnline(true);
      water.refetch();
      rain.refetch();
      ews.refetch();
      hii.refetch();
    };
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", reconnect);
    };
  }, [water.refetch, rain.refetch, ews.refetch, hii.refetch]);
  const stateFor = (station: FloodStation) => stationState(station, feeds[station.kind].fallbackTier, now);
  const sourceCounts = {
    river: stationCoverage(feeds.river, hasRiverReading),
    rain: stationCoverage(feeds.rain, hasRainReading),
    official: stationCoverage(feeds.official, station => !station.stale && hasDwrClassification(station)),
  };
  const [southwest, northeast] = areas[area].bounds;
  const inView = stations.filter(({ row }) => row.lng >= southwest[0] && row.lng <= northeast[0] && row.lat >= southwest[1] && row.lat <= northeast[1]);
  const stationPoints: FeatureCollection<Point, StationMark> = {
    type: "FeatureCollection",
    features: inView.map(station => {
      const state = stateFor(station);
      const colors = { river: "#5ddbeb", rain: "#9cbdff", official: "#dfb5fa" };
      const alert = station.kind === "official" && station.row.status >= 1;
      const color = state === "current" ? (alert ? "#ffc06b" : colors[station.kind]) : state === "retained" ? "#d5c399" : "#acb9bc";
      return { type: "Feature", geometry: { type: "Point", coordinates: [station.row.lng, station.row.lat] },
        properties: { key: stationKey(station), kind: station.kind, state, color } };
    }),
  };
  const selected = inView.find(station => stationKey(station) === selectedKey);
  const availableHistory = Array.isArray(history.data?.datasets) ? history.data.datasets.filter(validHistoryDataset) : [];
  const activeHistory = availableHistory.find(scene => scene.id === historyId) ?? availableHistory[0] ?? null;
  const raster = satelliteMode && activeHistory && "image" in activeHistory ? activeHistory : null;
  const imageRequest = raster ? `history-satellite-${raster.id}-${imageRetry}` : "";
  const imageState = imageStatus?.request === imageRequest ? imageStatus.state : "loading";
  const imageFailed = imageState === "failed";
  useEffect(() => {
    if (!imageRequest || imageState !== "loading" || mapStatus !== "ready") return;
    const deadline = window.setTimeout(() => setImageStatus({ request: imageRequest, state: "failed" }), ASSET_DEADLINE_MS);
    return () => window.clearTimeout(deadline);
  }, [imageRequest, imageState, mapStatus]);
  const below = useMemo(() => roads.data?.features.filter(feature => Math.round(feature.properties.z * 100) < scenario).length ?? 0, [roads.data, scenario]);
  const nearestCamera = selected && cameraOpen ? cameras.data
    .filter(camera => camera.category === "water" && Number.isFinite(camera.lat) && Number.isFinite(camera.lng))
    .map(camera => ({ camera, distance: distanceKm([selected.row.lng, selected.row.lat], [camera.lng, camera.lat]) }))
    .filter(result => result.distance <= 3)
    .sort((a, b) => a.distance - b.distance)[0] : null;

  function resetAcquisitionLoad() {
    setImageStatus(null);
    setImageRetry(0);
  }

  function openStationList() {
    if (inspector.current) inspector.current.open = true;
    inspectorSummary.current?.focus();
  }

  function chooseStation(id: string, fromMap = false) {
    const next = inView.find(station => stationKey(station) === id);
    if (!next) return;
    setSelectedKey(id);
    setStationFilter(next.kind);
    setCameraOpen(false);
    if (fromMap) openStationList();
  }

  const describeState = (status: StationState) => status === "current" ? word(words.recent) : word(words[status]);
  const sayTime = (value: string) => gaugeObservationTime(value, thai ? "th" : "en");
  const publishedAt = (value: string) => new Date(value).toLocaleString(thai ? "th-TH" : "en-GB", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
  const formatNumber = (number: number) => number.toLocaleString(thai ? "th-TH" : "en");
  const acquisitionOption = (date: string) => new Intl.DateTimeFormat(thai ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(date));
  const monthName = (m: number) => new Intl.DateTimeFormat(thai ? "th-TH" : "en-GB", {
    timeZone: "UTC", month: "long",
  }).format(Date.UTC(2021, m - 1, 1));
  return <main className="flood-map-page" lang={thai ? "th" : "en"}>
    <header className="flood-map-header">
      <a href="/flood-ops">{label("← เฝ้าระวังน้ำท่วม", "← Flood Watch")}</a>
      <h1>{label("แผนที่เฝ้าระวังน้ำท่วม", "Flood operations map")}</h1>
      <button type="button" onClick={() => setThai(!thai)} lang={thai ? "en" : "th"}>{thai ? "English" : "ไทย"}</button>
    </header>
    <div className="flood-map-tools">
      <div className="flood-map-modes" role="group" aria-label={label("มุมมอง", "Map mode")}>
        {(["current", "history", "scenario"] as const).map(value =>
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => {
            if (mode !== value) resetAcquisitionLoad();
            setMode(value);
            setCameraOpen(false);
          }}>{word(words[value])}</button>)}
      </div>
      <label>{label("พื้นที่", "Area")} <select value={area} onChange={event => {
        setArea(event.target.value as Area); setSelectedKey(""); setCameraOpen(false); setProfileIndex(50);
      }}>{Object.entries(areas).map(([key, value]) => <option value={key} key={key}>{thai ? value.th : value.en}</option>)}</select></label>
      <label><input type="checkbox" checked={terrain} onChange={event => setTerrain(event.target.checked)} /> {label("ภูมิประเทศ", "Terrain")}</label>
      {mode === "history" && <div className="history-controls">
        <label className="history-control-label">
          <span className="visually-hidden">{label("หลักฐานย้อนหลัง", "History layer")}</span>
          <select value={view} onChange={event => {
            resetAcquisitionLoad();
            setHistoryView(event.target.value as typeof view);
          }}>
            <option value="satellite">{label("ดาวเทียม", "Satellite")}</option>
            <option value="seasonal">{label("รายเดือน", "Seasonal records")}</option>
            <option value="survey">{label("รอยคราบน้ำ", "Survey marks")}</option>
          </select>
        </label>
        {satelliteMode && activeHistory && <label className="history-control-label">
          <span className="visually-hidden">{label("ชุดข้อมูล", "Dataset")}</span>
          <select value={activeHistory.id} onChange={event => { resetAcquisitionLoad(); setHistoryId(event.target.value); }}>
            {availableHistory.map(scene => <option key={scene.id} value={scene.id}>{ "image" in scene ? acquisitionOption(scene.start) + " ICT" : scene.label}</option>)}
          </select>
        </label>}
        {seasonalMode && <label className="history-control-label">{label("เดือน", "Month")} <select value={month} onChange={event => setMonth(Number(event.target.value))}>
          {Array.from({ length: 12 }, (_, index) => index + 1).map(m => <option key={m} value={m}>{monthName(m)}</option>)}
        </select></label>}
      </div>}

    </div>
    <div className="flood-map-body">
      <div className="flood-map-spatial">
        <p className="flood-map-caption" aria-live="polite">
          <strong>{mode === "current" ? label("ข้อมูลจากสถานี", "Station observations")
            : mode === "history" ? label("หลักฐานย้อนหลัง", "Historical evidence")
            : label("ระดับน้ำสมมติ", "Simulated water level")}</strong>
          {" · "}{mode === "current" ? label("ค่าที่จุดวัด", "Readings at station locations")
            : mode === "history" ? label("เหตุการณ์ในอดีต", "Past conditions")
            : label("เทียบระดับถนนที่สำรวจ", "Comparison against surveyed road elevations")}
        </p>
        {mapEnabled && <MapLoadBoundary onFailure={() => setMapStatus("unavailable")}>
          <Suspense fallback={<div className="flood-map-empty" role="status">{label("กำลังเปิดแผนที่", "Loading map")}</div>}>
            <FloodMapCanvas area={area} mode={mode} thai={thai} terrain={terrain} stationPoints={stationPoints} onStation={id => chooseStation(id, true)}
              roads={roads.data} marks={showMarks ? marks.data : null} scenarioCm={scenario}
              history={satelliteMode && !imageFailed ? activeHistory : null}
              imageRequest={imageRequest} imageRetry={imageRetry}
              seasonal={seasonalMode && hii.data.length ? seasonal.shapes : null}
              onHistoryStatus={(request, state) => setImageStatus({ request, state })}
              onMapStatus={setMapStatus} mapUnavailable={mapUnavailable}
              profile={profile} cursor={profile?.[profileIndex] ?? null} />
          </Suspense>
        </MapLoadBoundary>}
        {mapUnavailable ? <div className="flood-map-fallback">
          <span role="status">{label("แผนที่เปิดไม่ได้", "Map unavailable")}</span>
          {mode === "current" && <button type="button" onClick={openStationList}>{label("รายชื่อสถานี", "Station list")}</button>}
        </div> : <>
        <div className="flood-map-legend">
          {mode === "current" && <>
            <span className="flood-map-water">● {label("ระดับน้ำ", "River")}</span>
            <span className="flood-map-rain">• {label("ฝน", "Rain")}</span>
            <span className="flood-map-dwr">◉ {label("สถานะ DWR", "DWR status")}</span>
            <span>○ {label("ข้อมูลเก็บไว้ / เก่า / ขาด", "Retained / older / missing")}</span>
          </>}
          {showMarks && marks.data && <span className="flood-map-marks">● {label("รอยคราบน้ำท่วมที่สำรวจ", "Surveyed high-water marks")}</span>}
          {mode === "scenario" && roads.data && <><span className="flood-map-scenario">● {label("จุดถนนต่ำกว่าระดับ", "Survey points below level")}</span><span>● {label("จุดสำรวจอื่น", "Other survey points")}</span></>}
          {raster && imageState === "ready" && <>
            <span className="history-key--flood">■ {label("ตรวจพบน้ำท่วม", "Detected flooding")}</span>
            <span className="history-key--valid">■ {label("พื้นที่ที่ตีความได้", "Valid satellite coverage")}</span>
            <span>{label("พื้นที่ไม่ระบายสี · ไม่มีข้อมูลที่ใช้ได้หรือแหล่งน้ำอ้างอิง", "Unshaded · no valid classification or reference water")}</span>
          </>}
          {satelliteMode && activeHistory && !raster && <span>{activeHistory.kind === "recurrent"
            ? label("พื้นที่ท่วมซ้ำซาก", "Recurring flood areas") : label("พื้นที่ตรวจพบน้ำท่วม", "Detected flooding")} · {label("เส้นประคือขอบเขตที่มีข้อมูล", "Dashed line shows valid coverage")}</span>}
          {seasonalMode && hii.data.length > 0 && tambons.data && <>
            <span className="history-key--low">■ {label("1–3 ครั้ง", "1–3 records")}</span>
            <span className="history-key--medium">■ {label("4–8 ครั้ง", "4–8 records")}</span>
            <span className="history-key--high">■ {label("9 ครั้งขึ้นไป", "9+ records")}</span>
            <span>{label("ขอบสีเทา · ไม่พบรายงานหรือไม่จัดชั้น", "Grey outline · unreported or unclassified")}</span>
          </>}
          <span>┄ {label("ลุ่มน้ำย่อย", "Sub-basins")}</span>
          {terrain && <span>{label("เส้นชั้นความสูงเหนือทะเล · ช่วง 100 ม. / ซูม 25 ม.", "Terrain elevation contours · 100 m interval / 25 m zoomed")}</span>}
        </div>
        <details className="flood-map-sources">
          <summary>{label("แหล่งข้อมูลและความละเอียด", "Sources and resolution")}</summary>
          <p>{label("ขอบเขตลุ่มน้ำย่อยระดับภูมิภาค HydroBASINS ไม่แสดงทางระบายน้ำรายถนน", "HydroBASINS v1c level 8 sub-basins use regional terrain. Street drainage can differ.")} <a href="https://www.hydrosheds.org/products/hydrobasins">HydroBASINS</a></p>
          <p>{label("เส้นลำน้ำและเขตเทศบาล", "Waterways and municipal boundary")} · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></p>
          <p>{label("แบบจำลองพื้นผิว 30 ม. รวมอาคารและพืชพรรณ · EGM2008", "30 m surface model with buildings and vegetation · EGM2008")}. Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.</p>
        </details>
        </>}
      </div>
      <section className="flood-map-evidence" aria-label={label("หลักฐาน", "Evidence")}>
        {mode === "current" && <>
          <h2>{label("สถานีตรวจวัด", "Station observations")}</h2>
          {(!online || stationFeedFailed || showStationRetry) && <div className="flood-map-recovery">
            <span role="status">{!online
              ? label("ออฟไลน์ · เวลาอ่านค่าจะไม่เปลี่ยนจนกว่าจะมีข้อมูลใหม่", "Offline. Readings keep their original observation times.")
              : stationFeedFailed && label("บางแหล่งข้อมูลยังไม่พร้อม", "Some station feeds are unavailable.")}</span>
            <button type="button" disabled={!online} onClick={retryStations}>{label("ลองโหลดข้อมูลสถานีอีกครั้ง", "Retry station feeds")}</button>
          </div>}
          <p className="flood-map-muted">{label("ข้อมูลตามเวลาที่สถานีวัด · ICT", "Station observation time · ICT")} · {OPERATIONAL_OBSERVATION_MAX_MIN / 60} h</p>
          <FloodSourceDetails sources={sourceCounts} now={now} thai={thai} />
          <p><a href="https://www.tmd.go.th/warning-and-events/warning-storm">{label("ประกาศทางการ · กรมอุตุนิยมวิทยา", "Official warnings · TMD")}</a></p>
          <details ref={inspector} open={mapUnavailable || undefined}>
            <summary ref={inspectorSummary}>{selected?.row.name ?? label("เลือกสถานีเพื่อตรวจสอบ", "Select a station to inspect")}</summary>
            <label>{label("ประเภทสถานี", "Station type")} <select value={stationFilter} onChange={event => {
              setStationFilter(event.target.value as FloodStation["kind"]); setSelectedKey(""); setCameraOpen(false);
            }}>{(["river","rain","official"] as const).map(kind => <option key={kind} value={kind}>{word(words[kind])}</option>)}</select></label>
            <label>{label("สถานี", "Station")} <select value={selectedKey} onChange={event => chooseStation(event.target.value)}>
              <option value="">{label("เลือกสถานี", "Choose a station")}</option>
              {inView.filter(s => s.kind === stationFilter).map(s => <option key={stationKey(s)} value={stationKey(s)}>{s.row.name} · {describeState(stateFor(s))}</option>)}
            </select></label>
            {inView.every(s => s.kind !== stationFilter) && <p role="status">
              {filteredFeed.fallbackTier === "loading" ? label("กำลังโหลดสถานี", "Loading stations")
                : filteredFeed.fallbackTier === "unavailable" ? label("แหล่งข้อมูลสถานีประเภทนี้ยังไม่พร้อม", "This station feed is unavailable.")
                  : label("ไม่มีสถานีประเภทนี้ในพื้นที่ที่เลือก", "No stations of this type in the selected area.")}
            </p>}
            {selected && <>
              <p>{describeState(stateFor(selected))} · {label("วัด/รายงาน", "Observed/reported")} {sayTime(selected.row.observedAt)} ICT</p>
              {selected.kind === "river" && <RiverReading row={selected.row} thai={thai} />}
              {selected.kind === "rain" && <p>{label("ฝนสะสม 24 ชม.", "24-hour rainfall")} · {selected.row.rain24h != null && selected.row.rain24h >= 0 ? selected.row.rain24h.toFixed(1) + label(" มม.", " mm") : label("ไม่ทราบ", "Unavailable")}</p>}
              {selected.kind === "official" && <p>{label("ระดับแจ้งเตือนที่สถานี", "Station alert level")} · {hasDwrClassification(selected.row) ? (thai ? EWS_TIER_TH : EWS_TIER_EN)[selected.row.status as EwsTier] : label("ยืนยันไม่ได้", "Unconfirmed")}</p>}
              <p><a href={selected.kind === "official" ? "https://ews.dwr.go.th/" : "https://nakhonsithammarat.thaiwater.net/"}>{selected.kind === "official" ? "DWR Early Warning" : gaugeSource(feeds[selected.kind].source, thai ? "th" : "en")}</a></p>
              <button type="button" aria-expanded={cameraOpen} onClick={() => setCameraOpen(!cameraOpen)}>{label("กล้องใกล้เคียง", "Nearby water cameras")}</button>
              {cameraOpen && (nearestCamera ? <div><p>{nearestCamera.distance.toFixed(1)} km · {label("ระยะตรงจากสถานี", "Straight-line distance from station")}</p>
                <Suspense fallback={label("กำลังเปิดกล้อง", "Loading camera")}><CameraWaterWatch cameras={[nearestCamera.camera]} compact /></Suspense></div>
                : <p>{cameras.fallbackTier === "loading" ? label("กำลังค้นหากล้อง", "Checking cameras") : label("ไม่มีกล้องน้ำที่ยืนยันได้ในระยะ 3 กม.", "No available camera listing within 3 km.")}</p>)}
            </>}
          </details>
        </>}
        {satelliteMode && <>
          <h2>{label("ภาพตรวจพบน้ำท่วมย้อนหลัง", "Satellite flood detections")}</h2>
          {activeHistory && !imageFailed ? <>
            <p className="history-time">{publishedAt(activeHistory.start)}{activeHistory.end !== activeHistory.start ? ` – ${publishedAt(activeHistory.end)}` : ""} ICT</p>
            {raster ? <>
              <p>{label("Sentinel-1 · Copernicus Global Flood Monitoring", "Sentinel-1 · Copernicus Global Flood Monitoring")}</p>
              {!mapUnavailable && imageState === "loading" && <p role="status">{label("กำลังโหลดภาพดาวเทียม", "Loading satellite imagery")}</p>}
              {imageState === "ready" && raster.floodPixels === 0 && <p role="status">{label("ไม่พบสัญญาณน้ำท่วมในพื้นที่ที่ตีความได้ของภาพนี้", "No flooding detected within this acquisition’s valid coverage.")}</p>}
              <p>{label("ภาพย้อนหลังที่ตรวจสอบแล้ว · มีข้อมูลใช้ได้เพียงบางส่วนของพื้นที่นำร่อง ตรวจเวลาภาพเทียบข้อมูลภาคสนาม", "Reviewed archive. Only part of the pilot has valid satellite coverage. Compare its acquisition time with field reports.")}</p>
              <details className="history-attribution">
                <summary>{label("ที่มาและวิธีอ่าน", "Source and coverage")}</summary>
                <p>{label("ตัดพื้นที่ที่ระบบตีความไม่ได้และแหล่งน้ำอ้างอิงออก · ภาพแสดงผลที่ 40 ม.", "Coverage excludes masked and reference-water pixels. Display grid 40 m.")}</p>
                <p>{label("จำนวนพิกเซลที่ตีความได้", "Valid analysis pixels")} {formatNumber(raster.validPixels)} · {label("ตรวจพบน้ำท่วม", "Detected flood pixels")} {formatNumber(raster.floodPixels)}</p>
                <p>Contains modified Copernicus Emergency Management Service information {activeHistory.start.slice(0, 4)}.</p>
                <a href={activeHistory.sourceUrl}>{label("ข้อมูลการถ่ายภาพ", "Acquisition metadata")}</a>
              </details>
            </> : <p>{label("แสดงผลเฉพาะบริเวณที่มีข้อมูลที่ใช้ได้", "Detection applies within the labelled coverage.")} <a href={activeHistory.sourceUrl}>GISTDA</a></p>}
          </> : <>
            <p role="status">{imageFailed
              ? label("โหลดภาพนี้ไม่ได้ · ยังสรุปพื้นที่น้ำท่วมไม่ได้", "This acquisition failed to load. Flood coverage is unknown.")
              : history.failed || history.data
                ? label("ยังไม่มีชั้นข้อมูลดาวเทียมและพื้นที่ท่วมซ้ำซากที่ตรวจสอบแล้ว", "Verified satellite and recurrence layers are unavailable.")
                : label("กำลังโหลดรายการภาพดาวเทียม", "Loading satellite acquisitions")}</p>
            {(history.failed || history.data && !activeHistory) && <button type="button" onClick={history.retry}>{label("ลองโหลดรายการภาพอีกครั้ง", "Retry satellite catalog")}</button>}
          </>}
          {(imageFailed || imageRetry > 0) && raster && !mapUnavailable && <button type="button" aria-disabled={imageState === "loading"}
            onClick={() => { if (imageState !== "loading") setImageRetry(count => count + 1); }}>
            {label("ลองโหลดภาพอีกครั้ง", "Retry acquisition")}
          </button>}
          <p className="flood-map-muted">{label("ชั้นข้อมูล GISTDA ยังไม่พร้อมใช้ใน NST", "GISTDA layers are unavailable in NST.")} <a href="https://disaster.gistda.or.th/services/open-api?type=flood">GISTDA</a></p>
        </>}
        {seasonalMode && <SeasonalHistory thai={thai} result={seasonal} total={hii.data.length} boundaryCount={tambons.data?.features.length ?? 0}
          failed={!!hii.error || hii.fallbackTier === "unavailable"} loaded={hii.data.length > 0}
          onRetry={hii.refetch} boundaryFailed={tambons.failed} onRetryBoundaries={tambons.retry} />}
        {mode === "history" && view === "survey" && <>
          <h2>{label("รอยคราบน้ำสำรวจ", "Surveyed high-water marks")}</h2>
          <p>{label("รอยคราบน้ำจากการสำรวจ HII ปี 2568 · พายุปาบึก 2562 และฤดูน้ำท่วมทั่วไป", "HII survey, 2025 · Pabuk 2019 and ordinary seasonal high-water marks")}</p>
          {marks.failed && <p role="status">{label("โหลดตำแหน่งรอยคราบน้ำไม่ได้", "High-water mark locations are unavailable.")}</p>}
          {marks.failed && <button type="button" onClick={marks.retry}>{label("ลองโหลดรอยคราบน้ำอีกครั้ง", "Retry survey marks")}</button>}
          <a href="https://nakhonsithammarat.thaiwater.net/flood-mark">{label("ดูรอยคราบน้ำและข้อมูลสำรวจ", "View flood-mark records")}</a>
        </>}
        {mode === "scenario" && <>
          <h2>{label("เปรียบเทียบระดับถนน", "Surveyed road elevations")}</h2>
          <label>{label("ระดับสมมติ", "Hypothetical level")} <strong>{(scenario / 100).toFixed(2)} m MSL</strong>
            <input type="range" min={80} max={300} step={1} value={scenario} aria-valuetext={(scenario / 100).toFixed(2) + " m MSL"} onChange={event => setScenario(Number(event.target.value))} />
          </label>
          <p aria-live="polite">{roads.data ? (thai ? `${formatNumber(below)} จาก ${formatNumber(roads.data.features.length)} จุดสำรวจต่ำกว่าระดับ` : `${formatNumber(below)} of ${formatNumber(roads.data.features.length)} survey points below the selected level`) :
            roads.failed ? label("โหลดข้อมูลสำรวจไม่ได้", "Road survey unavailable") : label("กำลังโหลดข้อมูลสำรวจ", "Loading survey points")}</p>
          {roads.failed && <button type="button" onClick={roads.retry}>{label("ลองโหลดข้อมูลสำรวจอีกครั้ง", "Retry road survey")}</button>}
          <p>{label("เทียบระดับสมมติกับผิวถนนที่สำรวจในพื้นที่ราบตะวันออก · ความลึกน้ำท่วม การไหล และการใช้เส้นทางยังยืนยันไม่ได้", "Survey covers eastern lowland roads. Static level comparison only. Inundation, flow and road access remain unverified.")}</p>
          {area !== "tha-dee" && <button type="button" onClick={() => setArea("tha-dee")}>{label("ไปยังพื้นที่สำรวจ", "Go to survey area")}</button>}
        </>}
        {terrain && <details onToggle={event => setProfileOpen(event.currentTarget.open)}>
          <summary>{label("แนวตัดระดับภูมิประเทศ", "Terrain cross-section")}</summary>
          {profile && <FloodProfile thai={thai} profile={profile} index={profileIndex} onIndex={setProfileIndex} />}
          {profileOpen && !profile && <p role="status">{profiles.failed ? label("ไม่มีข้อมูลแนวตัด", "Cross-section unavailable") : label("กำลังโหลดแนวตัด", "Loading cross-section")}</p>}
          {profileOpen && profiles.failed && <button type="button" onClick={profiles.retry}>{label("ลองโหลดแนวตัดอีกครั้ง", "Retry cross-section")}</button>}
        </details>}
      </section>
    </div>
  </main>;
}

function RiverReading({ row, thai }: { row: WaterGauge; thai: boolean }) {
  const lang = thai ? "th" : "en";
  const comparison = gaugeComparison(row, lang);
  return <>
    <p><strong>{bankReadingText(row.diffFromBank, lang)}</strong> · {gaugeTrend(row, lang)}</p>
    {comparison && <small>{comparison}</small>}
  </>;
}
