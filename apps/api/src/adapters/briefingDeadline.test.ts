import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WaterGauge, RainfallStation } from "@nst/shared";
import { fetchFloodOperations } from "./floodOperations";
import { fetchWaterGauges, fetchRainfall } from "./thaiwater";
import { cachedWithStale } from "../lib/cache";

vi.mock("./thaiwater", () => ({ fetchRainfall: vi.fn(), fetchWaterGauges: vi.fn() }));
vi.mock("../lib/cache", () => ({ cachedWithStale: vi.fn(), finishBackgroundWork: vi.fn() }));

const now = Date.parse("2026-12-30T01:00:00Z");
const stamp = (age = 0) => new Date(now - age).toISOString();
const meta = { source: "fixture", fetchedAt: stamp(), fallbackTier: "live" as const, ageMinutes: 0 };
const pending = () => new Promise<never>(() => {});
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.mocked(cachedWithStale).mockImplementation(pending);
});
afterEach(() => { vi.resetAllMocks(); vi.useRealTimers(); });

for (const expired of ["water", "rain"]) {
  it(`checks ${expired} at delivery even with a fresh scenario and stalled enrichment`, async () => {
    const edge = 120 * 60_000 - 2_000;
    vi.mocked(fetchWaterGauges).mockResolvedValue({ meta, features: [
      { observedAt: stamp(edge + Number(expired === "water")), levelMsl: 1, bankMsl: 0, diffFromBank: 1 } as WaterGauge,
    ] });
    vi.mocked(fetchRainfall).mockResolvedValue({ meta, features: [
      { observedAt: stamp(edge + Number(expired === "rain")), rain1h: 0 } as RainfallStation,
    ] });
    const work = fetchFloodOperations();
    await vi.advanceTimersByTimeAsync(2_000);
    const [result] = (await work).features;
    expect(result.timing).toMatchObject({ totalMs: 2_000, optionalWaitMs: 2_000 });
    expect(result.coverage?.[expired as "water" | "rain"]).toMatchObject({ usableRecent: 0, reason: "no-recent-reading" });
    expect(result.gauges.length + result.rain.length).toBe(1);
    if (expired === "rain") expect(result.gauges[0].diffFromBank).toBeNull();
    expect(result.waterMeta.fetchedAt).toBe(stamp());
  });
}

it("keeps zero rain through a cold river miss and hanging enrichment", async () => {
  vi.mocked(fetchWaterGauges).mockImplementation(pending);
  vi.mocked(fetchRainfall).mockResolvedValue({ meta, features: [{ observedAt: stamp(), rain1h: 0 } as RainfallStation] });
  const work = fetchFloodOperations();
  await vi.advanceTimersByTimeAsync(22_000);
  const [result] = (await work).features;
  expect(result.coverage?.water.reason).toBe("deadline");
  expect(result.coverage?.rain).toMatchObject({ usableRecent: 1, lastObservedAt: stamp() });
  expect(result.timing).toEqual({ observationsMs: 20_000, optionalWaitMs: 2_000, totalMs: 22_000, clientBudgetMs: 25_000 });
});
