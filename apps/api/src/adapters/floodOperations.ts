import { ageOperationalFeed } from "../lib/operationalFeed.js";
import { FLOOD_BRIEFING_BUDGET, verifiedBank, isCurrentObservation, hasRainReading, hasRiverReading,
  type BriefingCoverage, type FloodOperations, type NormalizedFeed, type RainWindPoint, type RainfallStation, type WaterGauge } from "@nst/shared";
import { cachedWithStale, finishBackgroundWork } from "../lib/cache.js";
import { fetchJsonOrThrow } from "./common.js";
import { fetchRainfall, fetchWaterGauges } from "./thaiwater.js";
import { fetchNstCctv } from "./cctvNst.js";
import { fetchFloodContext } from "./floodContext.js";

export const RAIN_TRANSECT = [
  { key: "ridge", nameTh: "เขาหลวง–ต้นน้ำท่าดี", lat: 8.52, lng: 99.77 },
  { key: "lan-saka", nameTh: "ลานสกา–คีรีวง", lat: 8.43, lng: 99.81 },
  { key: "city", nameTh: "ตัวเมืองนครศรีธรรมราช", lat: 8.43, lng: 99.96 },
  { key: "coast", nameTh: "ปากนคร–ทางออกทะเล", lat: 8.44, lng: 100.03 },
  { key: "pak-phanang", nameTh: "ลุ่มน้ำปากพนัง (แยกลุ่มน้ำ)", lat: 8.25, lng: 100.12 },
  { key: "klai", nameTh: "คลองกลาย–นบพิตำ (แยกลุ่มน้ำ)", lat: 8.72, lng: 99.82 },
];
interface HourlyWeather {
  hourly?: { time?: number[]; precipitation?: (number | null)[]; wind_speed_10m?: (number | null)[]; wind_direction_10m?: (number | null)[] };
}
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Keep optional model retries or a stuck shared upstream request from blocking
 * the whole watch page beyond the browser's 25-second cold-request budget. */
export async function withinOperationsDeadline<T>(work: Promise<T>, timeoutMs = 18_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Operational source deadline exceeded")), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}

/** Unix timestamps avoid mixing Thai wall time with Worker UTC. Only complete
 * future hours are summed. Missing values never become zero rain. */
export function summarizeRainWind(raw: HourlyWeather, now: number): Omit<RainWindPoint, "key" | "nameTh" | "lat" | "lng"> {
  const h = raw.hourly;
  const hourSeconds = 3600;
  const windowStart = Math.ceil(now / (hourSeconds * 1000)) * hourSeconds;
  // Open-Meteo timestamps the preceding hour's precipitation sum at its end.
  const firstHour = windowStart + hourSeconds;
  const byTime = new Map<number, number | null>();
  (h?.time ?? []).forEach((stamp, index) => {
    if (!Number.isInteger(stamp) || stamp < firstHour || stamp >= firstHour + 24 * hourSeconds || stamp % hourSeconds !== 0) return;
    // Duplicate times make the slot ambiguous, even when both rows agree.
    byTime.set(stamp, byTime.has(stamp) ? null : index);
  });
  const slots = Array.from({ length: 24 }, (_, slot) => {
    const stamp = firstHour + slot * hourSeconds;
    const index = byTime.get(stamp);
    if (index == null) return null;
    const rain = h?.precipitation?.[index];
    const direction = h?.wind_direction_10m?.[index];
    const speed = h?.wind_speed_10m?.[index];
    return {
      at: new Date(stamp * 1000).toISOString(),
      rainMm: finite(rain) && rain >= 0 ? rain : null,
      windFromDeg: finite(direction) && direction >= 0 && direction <= 360 ? direction : null,
      windKmh: finite(speed) && speed >= 0 ? speed : null,
    };
  });
  const hours = slots.filter(hour => hour != null);
  const sum = (n: number) => {
    let total = 0;
    for (const hour of slots.slice(0, n)) {
      if (hour?.rainMm == null) return null;
      total += hour.rainMm;
    }
    return Math.round(total * 10) / 10;
  };
  const peak = hours.filter(p => p.rainMm != null).sort((a, b) => b.rainMm! - a.rainMm!)[0];
  return { hours, rainWindowStartsAt: new Date(windowStart * 1000).toISOString(), rain6hMm: sum(6), rain12hMm: sum(12), rain24hMm: sum(24), peakHourMm: peak?.rainMm ?? null, peakAt: peak?.at ?? null, windFromDeg: slots[0]?.windFromDeg ?? null, windKmh: slots[0]?.windKmh ?? null };
}

export async function fetchFloodWeather(): Promise<{ points: RainWindPoint[]; fetchedAt: string }> {
  return cachedWithStale("flood-ops-hourly-weather", 600, async () => {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${RAIN_TRANSECT.map(p => p.lat).join(",")}&longitude=${RAIN_TRANSECT.map(p => p.lng).join(",")}&hourly=precipitation,wind_speed_10m,wind_direction_10m&forecast_days=3&timeformat=unixtime&timezone=UTC`;
    const result = await fetchJsonOrThrow<HourlyWeather[]>(url, undefined, 12_000);
    if (!Array.isArray(result) || result.length !== RAIN_TRANSECT.length) throw new Error("Incomplete forecast transect");
    const now = Date.now();
    return { points: result.map((r, i) => ({ ...RAIN_TRANSECT[i], ...summarizeRainWind(r, now) })), fetchedAt: new Date(now).toISOString() };
  }, 1800, true);
}
async function fetchTide(): Promise<FloodOperations["tide"]> {
  return cachedWithStale("flood-ops-tide", 900, async () => {
    const r = await fetchJsonOrThrow<{ hourly?: { time?: number[]; sea_level_height_msl?: (number | null)[] } }>("https://marine-api.open-meteo.com/v1/marine?latitude=8.45&longitude=100.2&hourly=sea_level_height_msl&forecast_days=3&timeformat=unixtime&timezone=UTC", undefined, 12_000);
    const now = Date.now();
    const hours = (r.hourly?.time ?? []).flatMap((t, i) => {
      const v = r.hourly?.sea_level_height_msl?.[i];
      return t * 1000 >= now && t * 1000 < now + 12 * 3600_000 && finite(v) ? [{ at: new Date(t * 1000).toISOString(), mslM: v }] : [];
    });
    if (hours.length < 10) return null;
    const peak = [...hours].sort((a, b) => b.mslM - a.mslM)[0];
    return { hours, peakAt: peak.at, peakMslM: peak.mslM };
  }, 1800, true);
}

async function readObservation<T>(load: () => Promise<NormalizedFeed<T>>, source: string): Promise<NormalizedFeed<T>> {
  const work = Promise.resolve().then(load);
  try {
    const result = await withinOperationsDeadline(work, FLOOD_BRIEFING_BUDGET.observationsMs);
    if (!Array.isArray(result?.features) || !result.meta) throw new Error("Invalid observation feed");
    return result;
  } catch (error) {
    // A cold relay can complete after the page budget. Let it warm the shared cache.
    await finishBackgroundWork(work.catch(() => {}), false);
    return { features: [], meta: { source, fetchedAt: new Date().toISOString(), ageMinutes: 0,
      fallbackTier: "unavailable", note: error instanceof Error && error.message === "Operational source deadline exceeded" ? "Observation deadline exceeded" : "Observation feed failed" } };
  }
}

/** Share the map's adapters and cache. Bound each feed so a slow sibling
 * cannot discard completed observations from the briefing. */
export async function fetchFloodObservations() {
  const [water, rain] = await Promise.all([
    readObservation<WaterGauge>(fetchWaterGauges, "thaiwater-waterlevel"),
    readObservation<RainfallStation>(fetchRainfall, "thaiwater-rain"),
  ]);
  return { water, rain };
}

function delivered<T extends { observedAt: string }>(
  feed: NormalizedFeed<T>, usable: (row: T) => boolean, now: number,
) {
  const { meta, features } = ageOperationalFeed(feed, now);
  const eligible = meta.fallbackTier === "live" || meta.fallbackTier === "cache";
  const rows = eligible ? features.filter(row => row && isCurrentObservation(row.observedAt, now) && usable(row)) : [];
  const excluded = (meta.excludedStationCount ?? 0) + feed.features.length - rows.length;
  const coverage: BriefingCoverage = {
    returned: rows.length, excluded, usableRecent: rows.length,
    lastObservedAt: rows.reduce<string | null>((last, row) =>
      !last || Date.parse(row.observedAt) > Date.parse(last) ? row.observedAt : last, null),
    sourceAgeMinutes: meta.ageMinutes,
    reason: !eligible ? (meta.note === "Observation deadline exceeded" ? "deadline" : "unavailable")
      : !rows.length ? "no-recent-reading" : excluded ? "partial" : meta.fallbackTier === "cache" ? "retained" : null,
  };
  return { features: rows, coverage, meta: { ...meta, excludedStationCount: excluded,
    ...(!rows.length ? { fallbackTier: "unavailable" as const } : {}) } };
}

export async function fetchFloodOperations(): Promise<NormalizedFeed<FloodOperations>> {
  const started = Date.now();
  const observationsWork = fetchFloodObservations();
  const contextWork = cachedWithStale("flood-operations-context", 60, async () => {
    const weatherWork = withinOperationsDeadline(fetchFloodWeather());
    const tideWork = withinOperationsDeadline(fetchTide());
    const cameraWork = withinOperationsDeadline(Promise.allSettled([observationsWork, weatherWork, tideWork]).then(() => fetchNstCctv()));
    // Context fans out to three providers. Start it after the critical
    // observations so this optional work cannot compete for their connections.
    const relayContext = observationsWork.then(() => fetchFloodContext());
    // A slow observation request can use up the briefing's budget. Let the
    // context fetch finish for the next request even if this response leaves without it.
    await finishBackgroundWork(relayContext.catch(() => {}), false);
    const relayContextWork = withinOperationsDeadline(relayContext);
    const [weather, tide, context, cameras] = await Promise.allSettled([
      weatherWork, tideWork, relayContextWork, cameraWork,
    ]);
    const gaps: string[] = [];
    const result = <T>(r: PromiseSettledResult<T>, name: string): T | null => { if (r.status === "fulfilled") return r.value; gaps.push(name); return null; };
    const f = result(weather, "Hourly rain/wind model unavailable");
    const t = result(tide, "Coastal model unavailable");
    const c = result(context, "FloodDash context unavailable");
    const inventory = result(cameras, "Municipal camera inventory unavailable");
    const cams = Array.isArray(inventory?.features) ? inventory.features.filter(c => c?.category === "water") : [];
    if (inventory && !Array.isArray(inventory.features)) gaps.push("Municipal camera inventory unavailable");
    return {
      weather: f?.points ?? [], weatherFetchedAt: f?.fetchedAt ?? null, tide: t,
      context: c ?? { fetchedAt: new Date().toISOString(), wetness: null, rainTrend: null, tmd: null, errors: ["FloodDash context unavailable"] },
      cameraCounts: { total: cams.length, online: cams.filter(c => c.status === "online").length, unknown: cams.filter(c => c.status !== "online" && c.status !== "offline").length },
      gaps: [...gaps, ...(c?.errors ?? [])],
    };
  }, 600, true);
  // Observe failures immediately even when the core feeds are still pending.
  const optional = contextWork.catch(() => null);
  const observations = await observationsWork;
  const ready = Date.now();
  const context = await withinOperationsDeadline(optional, FLOOD_BRIEFING_BUDGET.optionalMs).catch(() => {
    void finishBackgroundWork(optional, false);
    return undefined;
  });
  const supplementary = context ?? (() => {
    const gap = context === undefined ? "Supplementary flood context deadline exceeded" : "Supplementary flood context unavailable";
    return {
      weather: [], weatherFetchedAt: null, tide: null,
      context: { fetchedAt: new Date().toISOString(), wetness: null, rainTrend: null, tmd: null, errors: [gap] },
      cameraCounts: { total: 0, online: 0, unknown: 0 }, gaps: [gap],
    };
  })();
  const done = Date.now();
  const w = delivered({ ...observations.water, features: observations.water.features.filter(Boolean).map(verifiedBank) }, hasRiverReading, done);
  const r = delivered(observations.rain, hasRainReading, done);
  const gaps = [...supplementary.gaps];
  if (!w.features.length) gaps.push("No usable river-gauge observations");
  if (!r.features.length) gaps.push("No usable rain-gauge observations");
  if (w.meta.fallbackTier === "cache" || r.meta.fallbackTier === "cache") gaps.push("HII observations from last-good cache; source refresh pending or unavailable — verify station timestamps");
  if (w.meta.excludedStationCount) gaps.push(`${w.meta.excludedStationCount} river station(s) excluded; conditions unconfirmed`);
  if (r.meta.excludedStationCount) gaps.push(`${r.meta.excludedStationCount} rain station(s) excluded; conditions unconfirmed`);
  const now = new Date().toISOString();
  const feature: FloodOperations = {
    coverage: { water: w.coverage, rain: r.coverage },
    timing: { observationsMs: ready - started, optionalWaitMs: done - ready, totalMs: done - started, clientBudgetMs: FLOOD_BRIEFING_BUDGET.clientMs },
    ...supplementary, generatedAt: now, gauges: w.features, rain: r.features, waterMeta: w.meta, rainMeta: r.meta, gaps,
  };
  return { features: [feature], meta: { source: "HII via ThaiWater or FloodDash; TMD via FloodDash; Open-Meteo models",
    fetchedAt: now, ageMinutes: 0, fallbackTier: "scenario", note: "Operational synthesis, not an official warning or calibrated inundation prediction" } };
}
