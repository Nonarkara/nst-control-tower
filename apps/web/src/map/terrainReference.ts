import { useEffect, useState } from "react";
import type { FeatureCollection, Point } from "geojson";
import type { FilterSpecification, LayerSpecification, RasterSourceSpecification, VectorSourceSpecification } from "maplibre-gl";
import { terrainAssets } from "../lib/floodMapEvidence";

export const terrainBounds: [number, number, number, number] = [99.62, 8.19, 100.23, 8.83];
const indexContour: FilterSpecification = ["==", ["%", ["get", "elev"], 100], 0];
const minorContour: FilterSpecification = ["!=", ["%", ["get", "elev"], 100], 0];
const minzoom = 9;
const maxzoom = 12;

export function reliefSource(origin: string): RasterSourceSpecification {
  return { type: "raster", tiles: [origin + terrainAssets + "/relief/{z}/{x}/{y}.png"],
    bounds: terrainBounds, tileSize: 256, minzoom, maxzoom };
}

export function contourSource(origin: string): VectorSourceSpecification {
  return { type: "vector", tiles: [origin + terrainAssets + "/contours/{z}/{x}/{y}.pbf"],
    bounds: terrainBounds, minzoom, maxzoom };
}

export function contourLayers(dark: boolean): LayerSpecification[] {
  const ink = dark ? "#b3c6b6" : "#38564a";
  return [
    { id: "minor-contours", type: "line", source: "contours", "source-layer": "contours", minzoom: 12,
      filter: minorContour, paint: { "line-color": ink, "line-opacity": dark ? .28 : .42, "line-width": .6 } },
    { id: "contours", type: "line", source: "contours", "source-layer": "contours",
      filter: indexContour, paint: { "line-color": ink, "line-opacity": dark ? .48 : .58, "line-width": .8 } },
    { id: "contour-labels", type: "symbol", source: "contours", "source-layer": "contours", minzoom: 11.5,
      filter: indexContour,
      layout: { "symbol-placement": "line", "symbol-spacing": 240, "text-size": 12,
        "text-font": ["Arial", "sans-serif"], "text-field": ["concat", ["to-string", ["get", "elev"]], " m"],
        "text-padding": 6, "text-max-angle": 25 },
      paint: { "text-color": dark ? "#edf5e7" : "#183b2c", "text-halo-color": dark ? "#14232b" : "#f7faf4",
        "text-halo-width": 1.4 } },
  ];
}

type OverviewLabels = FeatureCollection<Point, { elev: number }>;

export function useContourOverviewLabels(active: boolean) {
  const [labels, setLabels] = useState<OverviewLabels["features"]>([]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    fetch(terrainAssets + "/labels.geojson", { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then((data: OverviewLabels | null) => {
        if (!controller.signal.aborted && data?.type === "FeatureCollection") setLabels(data.features);
      }).catch(() => {}); // Optional annotation. The contour geometry renders separately.
    return () => controller.abort();
  }, [active]);
  return active ? labels : [];
}
