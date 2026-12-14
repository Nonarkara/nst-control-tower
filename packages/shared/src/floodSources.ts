import { isCurrentObservation } from "./observation.js";
import type { FallbackTier, RainfallStation, WaterGauge } from "./types.js";

export type FloodSource = "river" | "rain" | "official";
export type FloodSourceState = "checking" | "current" | "retained" | "historical" | "unavailable" | "simulated";

export interface FloodSourceCoverage {
  tier: FallbackTier | "loading";
  returned: number;
  excluded: number;
  /** Usable station observation times. Recheck them as an open briefing ages. */
  observations: string[];
  note?: string;
}

export function hasRiverReading(row: WaterGauge): boolean {
  return [row.levelMsl, row.diffFromBank, row.fullnessPct, row.situationLevel].some(Number.isFinite);
}

export function hasRainReading(row: RainfallStation): boolean {
  return [row.rain1h, row.rain24h].some(value => value != null && Number.isFinite(value) && value >= 0);
}

export function hasDwrClassification(row: { status: number; statusKnown?: boolean }): boolean {
  return row.statusKnown !== false && Number.isInteger(row.status) && row.status >= 0 && row.status <= 3;
}

export function floodSourceCoverage<T extends { observedAt: string }>(
  rows: readonly T[],
  usable: (row: T) => boolean,
  tier: FloodSourceCoverage["tier"],
  excluded = 0,
  note?: string,
): FloodSourceCoverage {
  return { tier, returned: rows.length, excluded, observations: rows.filter(usable).map(row => row.observedAt), note };
}

export function floodSourceStatus(coverage: FloodSourceCoverage, now: number) {
  const recent = coverage.observations.filter(stamp => isCurrentObservation(stamp, now));
  const usable = recent.length;
  const total = coverage.returned + coverage.excluded;
  const oldestMinutes = usable ? Math.max(0, Math.floor((now - Math.min(...recent.map(stamp => Date.parse(stamp)))) / 60_000)) : null;
  let state: FloodSourceState;
  if (coverage.tier === "loading") state = "checking";
  else if (coverage.tier === "scenario" || coverage.tier === "reference") state = "simulated";
  else if (coverage.tier === "unavailable" || total === 0) state = "unavailable";
  else if (!usable) state = "historical";
  else state = coverage.tier === "live" ? "current" : "retained";
  return { state, usable, total, oldestMinutes };
}
