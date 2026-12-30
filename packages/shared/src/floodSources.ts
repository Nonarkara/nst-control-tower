import { verifiedBank } from "./bankReading.js";
import { isCurrentObservation } from "./observation.js";
import type { EwsStation, FallbackTier, RainfallStation, WaterGauge } from "./types.js";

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
  return [row.levelMsl, gaugeWithReference(row).diffFromBank, row.fullnessPct, row.situationLevel].some(Number.isFinite);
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
  const recent = isObservationTier(coverage.tier) ? coverage.observations.filter(stamp => isCurrentObservation(stamp, now)) : [];
  const usable = recent.length;
  const total = coverage.returned + coverage.excluded;
  const oldestMinutes = usable ? Math.max(0, Math.floor((now - Math.min(...recent.map(stamp => Date.parse(stamp)))) / 60_000)) : null;
  let state: FloodSourceState;
  if (coverage.tier === "loading") state = "checking";
  else if (coverage.tier === "scenario" || coverage.tier === "reference") state = "simulated";
  else if (coverage.tier === "unavailable" || total === 0 || !coverage.observations.some(stamp => Date.parse(stamp) <= now + 5 * 60_000)) state = "unavailable";
  else if (!usable) state = "historical";
  else state = coverage.tier === "live" ? "current" : "retained";
  return { state, usable, total, oldestMinutes };
}

/** A reported distance without a finite bank datum cannot be verified. */
export function gaugeWithReference(row: WaterGauge): WaterGauge {
  if (!Number.isFinite(row.bankMsl)) return { ...row, bankMsl: null, diffFromBank: null };
  return verifiedBank(row);
}

export const BANK_REVIEW_MARGIN_M = 0.30;

export function isObservationTier(tier: FloodSourceCoverage["tier"]) {
  return tier === "live" || tier === "cache" || tier === "database";
}

/** Rank observed bank margins independently of modeled ETAs and fullness.
 * Missing references can still supply a level, never an inferred distance.
 * Keep older observations in history tables only. */
export function selectFloodGauge(rows: readonly WaterGauge[], tier: FloodSourceCoverage["tier"], now: number) {
  const verified = rows.map(gaugeWithReference);
  const { state } = floodSourceStatus(floodSourceCoverage(verified, hasRiverReading, tier), now);
  const current = isObservationTier(tier)
    ? verified.filter(row => hasRiverReading(row) && isCurrentObservation(row.observedAt, now))
    : [];
  const margin = (row: WaterGauge) => Number.isFinite(row.diffFromBank) ? row.diffFromBank! : -Infinity;
  const ranked = [...current].sort((a, b) =>
    margin(b) - margin(a) || (b.situationLevel ?? 0) - (a.situationLevel ?? 0)
    || Date.parse(b.observedAt) - Date.parse(a.observedAt) || a.id.localeCompare(b.id)
  );
  return { gauge: ranked.length ? ranked[0] : null, state, current };
}

/** A newer station report supersedes earlier alerts, including a reported
 * return to tier zero. A bad future clock cannot withdraw a valid report. */
export function latestDwrReports(rows: readonly EwsStation[], now: number) {
  const latest = new Map<string, EwsStation>();
  for (const row of rows) {
    const previous = latest.get(row.id);
    const stamp = Date.parse(row.observedAt);
    const prior = previous ? Date.parse(previous.observedAt) : NaN;
    if (!previous || (stamp <= now && (!Number.isFinite(prior) || prior > now || stamp >= prior))) {
      latest.set(row.id, row);
    }
  }
  return [...latest.values()].map(row => Date.parse(row.observedAt) > now ? { ...row, stale: true, statusKnown: false } : row);
}
