import { SOUTHERN_PROVINCE_CODES, type SouthernFloodRiskFeed, type SouthernRiverCascadeFeed } from "@nst/shared";
import type { FeedState } from "../hooks/useFeed";
import { freshTimestamp } from "./floodFreshness";

type Reading<T> = Pick<FeedState<T>, "data" | "loadedAt" | "ageMinutes" | "fallbackTier" | "retained">;
function live<T>(feed: Reading<T>, minutes: number, now: number) {
  return !feed.retained && feed.fallbackTier === "live" && feed.ageMinutes >= 0
    && feed.ageMinutes <= minutes && freshTimestamp(feed.loadedAt, now, minutes * 60_000);
}

export function currentRisk(feed: Reading<SouthernFloodRiskFeed>, now: number) {
  const risk = feed.data[0];
  if (!live(feed, 15, now) || risk?.provinces?.length !== SOUTHERN_PROVINCE_CODES.size) return null;
  const codes = new Set(risk.provinces.map(p => p.provinceCode));
  return [...SOUTHERN_PROVINCE_CODES].every(code => codes.has(code)) ? risk : null;
}

export function currentRivers(feed: Reading<SouthernRiverCascadeFeed>, now: number) {
  const rivers = feed.data[0];
  return live(feed, 30, now) && rivers?.reaches?.length === 5
    && rivers.reaches.some(r => Number.isFinite(r.discharge)) ? rivers : null;
}
