import { useEffect, useMemo, useRef, useState } from "react";
import MapView, { Layer, Marker, NavigationControl, Source, type MapRef } from "react-map-gl/maplibre";
import { setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { FeatureCollection, LineString, Point } from "geojson";
import { areas, floodAssets, terrainAssets, type Area, type FloodMode, type HistoryDataset, type Profile } from "../../lib/floodMapEvidence";

setWorkerUrl(workerUrl);
const baseStyle: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "ground", type: "background", paint: { "background-color": "#14232b" } }],
};
const tileBounds: [number, number, number, number] = [99.62, 8.19, 100.23, 8.83];
const initialView = { longitude: 99.90, latitude: 8.455, zoom: 10 };
const places = [
  { x: 99.782646, y: 8.432906, th: "คีรีวง", en: "Kiri Wong" },
  { x: 99.9631, y: 8.4364, th: "ตัวเมือง", en: "NST city" },
  { x: 100.0304, y: 8.438141, th: "ปากนคร", en: "Pak Nakhon" },
];
const terrainLabels = [
  { x: 99.708425, y: 8.557084, metres: 1000 },
  { x: 99.7875, y: 8.51778, metres: 500 },
  { x: 99.85141, y: 8.46834, metres: 100 },
  { x: 99.88966, y: 8.39485, metres: 25 },
];

export interface StationMark { key: string; kind: string; state: string; color: string }

export default function FloodMapCanvas({ area, mode, thai, terrain, stationPoints, onStation, roads, marks, scenarioCm, history, profile, cursor }:
  {
    area: Area; mode: FloodMode; thai: boolean; terrain: boolean;
    stationPoints: FeatureCollection<Point, StationMark>; onStation: (id: string) => void;
    roads: FeatureCollection<Point, { z: number }> | null;
    marks: FeatureCollection<Point, { z: number; set: string }> | null;
    scenarioCm: number; history: HistoryDataset | null; profile: Profile | null; cursor: Profile[number] | null;
  }) {
  const map = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [terrainFailed, setTerrainFailed] = useState(false);
  const [zoom, setZoom] = useState(10);
  const [contour, setContour] = useState<number | null>(null);
  const profileLine = useMemo<FeatureCollection<LineString> | null>(() => profile && ({
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: profile.map(([x, y]) => [x, y]) } }],
  }), [profile]);
  const tiles = ready && terrain;
  const origin = window.location.origin;
  useEffect(() => {
    if (!ready) return;
    const [sw, ne] = areas[area].bounds;
    map.current?.fitBounds([[...sw], [...ne]], { padding: 28, duration: 0 });
  }, [area, ready]);
  if (failed) return <div className="flood-map-empty" role="status">{thai ? "แผนที่เปิดไม่ได้ ตรวจข้อมูลจากรายชื่อสถานีด้านล่าง" : "Map unavailable. Use the station list below."}</div>;
  return <div className="flood-map-view">
    <MapView
      ref={map} initialViewState={initialView} mapStyle={baseStyle} minZoom={8} maxZoom={16}
      maxPitch={0} dragRotate={false} touchPitch={false} attributionControl={false}
      canvasContextAttributes={{ antialias: false, contextType: "webgl2" }}
      onLoad={event => {
        const size = 12;
        const pattern = new Uint8Array(size * size * 4);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          if ((x + y) % size < 2) pattern.set([219, 188, 247, 210], 4 * (y * size + x));
        }
        event.target.addImage("recurrent-hatch", { width: size, height: size, data: pattern });
        setReady(true);
      }}
      onZoom={event => setZoom(event.viewState.zoom)}
      onError={event => {
        if (!map.current?.getMap().loaded() && !ready && /webgl|context/i.test(event.error?.message ?? "")) setFailed(true);
        if (/contours|relief/.test(String(("sourceId" in event && event.sourceId) || event.error?.message))) setTerrainFailed(true);
      }}
      interactiveLayerIds={mode === "current" ? ["stations", ...(tiles ? ["contours", "minor-contours"] : [])] : tiles ? ["contours", "minor-contours"] : []}
      onClick={event => {
        const station = event.features?.find(feature => feature.layer.id === "stations");
        if (typeof station?.properties.key === "string") onStation(station.properties.key);
        const elevation = event.features?.find(feature => feature.layer.id === "contours" || feature.layer.id === "minor-contours")?.properties.elev;
        setContour(typeof elevation === "number" ? elevation : null);
      }}
      cursor="crosshair"
    >
      <NavigationControl position="top-right" showCompass={false} />
      {tiles && <Source id="relief" type="raster" tiles={[origin + terrainAssets + "/relief/{z}/{x}/{y}.png"]} minzoom={9} maxzoom={12} bounds={tileBounds} tileSize={256}>
        <Layer id="relief" type="raster" paint={{ "raster-opacity": 0.44, "raster-brightness-max": 0.55 }} />
      </Source>}
      {tiles && <Source id="contours" type="vector" tiles={[origin + terrainAssets + "/contours/{z}/{x}/{y}.pbf"]} minzoom={9} maxzoom={12} bounds={tileBounds}>
        <Layer id="contours" source-layer="contours" type="line"
          filter={["==", ["%", ["get", "elev"], 100], 0]}
          paint={{ "line-color": "#a9c5ce", "line-width": 1.15, "line-opacity": 0.64 }} />
        <Layer id="minor-contours" source-layer="contours" type="line" minzoom={12}
          filter={["!=", ["%", ["get", "elev"], 100], 0]}
          paint={{ "line-color": "#a9c5ce", "line-width": .62, "line-opacity": 0.58 }} />
      </Source>}
      <Source id="subbasins" type="geojson" data={terrainAssets + "/subbasins.geojson"}>
        <Layer id="subbasins" type="line" paint={{ "line-color": "#c0a3d0", "line-opacity": .64, "line-width": 1, "line-dasharray": [3, 3] }} />
      </Source>
      <Source id="channels" type="geojson" data={floodAssets + "/channels.geojson"}>
        <Layer id="channels" type="line" paint={{ "line-color": "#78c3ee", "line-opacity": .8, "line-width": 1.25 }} />
      </Source>
      <Source id="municipality" type="geojson" data="/geo/nst/boundary.geojson">
        <Layer id="municipality" type="line" paint={{ "line-color": "#d1e0d8", "line-width": 1.35, "line-dasharray": [5, 3] }} />
      </Source>
      {history && <>
        <Source id="history-coverage" type="geojson" data={history.coverage}>
          <Layer id="history-coverage" type="line" paint={{ "line-color": "#dce6ed", "line-width": 2, "line-dasharray": [2, 3] }} />
        </Source>
        <Source id="history-areas" type="geojson" data={history.areas}>
          {ready && history.kind === "recurrent" && <Layer id="history-pattern" type="fill" paint={{ "fill-pattern": "recurrent-hatch" }} />}
          <Layer id="history-fill" type="fill" paint={{ "fill-color": history.kind === "recurrent" ? "#a7a1f4" : "#51c3e0", "fill-opacity": .42 }} />
          <Layer id="history-outline" type="line" paint={{ "line-color": history.kind === "recurrent" ? "#d2b8f7" : "#92e7fc", "line-width": 2, ...history.kind === "recurrent" ? { "line-dasharray": [1, 2] } : {} }} />
        </Source>
      </>}
      {mode === "scenario" && roads && <Source id="survey" type="geojson" data={roads}>
        <Layer id="survey" type="circle" paint={{
          "circle-radius": 2.3,
          "circle-color": ["case", ["<", ["round", ["*", ["get", "z"], 100]], scenarioCm], "#ffe39a", "#bcc9cf"],
          "circle-opacity": .9,
        }} />
      </Source>}
      {mode !== "current" && marks && <Source id="marks" type="geojson" data={marks}>
        <Layer id="marks" type="circle" paint={{ "circle-color": "#f5b7e3", "circle-radius": 4.5, "circle-stroke-color": "#17232c", "circle-stroke-width": 1.5 }} />
      </Source>}
      {mode === "current" && <Source id="stations" type="geojson" data={stationPoints}>
        <Layer id="stations" type="circle" paint={{
          "circle-radius": ["match", ["get", "kind"], "rain", 4, "official", 6.5, 6],
          "circle-color": ["get", "color"],
          "circle-opacity": ["match", ["get", "state"], "current", 1, "retained", .8, .62],
          "circle-stroke-color": "#101b23", "circle-stroke-width": 1.6,
        }} />
      </Source>}
      {profileLine && <Source id="section" type="geojson" data={profileLine}>
        <Layer id="section" type="line" paint={{ "line-color": "#ffe39a", "line-width": 2, "line-dasharray": [3, 2] }} />
      </Source>}
      {cursor && <Marker longitude={cursor[0]} latitude={cursor[1]}><span className="flood-map-crosshair" aria-hidden="true" /></Marker>}
      {zoom >= 9.5 && places.map(place => <Marker key={place.en} longitude={place.x} latitude={place.y} anchor="bottom" offset={[0, -7]}>
        <span className="flood-map-place">{thai ? place.th : place.en}</span>
      </Marker>)}
      {tiles && zoom >= 10 && zoom <= 13 && area === "tha-dee" && terrainLabels.filter(label => label.metres % 100 === 0 || zoom >= 12).map(label =>
        <Marker key={label.metres} longitude={label.x} latitude={label.y}><span className="flood-map-elevation">{label.metres} m</span></Marker>)}
    </MapView>
    {tiles && terrainFailed && <span className="flood-map-note" role="status">{thai ? "โหลดชั้นภูมิประเทศได้ไม่ครบ" : "Some terrain tiles are unavailable"}</span>}
    {tiles && contour != null && <span className="flood-map-note">{contour} m · EGM2008</span>}
  </div>;
}
