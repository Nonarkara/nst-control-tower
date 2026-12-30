import { floodFeedSummary, gaugeEvidence } from "../lib/gaugeReading";
import { describe, it, expect } from "vitest";
import { brief, selectForBriefing, observationAgeMinutes } from "./FloodWatchPage";
import { floodSourceCoverage, hasRiverReading, selectFloodGauge, type FloodOperations, type RainfallStation, type WaterGauge } from "@nst/shared";

/**
 * The water is coming for real. The briefing must show every station the
 * upstream reported, and it must raise the near-bank warning even when the
 * reading is old — because "Incomplete coverage does not cancel observed
 * near-bank water" is the page's own rule, and it was unreachable: the
 * near-bank check ran on the fresh subset, so when the gauges went quiet the
 * river table emptied and the warning went with it.
 */
const NOW = Date.parse("2026-10-23T13:00:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

function gauge(over: Partial<WaterGauge> & { id: string }): WaterGauge {
  return {
    name: "สถานีทดสอบ", lat: 8.4, lng: 99.9, levelMsl: 2, levelPrev: null,
    warningMsl: null, criticalMsl: null, diffFromBank: -0.2, situationLevel: 2,
    trend: "stable", riverName: null, amphoe: "เมือง", observedAt: minutesAgo(0),
    isKeyStation: false, stationCode: "T01", bankMsl: 2.2, fullnessPct: null,
    dischargeCms: null, qmaxCms: null, ...over,
  } as WaterGauge;
}

function station(over: Partial<RainfallStation> & { id: string }): RainfallStation {
  return {
    name: "ฝนทดสอบ", lat: 8.4, lng: 99.9, rain1h: 2, rain24h: 30, observedAt: minutesAgo(0),
    amphoe: "เมือง", ...over,
  } as RainfallStation;
}

describe("the briefing shows every station, and says how old each one is", () => {
  it("a near-bank station that is 125 minutes old is still shown and still raises the warning", () => {
    const gauges = [gauge({ id: "old-near", diffFromBank: -0.2, observedAt: minutesAgo(125) })];
    const out = selectForBriefing(gauges, [], NOW);
    expect(out.gauges.map(g => g.id)).toEqual(["old-near"]);
    expect(out.near.map(g => g.id)).toEqual(["old-near"]);
    expect(out.freshWater).toHaveLength(0);
    expect(out.staleWater).toBe(1);
  });

  it("the fresh count is still reported — nothing is dressed up as current", () => {
    const gauges = [
      gauge({ id: "fresh", observedAt: minutesAgo(5) }),
      gauge({ id: "stale", observedAt: minutesAgo(121) }),
    ];
    const out = selectForBriefing(gauges, [], NOW);
    expect(out.freshWater.map(g => g.id)).toEqual(["fresh"]);
    expect(out.gauges).toHaveLength(2);
    expect(out.staleWater).toBe(1);
  });

  it("the closest station to the bank leads the table, fresh or not", () => {
    const gauges = [
      gauge({ id: "far", diffFromBank: -1.5, observedAt: minutesAgo(95) }),
      gauge({ id: "close", diffFromBank: -0.05, observedAt: minutesAgo(95) }),
    ];
    const out = selectForBriefing(gauges, [], NOW);
    expect(out.gauges.map(g => g.id)).toEqual(["close", "far"]);
  });

  it("rain stations are kept too — old rain still says whether it is still raining", () => {
    const rain = [station({ id: "r1", observedAt: minutesAgo(125), rain24h: 55 })];
    const out = selectForBriefing([], rain, NOW);
    expect(out.rain.map(r => r.id)).toEqual(["r1"]);
    expect(out.freshRain).toHaveLength(0);
    expect(out.staleRain).toBe(1);
  });

  it("no stations at all stays empty — an empty table still means no data", () => {
    const out = selectForBriefing([], [], NOW);
    expect(out.gauges).toHaveLength(0);
    expect(out.near).toHaveLength(0);
    expect(out.staleWater).toBe(0);
  });
});


it("unknown or implausibly future clocks never render a numeric observation age",()=>{
 for(const raw of ["", "invalid",minutesAgo(-6)]) expect(observationAgeMinutes(raw,NOW)).toBe("—");
 expect(observationAgeMinutes(minutesAgo(30),NOW)).toBe(30);
});

it("does not rank an unverified zero bank above a measured warning", () => {
  const bad = gauge({id:"datum", bankMsl:0, levelMsl:25.67, diffFromBank:25.67});
  const real = gauge({id:"measured", bankMsl:0.73, levelMsl:1.04, diffFromBank:0.31});
  const result = selectForBriefing([bad, real], [], NOW);
  expect(result.near.map(g => g.id)).toEqual(["measured"]);
  expect(result.gauges[1]).toMatchObject({diffFromBank:null, levelMsl:25.67});
});

describe("the map, drawer, briefing and copied evidence share one decision", () => {
  const atBank = gauge({ id: "at", diffFromBank: 0, bankMsl: 2, observedAt: minutesAgo(120) });
  const old = gauge({ id: "older", diffFromBank: 0.9, observedAt: minutesAgo(125) });
  const rows = [old, atBank, gauge({ id: "missing", diffFromBank: 3, bankMsl: null })];

  it("rechecks the exact boundary, including a changed tier at the same observation time", () => {
    expect(selectFloodGauge(rows, "live", NOW)).toMatchObject({ gauge: { id: "at" }, state: "current" });
    expect(selectFloodGauge(rows, "cache", NOW)).toMatchObject({ gauge: { id: "at" }, state: "retained" });
    expect(selectFloodGauge([atBank], "cache", NOW + 1)).toMatchObject({ gauge: null, state: "historical" });
    expect(selectFloodGauge([atBank], "live", NOW)).toMatchObject({ gauge: { id: "at" }, state: "current" });
    for (const tier of ["unavailable", "scenario", "reference", "loading"] as const)
      expect(selectFloodGauge(rows, tier, NOW).gauge).toBeNull();
  });

  it("separates a measured zero level, missing reference and unknown observation", () => {
    const missing = gauge({ id: "datum", bankMsl: null, diffFromBank: 0, levelMsl: 0, situationLevel: null });
    expect(selectFloodGauge([missing], "live", NOW).gauge).toMatchObject({ diffFromBank: null, levelMsl: 0 });
    expect(selectFloodGauge([{ ...missing, levelMsl: null }], "live", NOW)).toMatchObject({ gauge: null, state: "unavailable" });
  });

  it.each(["th", "en"] as const)("keeps the selected margin and ICT clock in %s", lang => {
    const river = floodSourceCoverage(rows, hasRiverReading, "cache");
    const sources = { river, rain: { ...river, tier: "live" as const }, official: { ...river, tier: "unavailable" as const } };
    expect(floodFeedSummary(sources, NOW, lang)).toMatchObject({ recent: 2, retained: 1, total: 3 });
    const evidence = gaugeEvidence(atBank, "retained", "ThaiWater", lang);
    expect(evidence.title).toContain(lang === "th" ? "ถึงตลิ่ง" : "At bank");
    expect(evidence.clock).toContain("18:00 ICT");
    const data = { gauges: rows, rain: [], generatedAt: minutesAgo(0), waterMeta: { source: "ThaiWater" }, context: {}, gaps: [], weather: [] } as unknown as FloodOperations;
    const text = brief(data, NOW, sources, undefined, lang === "en");
    expect(text).toContain([evidence.title, evidence.clock, evidence.action].join("\n"));
  });
});
