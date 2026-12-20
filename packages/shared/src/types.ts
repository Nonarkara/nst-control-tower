import type { Feature, FeatureCollection, Polygon, MultiPolygon } from "geojson";

export type Coordinates = [number, number];
export type LatLng = [number, number];

export type Locale = "en" | "th" | "zh";

export type FallbackTier =
  | "live"
  | "database"
  | "cache"
  | "scenario"
  | "reference"
  | "unavailable";

export interface SourceMeta {
  source: string;
  fetchedAt: string;
  ageMinutes: number;
  fallbackTier: FallbackTier;
  /**
   * Human-readable reason set when `fallbackTier` is "unavailable" or "scenario" —
   * surfaced by `/api/health/detailed` and shown inline in the SOURCES catalog so
   * operators can distinguish missing API keys from upstream outages.
   * Example: "Missing GEMINI_API_KEY env var — adapter disabled".
   */
  note?: string;
  /** Stations omitted from this snapshot (silent, stale or unplaceable); their conditions remain unknown. */
  excludedStationCount?: number;
}

export interface NormalizedFeed<T> {
  features: T[];
  meta: SourceMeta;
}

// ---- Incidents ----

export type IncidentCategory =
  | "traffic-accident"
  | "traffic-congestion"
  | "construction"
  | "flooding"
  | "waste"
  | "lighting"
  | "sidewalk"
  | "drainage"
  | "trees"
  | "other";

export type IncidentSeverity = "low" | "medium" | "high" | "critical";

export type IncidentStatus =
  | "received"
  | "assigned"
  | "in-progress"
  | "resolved";

export interface IncidentFeature {
  id: string;
  ticketNumber?: string;
  lat: number;
  lng: number;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description?: string;
  reportedAt: string;
  resolvedAt?: string;
  imageUrl?: string;
  /** Public URL of the original report, so an operator can click an incident
   *  and jump to where it was reported (e.g. the Traffy Fondue ticket page) to
   *  go fix it. Omitted when the source exposes no public permalink. */
  sourceUrl?: string;
  reporterPlatform: "traffy" | "city-reporter" | "itic" | "internal";
  zoneId?: string;
  raw?: Record<string, unknown>;
}

// ---- Environment ----

export interface AirQualityPoint {
  lat: number;
  lng: number;
  station: string;
  aqi: number | null;
  pm25: number | null;
  category: "good" | "moderate" | "unhealthy-sg" | "unhealthy" | "very-unhealthy" | "hazardous" | null;
  observedAt: string;
  source: string;
}

export interface WeatherSnapshot {
  tempC: number | null;
  feelsLikeC: number | null;
  humidity: number | null;
  windKmh: number | null;
  precipMm: number | null;
  condition: string;
  observedAt: string;
}

export interface PrecipNowcast {
  /** mm in the current 15-min interval (≈ rate at observation time). */
  nowMm: number;
  /** Cumulative mm forecast across the next 2 hours. */
  total2hMm: number;
  /** Max single-interval mm in the next 2 hours. */
  peakMm: number;
  /** ISO timestamp of the peak interval, or null if dry. */
  peakAt: string | null;
  /** ISO timestamp of the first interval with ≥ 0.5 mm, or null if none. */
  firstSignificantAt: string | null;
  /** Minutes from now to the first significant interval (multiple of 15), or null. */
  minutesToSignificant: number | null;
  /** Coarse bucket for UI colouring. */
  intensity: "dry" | "light" | "moderate" | "heavy";
  /** Per-15-min forecast points covering the next ~2 hours. */
  points: Array<{ at: string; mm: number; prob: number }>;
}

/** A PrecipNowcast for one upstream watershed zone — see WATERSHED_FORECAST_POINTS. */
export interface ZonePrecipNowcast extends PrecipNowcast {
  zoneKey: string;
}

/** One forecast day of WRF-ROMS 24-h rain, averaged over the NST windows
 *  (HII model, ~3 km grid, tiservice.hii.or.th/opendata/wrf-roms). */
export interface WrfRainDay {
  /** 1–3 = today-ish..+2 (the run's day1/day2/day3 file). */
  day: 1 | 2 | 3;
  /** Model run id, e.g. "2026-07-01_12UTC" — publication can lag by days;
   *  the UI derives and DISPLAYS the run's age from this so an old run is
   *  never mistaken for a fresh 3-day outlook. */
  runId: string;
  /** ISO date the 24-h total is valid for (run date + day − 1, UTC+7 framing). */
  validDate: string;
  /** Khao Luang–Tha Dee upstream catchment box. */
  catchmentMeanMm: number;
  catchmentMaxMm: number;
  /** City + coastal lowland box. */
  cityMeanMm: number;
  cityMaxMm: number;
}

/** Compact province sub-grid of one WRF-ROMS forecast day, for map rendering.
 *  Row-major from the NORTH-WEST corner (values[r*ncols+c]); cell centres at
 *  (lngMin + (c+0.5)·cellDeg, latMax − (r+0.5)·cellDeg). */
export interface WrfRainGrid {
  day: 1 | 2 | 3;
  validDate: string;
  lngMin: number;
  latMax: number;
  cellDeg: number;
  ncols: number;
  nrows: number;
  /** 24-h rain per cell (mm); −1 = model NODATA. */
  valuesMm: number[];
}

export interface AcademicPhase {
  /** ISO date when this phase starts. */
  start: string;
  /** ISO date when this phase ends. */
  end: string;
  /** Stable id — used by the UI for icon/colour mapping. */
  id:
    | "semester-1"
    | "semester-1-finals"
    | "semester-2"
    | "semester-2-finals"
    | "summer-term"
    | "break"
    | "freshy-week"
    | "graduation"
    | "holiday";
  /** Short human label, EN. */
  label: string;
  /** One-sentence description of operational impact ("expect higher campus traffic" etc.). */
  describe: string;
}

export interface AcademicSnapshot {
  current: AcademicPhase | null;
  next: AcademicPhase | null;
  /** Days from today (UTC) to `next.start`. Negative if `current` is the next event itself. */
  daysToNext: number | null;
  /** Convenience: campus operational tempo derived from current phase. */
  tempo: "low" | "normal" | "high" | "peak";
}

// ---- News / Vibes ----

export type IntelligenceKind =
  | "news"
  | "social"
  | "incident"
  | "weather"
  | "movement";

export interface IntelligenceItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  sourceUrl: string;
  publishedAt: string;
  tags: string[];
  score: number;
  kind: IntelligenceKind;
  imageUrl?: string;
  /** Geocoded latitude when a known place is mentioned in the story */
  lat: number | null;
  /** Geocoded longitude when a known place is mentioned in the story */
  lng: number | null;
  /** Name of the matched place (e.g. "Talat Chonburi") */
  placeName: string | null;
}

// ---- Deep South security (conflict incidents) ----

export type ConflictEventType =
  | "armed-clash"
  | "bombing-ied"
  | "shooting"
  | "arson"
  | "raid-arrest"
  | "abduction"
  | "remote-violence"
  | "other";

/**
 * A geocoded violent-conflict event in the Deep South. Sourced primarily from
 * ACLED (the machine-readable proxy for the Deep South Incident Database / DSW),
 * scoped to admin1 = Yala (+ Pattani / Narathiwat for regional context).
 */
export interface ConflictIncident {
  id: string;
  lat: number;
  lng: number;
  eventType: ConflictEventType;
  /** Free-text actors involved, as reported. */
  actors: string;
  fatalities: number;
  /** ISO date of the event. */
  date: string;
  province: "Yala" | "Pattani" | "Narathiwat" | "Songkhla" | string;
  district?: string;
  notes: string;
  source: string;
  sourceUrl?: string;
}

/** Martial-law / Emergency-Decree legal status banner (verify quarterly). */
export interface SecurityStatus {
  martialLaw: boolean;
  emergencyDecree: boolean;
  /** Human label, e.g. "Martial Law + Emergency Decree active in most districts". */
  label: string;
  /** ISO date this status was last verified against the Royal Gazette / press. */
  verifiedAt: string;
  note: string;
}

// ---- Flood / hydrology ----

/** River / canal gauge reading for flood monitoring (Pattani River etc.). */
export interface FloodGauge {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Water level in metres above datum, or null if unavailable. */
  levelM: number | null;
  /** Bank-full / warning threshold in metres, if known. */
  warningM: number | null;
  status: "normal" | "watch" | "warning" | "flood" | "unknown";
  observedAt: string;
  source: string;
  /**
   * Current modelled river DISCHARGE in m³/s (cubic metres per second).
   * Present only on the GloFAS fallback feed — it is a flow rate, NOT a water
   * level, and it is a daily model value rather than a telemetry reading.
   */
  dischargeCms?: number;
  /**
   * Highest discharge the model forecasts over the next 7 days, same units.
   * The single most useful number in a flood week: the river is usually about to
   * get worse, and a reader looking only at the current value will not know it.
   */
  forecastPeakCms?: number;
  /** True when this record is a model proxy rather than a real station. */
  modelled?: boolean;
}

/** Dam / reservoir status (Bang Lang Dam sits upstream of Yala city). */
export interface DamStatus {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** Current storage as % of capacity, or null. */
  storagePct: number | null;
  /** Outflow (m³/s) if reported — rising outflow precedes downstream flooding. */
  outflowCms: number | null;
  status: "low" | "normal" | "high" | "spilling" | "unknown";
  observedAt: string;
  source: string;
}

/**
 * Real telemetry gauge from HII ThaiWater (api-v3.thaiwater.net).
 * 26 stations in NST province, updating every ~10 minutes.
 * situation_level: 1=drought, 2=low, 3=normal, 4=high, 5=overbank/flood
 */
export interface WaterGauge {
  id: string;
  name: string;
  lat: number;
  lng: number;
  levelMsl: number | null;
  levelPrev: number | null;
  warningMsl: number | null;
  criticalMsl: number | null;
  /** Metres above bank (positive = overbank/flooding) or below bank (negative = freeboard). */
  diffFromBank: number | null;
  /**
   * 1=critical drought · 2=low · 3=normal · 4=high · 5=overbank/flood
   *
   * NULL when HII reports no situation level. This is NOT rare: 1 of 23 NST
   * stations (โรงเรียนวัดโคกโพธิ์สถิตย์, Lan Saka) returned no value on
   * 2026-10-12. It used to default to 3 = "normal", which is HII's official
   * word for "this channel is fine" — inventing it could show a bank-full
   * river as calm. A missing official reading is not a reading.
   */
  situationLevel: 1 | 2 | 3 | 4 | 5 | null;
  trend: "rising" | "falling" | "stable" | "unknown";
  /** Start of a comparison between two observations from the same source. */
  trendComparedAt?: string | null;
  /** Original source value, with its native unit. The comparison window may be unknown. */
  reportedTrend?: { value: number; unit: "m" | "m/h" } | null;
  riverName: string;
  amphoe: string;
  observedAt: string;
  isKeyStation: boolean;
  /** RID station code, e.g. "X.203" — stable across feeds, used by the water-balance basin config. */
  stationCode: string | null;
  /** Bank crest level (m MSL) — min_bank from HII; level above this = overbank. */
  bankMsl: number | null;
  /** Channel fullness % (HII storage_percent — water level relative to bank datum). Can exceed 100. */
  fullnessPct: number | null;
  /** Live discharge (m³/s) where the station rates flow. */
  dischargeCms: number | null;
  /** Rated max channel discharge (m³/s) — the conveyance capacity of this reach. */
  qmaxCms: number | null;
}

/** 24h/1h rainfall telemetry from HII ThaiWater (130 stations in NST province). */
export interface RainfallStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  rain1h: number | null;
  rain24h: number | null;
  amphoe: string;
  observedAt: string;
}

/**
 * DWR Early Warning System station (ews.dwr.go.th) — community flash-flood
 * & landslide telemetry, concentrated in upland/headwater areas. Carries an
 * official 0-3 alert status and soil-moisture (a flash-flood precursor the
 * gauge networks lack).
 */
export interface EwsStation {
  id: string;            // station code, e.g. "STN0079"
  name: string;
  lat: number;
  lng: number;
  /** RF = rainfall/soil station, WL = water-level station. The upstream sends
   *  the type in lower case ("wl"); the adapter folds case and trims. */
  type: "rain" | "water" | "unknown";
  tambon: string;
  amphoe: string;
  basin: string;
  /** 0 = normal · 1 = watch (เฝ้าระวัง) · 2 = prepare (เตรียมพร้อม) · 3 = critical (วิกฤติ). */
  status: 0 | 1 | 2 | 3;
  /** False when the upstream status was absent or outside its documented values. */
  statusKnown?: boolean;
  /** Current rainfall (mm). */
  rain: number | null;
  /** Rainfall last 12 hours (mm). */
  rain12h: number | null;
  /** Rainfall since 07:00 today (mm). */
  rain07h: number | null;
  /** Water level (m), or null for rainfall-only stations. */
  waterLevel: number | null;
  /** Soil moisture (%) — saturation primes flash floods. */
  soilMoisture: number | null;
  /** Soil moisture at 07:00 today (%), for trend. */
  soil07h: number | null;
  /** DWR's own alert level for this station (m) — the level at which the
   *  authority raises its alert. Null when the upstream has none configured
   *  (it sends 0, which is not a level). The upstream's `alert_min` is the
   *  constant 55 on every water-level station and is not a per-station
   *  threshold, so it is not carried. */
  alertMax: number | null;
  /** Warning text (null if none). */
  warn: string | null;
  /** ISO time of the station's last report (parsed from DWR's Thai BE string). */
  observedAt: string;
  /** Last report older than 6 h (or unparseable) — not current evidence;
   *  several NST stations stopped reporting months ago. */
  stale: boolean;
}

/** Reservoir snapshot from RID (Royal Irrigation Department) public API. */
export interface RidReservoir {
  id: string;
  name: string;
  storageMcm: number | null;
  volumeMcm: number | null;
  storagePct: number | null;
  inflowMcm: number | null;
  outflowMcm: number | null;
  observedAt: string;
}

// ---- Basin water balance (mass-balance flood ledger) ----

export type BasinId = "city_tha_dee" | "pak_phanang" | "klai_north" | "northwest_tapi";

/** How stressed a basin is: modelled inflow vs. drainage + reservoir absorption. */
export type BasinStressBand = "ok" | "tight" | "overflow" | "unknown";

export type BasinWetness = "dry" | "moist" | "wet" | "saturated" | "unknown";

/** One forecast horizon of the ledger. Volumes in m³; lo/hi span the runoff-coefficient range. */
export interface BasinHorizonLedger {
  horizonH: 24 | 48 | 72;
  /** Basin-mean observed 24h rain (telemetry) counted into the first horizon. */
  rainObservedMm: number;
  /** Basin-mean forecast rain within this horizon (WRF-ROMS window mean). */
  rainForecastMm: number;
  inflowM3Lo: number;
  inflowM3Hi: number;
  /** qmax × horizon × tideFactor. Null when the outlet capacity is unpublished. */
  conveyanceM3: number | null;
  /** Σ known reservoir free volume (capacity − stored), m³. Unknown storage counts 0 (safe). */
  reservoirHeadroomM3: number;
  stressLo: number | null;
  stressHi: number | null;
  band: BasinStressBand;
}

/** Live capacity snapshot of one gauge that feeds a basin's ledger. */
export interface BasinGaugeSnapshot {
  id: string;
  code: string | null;
  name: string;
  levelMsl: number | null;
  bankMsl: number | null;
  /** bank − level (m); negative = already overbank. */
  freeboardM: number | null;
  fullnessPct: number | null;
  dischargeCms: number | null;
  qmaxCms: number | null;
  /** Null when HII reports no situation level — see WaterGauge.situationLevel. */
  situationLevel: 1 | 2 | 3 | 4 | 5 | null;
  /** Observed rise rate (m/h) from recent samples; null until history warms up. */
  riseMPerH: number | null;
  /** freeboard ÷ rise (h); null if not rising or unknown. */
  etaOvertopH: number | null;
}

export interface BasinReservoirHeadroom {
  id: string;
  name: string;
  capacityMcm: number | null;
  storedMcm: number | null;
  /** capacity − stored; null when storage unreported (then counted as 0 absorb). */
  headroomMcm: number | null;
}

/**
 * Water ledger for one basin: modelled inflow volume vs. what the system can
 * pass (channel conveyance × tide gating) plus what it can hold (reservoir
 * headroom). First-order mass balance — MODELLED, not a hydraulic simulation.
 */
export interface BasinWaterBalance {
  basinId: BasinId;
  nameTh: string;
  nameEn: string;
  areaKm2: number;
  /** Where areaKm2 comes from and how uncertain it is. */
  areaProvenance: string;
  /** Wetness-adjusted runoff coefficient range actually used. */
  runoffCLo: number;
  runoffCHi: number;
  wetness: BasinWetness;
  /** Basin-mean EWS soil moisture % backing the wetness call (null = no station). */
  soilMoisturePct: number | null;
  tidal: boolean;
  /** 0.5–1.0 drainage efficiency from tide phase; null = not tidal or no tide data. */
  tideFactor: number | null;
  horizons: BasinHorizonLedger[];
  gauges: BasinGaugeSnapshot[];
  /** Station whose qmax is the basin's outlet bottleneck, e.g. "X.203". */
  chokeStationCode: string | null;
  /** Live discharge ÷ qmax at the choke (%); null when either is unknown. */
  chokeUtilizationPct: number | null;
  /** Soonest gauge overtop ETA in the basin (h). */
  worstEtaOvertopH: number | null;
  /** City basin only: first-order ponding level (m MSL) for the street-flood sim. */
  suggestedScenarioM: number | null;
  hasReservoir: boolean;
  reservoirs: BasinReservoirHeadroom[];
  verdictTh: string;
  verdictEn: string;
  /** Every modelling assumption that shaped this ledger, for the UI footer. */
  assumptions: string[];
}

// ---- NST Flood Risk Villages ----

/**
 * Nakhon Si Thammarat province flood risk village-level records from
 * data.go.th CKAN (พื้นที่เสี่ยงอุทกภัย — Nakhon Si Thammarat Province dataset).
 * Resource: 13809f57-218d-4eb8-bbf0-03db21b4de8d
 */
export interface FloodRiskVillage {
  year: number;
  month: string;
  riskLevel: "สูง" | "ปานกลาง" | "ต่ำ" | "ไม่มีความเสี่ยง" | "";
  province: string;
  district: string;
  subdistrict: string;
  villageNumber: number;
  standingWater: boolean;
  riverOverflow: boolean;
  flashFlood: boolean;
  /** Approximate centroid lat for district (for map display) */
  lat?: number;
  /** Approximate centroid lng for district */
  lng?: number;
}

export interface FloodRiskVillageFeed extends NormalizedFeed<FloodRiskVillage> {}

// ---- Flights FIDS ----

/** Arrival or departure entry from AirLabs /schedules for NST airport. */
export interface FlightFids {
  flightNumber: string;
  airlineIata: string;
  airlineName: string;
  otherIata: string;
  otherName: string;
  direction: "arrival" | "departure";
  scheduledTime: string;
  estimatedTime: string | null;
  actualTime: string | null;
  delayMinutes: number | null;
  status: "scheduled" | "active" | "landed" | "cancelled" | "unknown";
  terminal: string | null;
  gate: string | null;
  baggage: string | null;
  durationMin: number | null;
}

// ---- Campus GeoJSON ----

export interface CampusZoneProperties {
  zoneId: string;
  name: { en: string; th: string; zh: string };
  zoneType:
    | "academic"
    | "residential"
    | "athletic"
    | "park"
    | "commercial"
    | "service"
    | "perimeter";
  color?: string;
  height?: number | null;
}

export type CampusZoneFeature = Feature<Polygon | MultiPolygon, CampusZoneProperties>;
export type CampusZoneCollection = FeatureCollection<Polygon | MultiPolygon, CampusZoneProperties>;

// ---- Executive / Strategic ----

export interface RankingEntry {
  system: "qs-world" | "qs-asia" | "the-world" | "the-asia";
  label: string;
  rank: number;
  total: number;
  year: number;
  previousRank: number;
  trend: "up" | "down" | "stable";
}

export interface EnrollmentSnapshot {
  total: number;
  undergraduate: number;
  graduate: number;
  international: number;
  internationalPct: number;
  faculties: number;
  studentFacultyRatio: string;
}

export interface ResearchSnapshot {
  publications2024: number;
  citations2024: number;
  hIndex: number;
  topFields: string[];
  researchFundingMThb: number | null;
  patentsFiled: number;
}

export interface FinancialSnapshot {
  annualBudgetBThb: number | null;
  researchGrantsMThb: number | null;
  endowmentBThb: number | null;
  note: string;
}

export interface StrategicInitiative {
  id: string;
  name: string;
  status: "on-track" | "at-risk" | "delayed" | "completed";
  progressPct: number;
  owner: string;
  deadline: string;
  describe: string;
}

export interface PeerSnapshot {
  name: string;
  country: string;
  qsWorldRank: number;
  theWorldRank: number;
  studentsTotal: number;
  internationalPct: number;
  researchOutput: string;
}

export interface StrategicAlert {
  id: string;
  level: "info" | "watch" | "warning" | "critical";
  category: "environment" | "safety" | "reputation" | "operations" | "finance";
  title: string;
  message: string;
  issuedAt: string;
  source: string;
  actionRequired?: string;
}

export interface ExecutiveSnapshot {
  rankings: RankingEntry[];
  enrollment: EnrollmentSnapshot;
  research: ResearchSnapshot;
  finance: FinancialSnapshot;
  initiatives: StrategicInitiative[];
  peers: PeerSnapshot[];
  alerts: StrategicAlert[];
  updatedAt: string;
}

// ── Global markets — FMP (live ticks) + FRED (macro series) ─────────
export interface MarketTick {
  symbol: string;
  name: string;
  group: "index" | "forex" | "commodity" | "macro";
  value: number | null;
  changePct: number | null;
  asOf: string;
}

export interface MarketSnapshot {
  ticks: MarketTick[];
  thb: { vs: "USD" | "EUR" | "JPY" | "CNY"; rate: number | null }[];
}

// ── Digital Twin ────────────────────────────────────────────────────

export type TwinKind =
  | "building"
  | "sensor"
  | "road"
  | "reservoir"
  | "vessel"
  | "zone"
  | "poi"
  | "bridge"
  | "ferry"
  | "port";

export type TwinRelationPredicate =
  | "contains"
  | "monitors"
  | "adjacent_to"
  | "connected_to"
  | "serves"
  | "located_in"
  | "part_of";

export interface TwinObject {
  id: string;
  kind: TwinKind;
  name: string;
  nameTh?: string;
  nameEn?: string;
  lat: number;
  lng: number;
  geom?: unknown;
  properties: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface TwinRelation {
  id: string;
  subjectId: string;
  predicate: TwinRelationPredicate;
  objectId: string;
  properties?: Record<string, unknown>;
  createdAt: string;
}

export interface TwinStatePoint {
  time: string;
  objectId: string;
  metric: string;
  value: number;
  source: string;
  properties?: Record<string, unknown>;
}

export type AdapterStatus = "healthy" | "degraded" | "down" | "unknown";

export interface AdapterHealth {
  name: string;
  status: AdapterStatus;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  totalCalls: number;
  totalErrors: number;
  ageMinutes: number | null;
}

// ── GISTDA (Thailand Geo-Informatics & Space Technology) ────────────

export interface GistdaPoi {
  id: number;
  name: string;
  nameEn: string;
  category:
    | "government"
    | "school"
    | "temple"
    | "hospital"
    | "hotel"
    | "bank"
    | "restaurant"
    | "shopping"
    | "transport"
    | "sport"
    | "agency"
    | "other";
  subcat: number;
  road: string;
  roadEn: string;
  lat: number;
  lng: number;
  disabled: string;
}

export interface GistdaSolarBuilding {
  id: number;
  height: number;
  area: number;
  solarIrr: number; // kWh/m² monthly
  roofType: string;
  buildType: string;
  month: string;
  monthNum: number;
  lat: number;
  lng: number;
}

export interface GistdaLandUse {
  id: number;
  code: string;
  name: string;
  nameEn: string;
  area: number;
  lat: number;
  lng: number;
}

/**
 * Satellite-derived climate readings at Chonburi centroid.
 * Source: NASA POWER API (MERRA-2 reanalysis + satellite obs), ~3-day latency.
 * No API key required.
 */
export interface NasaEarthReadings {
  tempC: number | null;
  precipMmDay: number | null;
  solarMJm2: number | null;
  solarKWhm2: number | null;    // solarMJm2 / 3.6
  clearnessIndex: number | null; // ALLSKY_KT 0–1
  dataDate: string;              // YYYYMMDD
  source: "nasa-power-merra2";
}

// ── Earthquakes (USGS FDSN) ──────────────────────────────────────────────────

/**
 * A recent earthquake near the region of interest.
 * Source: USGS Earthquake Hazards FDSN event service (GeoJSON), no API key.
 * Real-time; typical publication latency is minutes.
 */
export interface EarthquakeEvent {
  id: string;
  magnitude: number | null;
  place: string;          // USGS human-readable locality, e.g. "112 km W of Bang Sak, Thailand"
  time: string;           // ISO 8601
  depthKm: number | null;
  lat: number;
  lng: number;
  distanceKm: number;     // great-circle distance from the city centroid
  tsunamiFlag: boolean;   // USGS tsunami:1 — an alert was issued, not a prediction
  url: string;            // event page on earthquake.usgs.gov
  source: "usgs-fdsn";
}

// ── Isochrone (Geoapify) ─────────────────────────────────────────────────────

export type IsochroneMode = "walk" | "bicycle" | "drive" | "approximated_transit";

export interface IsochroneResult {
  lng: number;
  lat: number;
  minutes: number;
  mode: IsochroneMode;
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
  areaKm2: number | null;
}

// ── CV / CCTV detection events ───────────────────────────────────────────────

export interface CvBoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CvDetection {
  class: string;
  confidence: number;
  bbox?: CvBoundingBox;
}

export interface CvDetectionEvent {
  cameraId: string;
  timestamp: string;
  detections: CvDetection[];
  snapshotUrl?: string;
  model?: string;
  counts: Record<string, number>;
}

/** Facebook page post — mirrors the API adapter's FacebookPost interface. */
export interface FacebookPost {
  id: string;
  message: string;
  permalink: string;
  createdAt: string;
  image?: string;
  reactions?: number;
  comments?: number;
  shares?: number;
}

// ── National Waterways ─────────────────────────────────────────────────────────
// Flat shape as actually produced by apps/api/src/adapters/waterways.ts (OSM
// Overpass rivers/canals/streams). Wrapped in the standard NormalizedFeed<T>
// envelope like every other feed — there is no separate envelope type.

export interface WaterwayFeature {
  id: string;
  osmId: number;
  name: string;
  nameTh: string | null;
  waterwayType: string;
  lat: number;
  lng: number;
  coordinates: Array<[number, number]>; // [lng, lat] pairs, ordered for a PathLayer
}

// ── Historical Rainfall ─────────────────────────────────────────────────────────

export interface AnnualRainfallSummary {
  year: number;
  totalMm: number;
  maxDailyMm: number | null;
  heavyRainDays: number; // days ≥ 35 mm
  veryHeavyRainDays: number; // days ≥ 70 mm
  months: number[]; // monthly totals Jan–Dec
}

export interface MonthlyRainfallNormals {
  month: number; // 1–12
  avgMm: number | null;
  maxMm: number | null;
  yearOfMax: number | null;
  recordMaxDailyMm: number | null;
}

export interface HistoricalRainfallRecord {
  lat: number;
  lng: number;
  locationLabel: string;
  periodYears: number;
  startYear: number;
  endYear: number;
  annualSummaries: AnnualRainfallSummary[];
  monthlyNormals: MonthlyRainfallNormals[];
  overallMaxDailyMm: number | null;
  overallMaxDailyDate: string | null;
  overallMaxDailyStation: string;
  wetSeasonAvgMm: number | null; // May–Oct
  drySeasonAvgMm: number | null; // Nov–Apr
}

// ── National Flood-Prone Areas ─────────────────────────────────────────────────

export interface FloodProneRecord {
  _id: number;
  lat: number;
  lng: number;
  province: string;
  district: string;
  subdistrict: string;
  riskLevel: number;   // 1=high 2=medium 3=low (inverse)
  riskLabel: string;   // "ความเสี่ยงสูง" | "ความเสี่ยงปานกลาง" | "ความเสี่ยงต่ำ"
  hazardType: string;
  centroid: [number, number];
}

export interface HiiTambonRisk {
  geocode: number;
  month: number;
  tambonT: string;
  tambonE: string;
  amphoeCode: number;
  amphoeT: string;
  amphoeE: string;
  provCode: number;
  provT: string;
  provE: string;
  count17yr: number;
  criteria: string;
  risk: string;
  riskLevel: number; // 1=high 2=medium 3=low
  centroid: [number, number];
}

export interface FloodProneAreaSummary {
  source: "data.go.th";
  fetchedAt: string;
  totalRecords: number;
  byRiskLevel: Record<string, number>;
  byProvince: Record<string, number>;
  records: FloodProneRecord[];
}

export interface HiiRiskSummary {
  source: "hii-17yr-risk";
  fetchedAt: string;
  totalTambonRecords: number;
  byRisk: Record<string, number>;
  byProvince: Record<string, number>;
  highRiskTambons: HiiTambonRisk[];
  records: HiiTambonRisk[];
}

export interface NationalFloodProneFeed {
  floodProne: FloodProneAreaSummary;
  hiiRisk: HiiRiskSummary;
  meta: SourceMeta;
}

// ── UNOSAT 2021 Population Exposure ──────────────────────────────────────────

export interface UnositTambonExposure {
  geocode: number;
  tambonT: string;
  tambonE: string;
  amphoeT: string;
  amphoeE: string;
  provCode: number;
  provT: string;
  provE: string;
  populationExposed: number;
  floodedAreaKm2: number | null;
  householdsAffected: number;
  severity: "extreme" | "high" | "medium" | "low";
  analysisDate: string;
  centroid: [number, number];
  sources: string[];
}

export interface UnositProvincialSummary {
  provCode: number;
  provT: string;
  provE: string;
  totalPopExposed: number;
  totalFloodedKm2: number | null;
  totalHouseholds: number;
  tambonCount: number;
  severityScore: number;
  satelliteDate: string;
}

export interface UnositNationalSummary {
  totalPopExposed: number;
  totalFloodedKm2: number | null;
  totalHouseholds: number;
  provincesCovered: number;
  eventStartDate: string;
  eventEndDate: string;
  satelliteSource: string;
  topProvinces: UnositProvincialSummary[];
  tambonRecords: UnositTambonExposure[];
}

export interface UnositRecord {
  national: UnositNationalSummary;
  provincialSummaries: UnositProvincialSummary[];
  tambonRecords: UnositTambonExposure[];
}

// ---- Flooddash southern analytics (ported from ~/Flooddash) ----

/** Province watch band — heuristic from live water + rain + forecast, not a prediction. */
export type FloodWatchBand = "normal" | "watch" | "elevated" | "high";

/** Per-province watch score from Flooddash risk engine (water 50% · rain 30% · forecast 20%). */
export interface ProvinceWatchScore {
  provinceCode: string;
  provinceTh: string;
  provinceEn: string;
  score: number;
  band: FloodWatchBand;
  waterScore: number;
  rainScore: number;
  forecastScore: number;
  stationsL4: number;
  stationsL5: number;
  maxRain24h: number | null;
  maxRainStation: string | null;
  fc48h: number | null;
  lat: number;
  lng: number;
  topWaterStations: Array<{ name: string; level: number }>;
}

export interface SouthernRiskSummary {
  regionalBand: FloodWatchBand | "unknown";
  bandCounts: Record<FloodWatchBand, number>;
  bySituationLevel: Record<string, number>;
  worstRain: { provinceTh: string; mm: number } | null;
  methodEn: string;
  methodTh: string;
}

export interface SouthernFloodRiskFeed {
  summary: SouthernRiskSummary;
  provinces: ProvinceWatchScore[];
}

export type RiverDischargeBand = "normal" | "watch" | "warning" | "emergency" | "unknown";

/** GloFAS river reach with live discharge — southern basins + NST Tha Dee / Pak Phanang. */
export interface SouthernRiverReach {
  id: string;
  nameTh: string;
  nameEn: string;
  basinTh: string;
  basinEn: string;
  lat: number;
  lng: number;
  discharge: number | null;
  forecastPeak: number | null;
  forecastPeakDay: number | null;
  band: RiverDischargeBand;
  peakBand: RiverDischargeBand;
  trend: "rising" | "falling" | "stable" | "unknown";
  thresholds: { watch: number; warning: number; emergency: number };
  noteTh: string;
  noteEn: string;
  observedAt: string | null;
}

export interface SouthernRiverLink {
  fromId: string;
  toId: string;
  lagDays: number;
  path: [number, number][];
}

export interface SouthernRiverCascadeFeed {
  reaches: SouthernRiverReach[];
  links: SouthernRiverLink[];
  methodEn: string;
  methodTh: string;
}

// ── Tourism (data.go.th CKAN · นักท่องเที่ยวจังหวัดนครศรีธรรมราช) ─────────────────

/**
 * Annual visitor totals for Nakhon Si Thammarat province from the
 * สำนักงานการท่องเที่ยวและกีฬาจังหวัด (สทกจ.) dataset on data.go.th.
 * No transport-mode breakdown — just year BE + total headcount.
 */
export interface TourismYearRecord {
  yearBE: number;
  /** Visitor count */
  visitors: number;
  unit: string;
  source: string;
  /** Visitor count in millions */
  visitorsMillions: number;
}

// ---- Road Restoration / Damage Hotspots ----

/** A single road-restoration budget record from the DPM datastore (data.go.th). */
export interface RoadRestorationRecord {
  year: number;
  province: string;
  district: string;
  roadCategory: string;
  routeNumber: string;
  segmentName: string;
  budgetBaht: number;
  unit: string;
  source: string;
}

/** District-level aggregation of road restoration spending for hotspot analysis. */
export interface DamageHotspotSummary {
  district: string;
  totalBudgetBaht: number;
  recordCount: number;
  latestYear: number;
}

// ---- GISTDA water (gistdaportal ArcGIS FeatureServers, token-free reads) ----

/** A physical water-level post — เสาระดับ (painted staff gauge) or a small
 *  telemetry unit — from GISTDA `Hosted/สถานีวัดระดับน้ำ`. Static reference
 *  (uploaded 2021); the municipal WL cameras point at these posts. */
export interface GistdaLevelPost {
  id: string;
  name: string;
  /** Waterway the post stands in, e.g. คลองท่าดี. */
  river: string;
  kind: "post" | "telemetry";
  /** Highest level recorded on the post (m), null/0 = not recorded. */
  vMaxM: number | null;
  amphoe: string;
  province: string;
  lat: number;
  lng: number;
}

/** Latest reading per station from GISTDA `Hosted/GISTDA_FLOOD` — a national
 *  water-level aggregation with bank level + GISTDA's own alert class. A
 *  periodically re-uploaded snapshot, NOT a live feed (observations lag the
 *  clock by weeks); useful as an independent cross-check of the HII ThaiWater
 *  gauges and for its แจ้งเตือน / อันตราย vocabulary. */
export interface GistdaFloodStation {
  stationCode: string;
  name: string;
  amphoe: string;
  tambon: string;
  basin: string | null;
  levelM: number | null;
  bankM: number | null;
  groundM: number | null;
  /** GISTDA `percentage` — level relative to bank (can exceed 100). */
  fullnessPct: number | null;
  dischargeCms: number | null;
  classify: "normal" | "alert" | "danger" | "unknown";
  classifyTh: string | null;
  observedAt: string | null;
  lat: number;
  lng: number;
}

/** Tambon-level flooded area from GISTDA `Hosted/3dayflood` — a SAR-derived
 *  extent snapshot of the Nov 2025 southern flood (item created 2025-11-25).
 *  Reference tier: "which tambons flooded last time", not live water. */
export interface GistdaFloodExtentTambon {
  tambonCode: string;
  tambon: string;
  amphoe: string;
  province: string;
  floodAreaRai: number | null;
  floodAreaSqm: number | null;
  houses: number | null;
  lat: number;
  lng: number;
  /** Outer rings, [lng, lat], simplified upstream (maxAllowableOffset). */
  rings: [number, number][][];
}
