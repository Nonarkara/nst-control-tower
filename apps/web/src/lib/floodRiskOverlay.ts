import type { FeatureCollection, LineString } from "geojson";
import { isCurrentObservation, type WaterGauge } from "@nst/shared";

export type WaterwayRiskStatus = "normal" | "watch" | "warning" | "critical" | "unknown";

export interface WaterwayFeatureProps {
  /** River/canal/stream classification (passed through). */
  waterway?: string;
  /** Flow class (passed through). */
  flowClass?: string;
  /** Computed risk status from a reviewed station association. */
  riskStatus: WaterwayRiskStatus;
  /** Pixels of stroke width — bigger = closer to overbank. */
  widthPx: number;
  /** Optional debug: nearest gauge id, for tooltips. */
  stationId?: string;
  /** Optional debug: nearest gauge situation level (1-5); null = HII reported none. */
  stationSituation?: number | null;
}

/** HII situation level → risk band. 5 overbank = critical (red), 4 high =
 *  warning (orange), 3 normal / 2 low / 1 drought = normal (green).
 *  Watch (yellow) is reserved for "rising fast" — separate pass. */
function situationToRisk(sit: number | null | undefined): WaterwayRiskStatus {
  if (sit == null || !Number.isFinite(sit)) return "unknown";
  if (sit >= 5) return "critical";
  if (sit >= 4) return "warning";
  if (sit >= 1) return "normal";
  return "unknown";
}

const RIVER_BASE_WIDTH_PX: Record<WaterwayRiskStatus, number> = {
  normal: 4,
  watch: 6,
  warning: 9,
  critical: 12,
  unknown: 4,
};

const CANAL_BASE_WIDTH_PX: Record<WaterwayRiskStatus, number> = {
  normal: 3,
  watch: 4,
  warning: 6,
  critical: 8,
  unknown: 3,
};

const RISK_RGBA: Record<WaterwayRiskStatus, [number, number, number, number]> = {
  // Same status palette as the rest of the dashboard — never invented hues.
  normal:  [138, 180, 255, 230],
  watch:   [240, 180, 41,  230],
  warning: [255, 154, 61,  230],
  critical:[255, 107, 94,  230],
  unknown: [120, 130, 145, 180],
};

export function riskStatusToRgba(s: WaterwayRiskStatus): [number, number, number, number] {
  return RISK_RGBA[s];
}

/** Explicit reach IDs and station codes are required. Proximity and line
 * vertex order do not establish hydrologic connectivity. */
export function colorizeWaterways(
  collection: FeatureCollection<LineString, Record<string, unknown>>,
  gauges: WaterGauge[],
  reviewedStations: ReadonlyMap<string, string> = new Map(),
  now = Date.now(),
): FeatureCollection<LineString, WaterwayFeatureProps> {
  const out: FeatureCollection<LineString, WaterwayFeatureProps> = {
    type: "FeatureCollection",
    features: collection.features.map((f) => {
      const reachId = f.id ?? f.properties?.id;
      const code = reachId == null ? undefined : reviewedStations.get(String(reachId));
      const gauge = code == null ? undefined : gauges.find(row =>
        row.stationCode === code && isCurrentObservation(row.observedAt, now));
      const riskStatus: WaterwayRiskStatus = situationToRisk(gauge?.situationLevel);
      const waterway = String(f.properties?.waterway ?? "stream").toLowerCase();
      const base = waterway === "river" ? RIVER_BASE_WIDTH_PX : CANAL_BASE_WIDTH_PX;
      const widthPx = base[riskStatus];
      const props: WaterwayFeatureProps = {
        waterway: f.properties?.waterway as string | undefined,
        flowClass: f.properties?.flowClass as string | undefined,
        riskStatus,
        widthPx,
        stationId: gauge?.id,
        stationSituation: gauge?.situationLevel,
      };
      return { ...f, properties: props };
    }),
  };
  return out;
}

/** Compute the dominant risk across all gauge readings. Used for the
 *  layer's overall service-status chip in the layer palette. */
export function dominantRisk(gauges: WaterGauge[]): WaterwayRiskStatus {
  const worst = gauges.reduce<number>((n, g) => Math.max(n, g.situationLevel ?? 0), 0);
  return situationToRisk(worst);
}
