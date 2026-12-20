import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { floodSourceCoverage, hasDwrClassification, hasRainReading, hasRiverReading, isCurrentObservation } from "@nst/shared";
import type { EwsStation, RainfallStation, WaterGauge } from "@nst/shared";
import type { FeedState } from "../hooks/useFeed";

export type FloodStation =
  | { kind: "river"; row: WaterGauge }
  | { kind: "rain"; row: RainfallStation }
  | { kind: "official"; row: EwsStation };

export type StationState = "current" | "retained" | "historical" | "unavailable";
export type FloodMode = "current" | "history" | "scenario";
export type Area = "tha-dee" | "pak-phanang" | "klai";
export type Profile = [lng: number, lat: number, height: number | null][];
export const floodAssets = "/geo/nst/flood-map";
export const terrainAssets = floodAssets + "/terrain-v1";

export const areas = {
  "tha-dee": { th: "ท่าดี – ตัวเมือง – ปากนคร", en: "Tha Dee – city – Pak Nakhon", bounds: [[99.68, 8.36], [100.09, 8.55]] },
  "pak-phanang": { th: "ปากพนัง", en: "Pak Phanang", bounds: [[99.89, 8.19], [100.22, 8.39]] },
  klai: { th: "คลองกลาย", en: "Khlong Klai", bounds: [[99.69, 8.62], [100.08, 8.81]] },
} as const;

export function stationKey(station: FloodStation): string {
  return station.kind + ":" + station.row.id;
}

function hasReading(station: FloodStation): boolean {
  switch (station.kind) {
    case "river": return hasRiverReading(station.row);
    case "rain": return hasRainReading(station.row);
    case "official": return !station.row.stale && hasDwrClassification(station.row);
  }
}

export function stationState(station: FloodStation, tier: FeedState<unknown>["fallbackTier"], now: number): StationState {
  if (tier === "scenario" || tier === "reference" || !hasReading(station)) return "unavailable";
  const time = Date.parse(station.row.observedAt);
  if (!Number.isFinite(time) || time > now + 300_000) return "unavailable";
  if (!isCurrentObservation(station.row.observedAt, now)) return "historical";
  if (tier === "unavailable") return "unavailable";
  return tier === "live" ? "current" : "retained";
}

export function stationCoverage<T extends { observedAt: string }>(
  feed: FeedState<T>, usable: (row: T) => boolean,
) {
  return floodSourceCoverage(feed.data, usable, feed.fallbackTier, feed.excludedStationCount, feed.note);
}

export interface HistoryDataset {
  id: string;
  kind: "detected" | "recurrent";
  start: string;
  end: string;
  /** The publisher's acquisition or recurrence definition. */
  label: string;
  sourceUrl: string;
  coverage: FeatureCollection<Polygon | MultiPolygon>;
  areas: FeatureCollection<Polygon | MultiPolygon>;
}

/** Prepared, reviewed, same-origin assets. Keep missing or incomplete coverage explicit. */
export function validHistoryDataset(dataset: HistoryDataset): boolean {
  if (dataset == null || typeof dataset !== "object") return false;
  const start = Date.parse(dataset.start);
  const end = Date.parse(dataset.end);
  const polygons = (value: HistoryDataset["coverage"]) => value?.type === "FeatureCollection"
    && Array.isArray(value.features) && value.features.every(f => f?.type === "Feature" &&
      (f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon") && Array.isArray(f.geometry.coordinates));
  return typeof dataset.id === "string" && !!dataset.id.trim()
    && typeof dataset.label === "string" && !!dataset.label.trim()
    && (dataset.kind === "detected" || dataset.kind === "recurrent")
    && Number.isFinite(start) && Number.isFinite(end) && end >= start
    && typeof dataset.sourceUrl === "string" && /^https:\/\/[a-z0-9.-]+\.gistda\.or\.th\//i.test(dataset.sourceUrl)
    && polygons(dataset.areas) && polygons(dataset.coverage) && dataset.coverage.features.length > 0;
}

export function distanceKm(from: readonly [number, number, ...unknown[]], to: readonly [number, number, ...unknown[]]): number {
  const rad = Math.PI / 180;
  const dLat = (to[1] - from[1]) * rad;
  const dLng = (to[0] - from[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(from[1] * rad) * Math.cos(to[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
