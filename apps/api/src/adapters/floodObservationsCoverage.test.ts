import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { floodSourceCoverage, floodSourceStatus, hasRainReading, hasRiverReading } from "@nst/shared";
import type { RelayResponse } from "./floodDashRelay.js";
vi.mock("./floodDashRelay.js", async importOriginal => ({
  ...await importOriginal<typeof import("./floodDashRelay.js")>(),
  fetchRelay: vi.fn(),
}));
import { fetchRelay } from "./floodDashRelay.js";
import { buildDeskAnswer, riverPart, withSource } from "./mayorDesk.js";

const now = Date.parse("2026-10-29T00:20:00Z");
const observation = "2026-10-29T00:10:00.000Z";
const fetchedAt = "2026-10-29T00:19:30.000Z";
const water = { key: "current", name_th: "Test gauge", lat: 8.43, lng: 99.96,
  obs_time: observation, age_min: 10, meta: { min_bank: 3 }, wl_msl: 1 };
const rain = { key: "current-rain", name_th: "Test rain", lat: 8.43, lng: 99.96,
  obs_time: observation, age_min: 10, rain_24h: 0 };
let fetchFloodObservations: typeof import("./floodOperations.js").fetchFloodObservations;
let fetchWaterGauges: typeof import("./thaiwater.js").fetchWaterGauges;
beforeEach(async () => {
  vi.resetModules();
  vi.mocked(fetchRelay).mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ThaiWater unavailable"); }));
  ({ fetchFloodObservations } = await import("./floodOperations.js"));
  ({ fetchWaterGauges } = await import("./thaiwater.js"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("carries excluded stations through normalization into the mayor's coverage and wording", async () => {
  const relay: RelayResponse = { generated_at: fetchedAt, relayFetchedAt: fetchedAt,
    water: [water, { ...water, key: "silent", age_min: 361 }, { ...water, key: "unplaced", lat: null }],
    rain: [rain, { ...rain, key: "silent-rain", age_min: 361 }],
  };
  vi.mocked(fetchRelay).mockResolvedValue(relay);
  const feeds = await fetchFloodObservations();
  expect(feeds.water.features).toHaveLength(1);
  const part = withSource(riverPart(feeds.water.features, now), feeds.water.meta);
  expect(part.level).toBe("good"); // preserve the measurement at the reporting gauge
  expect(part.coverageIncomplete).toBe(true);
  expect(part.th).toContain("อีก 2 สถานี");
  expect(part.en).toContain("2 station(s) excluded");
  expect(buildDeskAnswer([part])).toMatchObject({ level: "unknown", missing: 1 });
  expect(feeds.water.meta).toMatchObject({ excludedStationCount: 2, fetchedAt, fallbackTier: "live" });
  expect(feeds.rain.meta).toMatchObject({ excludedStationCount: 1, fetchedAt });
  expect(feeds.water.features[0].observedAt).toBe(observation);
});

it("does not invent missing stations when every relayed row is usable", async () => {
  vi.mocked(fetchRelay).mockResolvedValue({ generated_at: fetchedAt, water: [water], rain: [rain] });
  const feeds = await fetchFloodObservations();
  expect(feeds.water.meta).toMatchObject({ excludedStationCount: 0 });
  const part = withSource(riverPart(feeds.water.features, now), feeds.water.meta);
  expect(part.coverageIncomplete).toBe(false);
  expect(part.th).not.toContain("สถานีไม่มีข้อมูลที่ใช้ได้");
});

it("recovers direct river observations during relay loss without promoting a malformed rain response", async () => {
  vi.mocked(fetchRelay).mockRejectedValue(new Error("relay offline"));
  const fetch = vi.fn(async (url: string) => Response.json({
    data: url.includes("/waterlevel?") ? [{
      id: 1, waterlevel_msl: 1, situation_level: 2.9, waterlevel_datetime: observation,
      station: { tele_station_lat: 8.43, tele_station_long: 99.96 },
    }] : [null],
  }));
  vi.stubGlobal("fetch", fetch);
  try {
    const feeds = await fetchFloodObservations();
    expect(feeds.water.meta).toMatchObject({ source: "thaiwater-waterlevel", fallbackTier: "live" });
    expect(feeds.water.features[0]).toMatchObject({ observedAt: observation, situationLevel: null });
    expect(feeds.rain).toMatchObject({ features: [], meta: { fallbackTier: "unavailable" } });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it("keeps relayed river evidence during rain failure and returns to the relay after recovery", async () => {
  vi.mocked(fetchRelay)
    .mockResolvedValue({ generated_at: fetchedAt, relayFetchedAt: fetchedAt, relayFromCache: true, water: [water], rain: [] });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ThaiWater unavailable"); }));
  try {
    const partial = await fetchFloodObservations();
    expect(partial.water.meta).toMatchObject({ fetchedAt, fallbackTier: "cache" });
    expect(partial.water.features[0].observedAt).toBe(observation);
    expect(partial.rain.meta.fallbackTier).toBe("unavailable");
    vi.mocked(fetchRelay).mockResolvedValue({ generated_at: fetchedAt, water: [water], rain: [rain] });
    const recovered = await fetchFloodObservations();
    expect(recovered.rain.meta.fallbackTier).toBe("live");
    expect(recovered.rain.features[0].observedAt).toBe(observation);
  } finally { vi.unstubAllGlobals(); }
});

it("reports both sources unavailable when the relay and both direct requests fail", async () => {
  vi.mocked(fetchRelay).mockRejectedValue(new Error("relay offline"));
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ThaiWater offline"); }));
  try {
    const feeds = await fetchFloodObservations();
    expect(feeds.water).toMatchObject({ features: [], meta: { fallbackTier: "unavailable" } });
    expect(feeds.rain).toMatchObject({ features: [], meta: { fallbackTier: "unavailable" } });
  } finally { vi.unstubAllGlobals(); }
});

it("moves retained rain through observation expiry and live recovery without borrowing the river clock", async () => {
  const old = new Date(now - 119 * 60_000).toISOString();
  vi.mocked(fetchRelay)
    .mockResolvedValue({ generated_at: fetchedAt, relayFetchedAt: fetchedAt, relayFromCache: true,
      water: [water], rain: [{ ...rain, obs_time: old, age_min: 119 }] });

  const retained = await fetchFloodObservations();
  const riverCoverage = floodSourceCoverage(retained.water.features, hasRiverReading, retained.water.meta.fallbackTier);
  const rainCoverage = floodSourceCoverage(retained.rain.features, hasRainReading, retained.rain.meta.fallbackTier);
  expect(rainCoverage.observations).toEqual([old]);
  expect(floodSourceStatus(rainCoverage, now)).toMatchObject({ state: "retained", oldestMinutes: 119 });
  const afterExpiry = now + 2 * 60_000;
  expect(floodSourceStatus(rainCoverage, afterExpiry)).toMatchObject({ state: "historical", usable: 0 });
  expect(floodSourceStatus(riverCoverage, afterExpiry)).toMatchObject({ state: "retained", usable: 1 });

  vi.setSystemTime(afterExpiry);
  vi.mocked(fetchRelay).mockResolvedValue({ generated_at: new Date(afterExpiry).toISOString(), water: [water], rain: [rain] });
  const refreshed = vi.mocked(fetchRelay).mock.calls.length;
  await fetchFloodObservations(); // Serve the retained snapshot while a refresh starts.
  await vi.waitFor(() => expect(vi.mocked(fetchRelay).mock.calls.length).toBeGreaterThan(refreshed));
  await new Promise<void>(resolve => setImmediate(resolve));
  const recovered = await fetchFloodObservations();
  const recoveredCoverage = floodSourceCoverage(recovered.rain.features, hasRainReading, recovered.rain.meta.fallbackTier);
  expect(recoveredCoverage.observations).toEqual([observation]);
  expect(floodSourceStatus(recoveredCoverage, afterExpiry)).toMatchObject({ state: "current", usable: 1 });
});

it("shares the PTTEP3 observation between the map and briefs during conflicting reports", async () => {
  vi.mocked(fetchRelay).mockResolvedValue({ generated_at: fetchedAt, water: [{
    ...water, key: "1373691", meta: { oldcode: "PTTEP3", min_bank: 0.73 }, wl_msl: 0.20,
    indicator: { rise_m_h: 0.08 },
  }], rain: [rain] });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ data: url.includes("/waterlevel?") ? [{
    id: 1357349203, waterlevel_msl: 0.20, waterlevel_msl_previous: 0.20,
    waterlevel_datetime: observation, diff_wl_bank: 0.53, diff_wl_bank_text: "ต่ำกว่าตลิ่ง", situation_level: 4,
    station: { tele_station_lat: 8.43, tele_station_long: 99.96, tele_station_oldcode: "PTTEP3", min_bank: 0.73 },
  }] : [] })));
  const [map, briefing] = await Promise.all([fetchWaterGauges(), fetchFloodObservations()]);
  expect(map).toEqual(briefing.water);
  expect(map.features[0]).toMatchObject({ stationCode: "PTTEP3", diffFromBank: -0.53,
    observedAt: observation, trend: "unknown", reportedTrend: { value: 0, unit: "m" } });
  expect(riverPart(briefing.water.features, now).headlineEn).toContain("Trend unconfirmed");
});

it("confirms a trend using only timestamped measurements from the same station and source", async () => {
  const { mapRelayWater } = await import("./floodDashRelay.js");
  const { observeGaugeTrend } = await import("../lib/gaugeHistory.js");
  const first = mapRelayWater([water]).gauges[0];
  observeGaugeTrend(first, "flooddash", now);
  expect(first.trend).toBe("unknown");
  const later = { ...first, levelMsl: 1.08, observedAt: new Date(now).toISOString() };
  const otherSource = { ...later };
  observeGaugeTrend(otherSource, "thaiwater", now);
  expect(otherSource.trend).toBe("unknown");
  observeGaugeTrend(later, "flooddash", now);
  expect(later).toMatchObject({ trend: "rising", trendComparedAt: observation, levelPrev: 1 });
});

it("includes FloodDash context in the first briefing and reuses it on the next request", async () => {
  vi.mocked(fetchRelay).mockResolvedValue({ generated_at: fetchedAt, water: [water], rain: [rain] });
  const contextFetchedAt = new Date(now).toISOString();
  const fetch = vi.fn(async (url: string) => {
    if (url.includes("/api/wetness")) return Response.json({
      updated: contextFetchedAt, provinces: [{ province_code: "80", api: 408, band: "saturated" }],
    });
    if (url.includes("/api/rain/trend")) return Response.json({
      generated_at: contextFetchedAt, provinces: [{ province_code: "80", ratio: 1.4, band: "steady", series: [] }],
    });
    if (url.includes("/api/weather/at")) return Response.json({
      weather: { forecast: { fetched_at: contextFetchedAt, days: [{ date: "2026-10-29" }] } },
    });
    return new Response(null, { status: 503 });
  });
  vi.stubGlobal("fetch", fetch);
  const { fetchFloodOperations } = await import("./floodOperations.js");
  const first = (await fetchFloodOperations()).features[0];
  expect(first.context).toMatchObject({
    wetness: { api: 408, asOf: contextFetchedAt },
    rainTrend: { ratio: 1.4, asOf: contextFetchedAt },
    tmd: { fetchedAt: contextFetchedAt },
    errors: [],
  });
  expect(first.gaps).not.toContain("FloodDash context unavailable");
  const second = (await fetchFloodOperations()).features[0];
  expect(second.context).toEqual(first.context);
  expect(fetch.mock.calls.filter(([url]) => url.startsWith("https://flood.nonarkara.org"))).toHaveLength(3);
});

it("keeps the briefing's observations when the optional context cache rejects", async () => {
  vi.mocked(fetchRelay).mockResolvedValue({ generated_at: fetchedAt, water: [water], rain: [rain] });
  const cache = await import("../lib/cache.js");
  const spy = vi.spyOn(cache, "cachedWithStale").mockRejectedValueOnce(new Error("context cache failure"));
  try {
    const { fetchFloodOperations } = await import("./floodOperations.js");
    const result = (await fetchFloodOperations()).features[0];
    expect(result.gauges).toHaveLength(1);
    expect(result.rain).toHaveLength(1);
    expect(result.gaps).toContain("Supplementary flood context unavailable");
    expect(result.context.tmd).toBeNull();
  } finally {
    spy.mockRestore();
  }
});

for (const expired of ["water", "rain"] as const) {
  it(`rechecks the direct ThaiWater ${expired} clock on a warm cache hit`, async () => {
    const edge = new Date(now - 120 * 60_000).toISOString();
    const station = { tele_station_lat: 8.43, tele_station_long: 99.96, min_bank: 0 };
    const request = vi.fn(async (url: string) => Response.json({
      data: url.includes("/waterlevel?") ? [{ station, id: 1, waterlevel_msl: 1,
        diff_wl_bank: 1, diff_wl_bank_text: "สูงกว่าตลิ่ง", waterlevel_datetime: expired === "water" ? edge : observation }]
        : [{ station, id: 2, rain_24h: 0, rainfall_datetime: expired === "rain" ? edge : observation }],
    }));
    vi.stubGlobal("fetch", request);
    const initial = await fetchFloodObservations();
    expect(initial.water.features[0]).toMatchObject({ levelMsl: 1, diffFromBank: null });
    expect(initial.rain.features[0].rain24h).toBe(0);
    vi.setSystemTime(now + 1);
    const warm = await fetchFloodObservations();
    expect(warm[expired].meta).toMatchObject({ fallbackTier: "unavailable", excludedStationCount: 1 });
    expect(warm[expired === "rain" ? "water" : "rain"].features).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(2);
  });
}
