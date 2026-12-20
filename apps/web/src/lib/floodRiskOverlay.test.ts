/**
 * floodRiskOverlay — pure helpers tests.
 */

import { describe, it, expect } from "vitest";
import type { FeatureCollection, LineString } from "geojson";
import {
  colorizeWaterways,
  dominantRisk,
  riskStatusToRgba,
  type WaterwayRiskStatus,
} from "./floodRiskOverlay";
import type { WaterGauge } from "@nst/shared";

function gauge(p: Partial<WaterGauge> & Pick<WaterGauge, "id">): WaterGauge {
  const { id, ...rest } = p;
  return {
    id,
    name: id,
    lat: rest.lat ?? 8.4,
    lng: rest.lng ?? 99.8,
    levelMsl: 1,
    levelPrev: 1,
    warningMsl: 2,
    criticalMsl: 3,
    diffFromBank: -0.5,
    situationLevel: 3,
    trend: "stable",
    riverName: "",
    amphoe: "",
    observedAt: "2026-01-01T00:00:00Z",
    isKeyStation: false,
    stationCode: null,
    bankMsl: 2,
    fullnessPct: 50,
    dischargeCms: null,
    qmaxCms: null,
    ...rest,
  };
}

function makeCollection(features: { lng: number; lat: number; waterway?: string }[]): FeatureCollection<LineString, Record<string, unknown>> {
  return {
    type: "FeatureCollection",
    features: features.map((f, i) => ({
      type: "Feature",
      id: i,
      properties: { waterway: f.waterway ?? "river" },
      geometry: {
        type: "LineString",
        coordinates: [[f.lng, f.lat], [f.lng + 0.01, f.lat + 0.005]],
      },
    })),
  };
}

describe("colorizeWaterways", () => {
  const now = Date.parse("2026-01-01T00:30:00Z");
  const reviewed = new Map([["0", "TEST"]]);
  it("keeps an unreviewed reach neutral even when its nearest gauge is overbank", () => {
    const collection = makeCollection([{ lng: 99.78, lat: 8.43 }]);
    const readings = [gauge({ id: "G1", lat: 8.43, lng: 99.78, situationLevel: 5 })];
    expect(colorizeWaterways(collection, readings).features[0]!.properties.riskStatus).toBe("unknown");
  });

  it("uses a reviewed matching code and a usable clock, never the nearest gauge", () => {
    const collection = makeCollection([{ lng: 99.78, lat: 8.43, waterway: "canal" }]);
    const readings = [
      gauge({ id: "NEAR", lat: 8.43, lng: 99.78, situationLevel: 3 }),
      gauge({ id: "MATCH", stationCode: "TEST", situationLevel: 4 }),
    ];
    const [reach] = colorizeWaterways(collection, readings, reviewed, now).features;
    expect(reach.properties).toMatchObject({ stationId: "MATCH", riskStatus: "warning", widthPx: 6 });
    expect(colorizeWaterways(collection, readings, reviewed, now + 7200_000).features[0]!.properties.riskStatus).toBe("unknown");
  });

  it("preserves pass-through properties (waterway + flowClass)", () => {
    const collection = makeCollection([{ lng: 99.78, lat: 8.43, waterway: "river" }]);
    (collection.features[0]!.properties as Record<string, unknown>).flowClass = "fast";
    const gauges = [gauge({ id: "G1", lat: 8.43, lng: 99.78, situationLevel: 3 })];
    const result = colorizeWaterways(collection, gauges);
    expect(result.features[0]!.properties.flowClass).toBe("fast");
  });
});

describe("dominantRisk", () => {
  it("returns 'critical' when any gauge is overbank", () => {
    expect(dominantRisk([
      gauge({ id: "G1", situationLevel: 3 }),
      gauge({ id: "G2", situationLevel: 5 }),
    ])).toBe("critical");
  });
  it("returns 'warning' when max is 4", () => {
    expect(dominantRisk([
      gauge({ id: "G1", situationLevel: 3 }),
      gauge({ id: "G2", situationLevel: 4 }),
    ])).toBe("warning");
  });
  it("returns 'normal' when max ≤ 3", () => {
    expect(dominantRisk([
      gauge({ id: "G1", situationLevel: 3 }),
      gauge({ id: "G2", situationLevel: 2 }),
    ])).toBe("normal");
  });
  it("returns 'unknown' for an empty gauge list", () => {
    expect(dominantRisk([])).toBe("unknown");
  });
});

describe("riskStatusToRgba", () => {
  it("exposes the same status palette used by the rest of the dashboard", () => {
    // The danger axis is "more red / orange" as the level rises. Just
    // assert the channel ordering on G (green) which strictly drops
    // from calm (180) → critical (107): calm rivers are blue-ish,
    // flooded rivers are red/orange.
    expect(riskStatusToRgba("normal")[1]).toBeGreaterThan(riskStatusToRgba("warning")[1]);
    expect(riskStatusToRgba("warning")[1]).toBeGreaterThan(riskStatusToRgba("critical")[1]);
  });

  it("returns RGBA tuple for every status", () => {
    const statuses: WaterwayRiskStatus[] = ["normal", "watch", "warning", "critical", "unknown"];
    for (const s of statuses) {
      const c = riskStatusToRgba(s);
      expect(c).toHaveLength(4);
      expect(c[3]).toBeGreaterThanOrEqual(180); // alpha ≥ 180 so the line stays visible
    }
  });
});
