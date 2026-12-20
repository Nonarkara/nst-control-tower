#!/usr/bin/env python3
"""Build the static NST pilot from two public GLO-30 tiles and Asia HydroBASINS level 8.
Run with GDAL CLI and its Python bindings. Output must be a new directory.
Input release and attribution checks belong in the accompanying source manifest.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from osgeo import gdal, ogr

BOUNDS = (99.62, 8.19, 100.23, 8.83)
SECTIONS = {
    "tha-dee": ((99.70, 8.47), (100.067, 8.437)),
    "pak-phanang": ((99.912, 8.237), (100.191, 8.306)),
    "klai": ((99.711, 8.683), (100.058, 8.751)),
}

def run(*args):
    subprocess.run(args, check=True)

def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()

def profiles(dem):
    raster = gdal.Open(str(dem))
    band = raster.GetRasterBand(1)
    heights = band.ReadAsArray()
    nodata = band.GetNoDataValue()
    inverse = gdal.InvGeoTransform(raster.GetGeoTransform())
    sections = {}
    for area, (start, end) in SECTIONS.items():
        points = []
        for index in range(101):
            lng, lat = (a + (b - a) * index / 100 for a, b in zip(start, end))
            col, row = gdal.ApplyGeoTransform(inverse, lng, lat)
            x, y = math.floor(col), math.floor(row)
            height = float(heights[y, x]) if 0 <= x < band.XSize and 0 <= y < band.YSize else None
            points.append([round(lng, 5), round(lat, 5),
                           round(height, 1) if height is not None and math.isfinite(height) and height != nodata else None])
        sections[area] = points
    return sections

def contour_labels(contour_path):
    """Pick sparse overview labels on actual index contour vertices."""
    anchors = [(1000, 99.748, 8.496), (500, 99.785, 8.46),
               (200, 99.830, 8.51), (100, 99.854, 8.412)]
    source = ogr.Open(str(contour_path))
    layer = source.GetLayerByName("contours")
    labels = []
    for elevation, lng, lat in anchors:
        layer.SetAttributeFilter(f"elev = {elevation}")
        layer.SetSpatialFilterRect(lng - .045, lat - .045, lng + .045, lat + .045)
        vertices = (point for feature in layer for point in feature.GetGeometryRef().GetPoints())
        point = min(vertices, default=None, key=lambda pt: math.hypot(pt[0] - lng, pt[1] - lat))
        if point is not None:
            labels.append({"type": "Feature", "properties": {"elev": elevation},
                           "geometry": {"type": "Point", "coordinates": [round(point[0], 6), round(point[1], 6)]}})
    return {"type": "FeatureCollection", "features": labels}


def render_relief(dem_path, shade_path, output):
    """Tint elevations and soften the pilot's outer edge above street context."""
    dem = gdal.Open(str(dem_path))
    band = dem.GetRasterBand(1)
    heights = band.ReadAsArray()
    shade = gdal.Open(str(shade_path)).ReadAsArray().astype("float32") / 255
    stops = [0, 20, 100, 300, 750, 1400, 2000]
    colours = [(248, 245, 227), (239, 239, 218), (220, 232, 204),
               (193, 215, 181), (151, 190, 151), (136, 170, 140), (151, 162, 132)]
    ramp = np.asarray(colours)
    light = (shade - 0.70) * 100
    rows, cols = heights.shape
    x, y = np.arange(cols), np.arange(rows)
    # About 3.5 km. This only changes the rendering alpha, never contours or heights.
    edge = np.minimum(np.minimum(x, x[::-1])[None, :], np.minimum(y, y[::-1])[:, None])
    alpha = np.minimum(1, edge / 115) * np.interp(heights, [0, 8, 30, 120, 500], [0, 65, 110, 185, 245])
    valid = np.isfinite(heights) & (heights != band.GetNoDataValue())
    image = gdal.GetDriverByName("GTiff").Create(str(output), cols, rows, 4, gdal.GDT_Byte)
    image.SetGeoTransform(dem.GetGeoTransform())
    image.SetProjection(dem.GetProjection())
    for channel in range(3):
        values = np.interp(heights, stops, ramp[:, channel]) + light
        image.GetRasterBand(channel + 1).WriteArray(np.clip(values, 0, 255).astype("uint8"))
    image.GetRasterBand(4).SetColorInterpretation(gdal.GCI_AlphaBand)
    image.GetRasterBand(4).WriteArray(np.where(valid, alpha, 0).astype("uint8"))
    image.Close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("west", type=Path)
    parser.add_argument("east", type=Path)
    parser.add_argument("basins", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    west, south, east, north = map(str, BOUNDS)
    with tempfile.TemporaryDirectory() as temp:
        scratch = Path(temp)
        vrt = scratch / "source.vrt"
        dem = scratch / "pilot.tif"
        contour = scratch / "contours.gpkg"
        shade = scratch / "shade.tif"
        tinted = scratch / "relief.tif"
        run("gdalbuildvrt", "-q", str(vrt), str(args.west), str(args.east))
        run("gdal_translate", "-q", "-projwin", west, north, east, south, str(vrt), str(dem))
        run("gdal_contour", "-q", "-a", "elev", "-fl", *(str(z) for z in range(25, 1951, 25)),
            "-nln", "contours", "-f", "GPKG", str(dem), str(contour))
        (args.out / "labels.geojson").write_text(json.dumps(contour_labels(contour), separators=(",", ":")) + "\n")
        run("ogr2ogr", "-f", "MVT", str(args.out / "contours"), str(contour),
            "-dsco", "MINZOOM=9", "-dsco", "MAXZOOM=12", "-dsco", "COMPRESS=NO",
            "-dsco", "SIMPLIFICATION=1.5", "-dsco", "SIMPLIFICATION_MAX_ZOOM=0.6")
        run("gdaldem", "hillshade", str(dem), str(shade), "-q", "-compute_edges", "-s", "111120")
        render_relief(dem, shade, tinted)
        run("gdal2tiles.py", "--legacy", "--quiet", "--xyz", "--zoom=9-12", "--webviewer=none",
            "--tiledriver=PNG", "--processes=4", str(tinted), str(args.out / "relief"))
        for layer, extension in (("relief", "png"), ("contours", "pbf")):
            if not any((args.out / layer).rglob(f"12/*/*.{extension}")):
                raise RuntimeError(f"No maximum-zoom tiles produced for {layer}")
        for raster_tile in (args.out / "relief").rglob("*.png"):
            vector_tile = (args.out / "contours" / raster_tile.relative_to(args.out / "relief")).with_suffix(".pbf")
            if not vector_tile.exists():
                vector_tile.parent.mkdir(parents=True, exist_ok=True)
                vector_tile.touch()
        # Clip the original boundaries as lines. Clipping polygons first would
        # create straight edges on the pilot boundary that look like divides.
        run("ogr2ogr", "-dialect", "SQLITE", "-sql",
            "SELECT ST_Boundary(geometry) AS geometry, HYBAS_ID, NEXT_DOWN FROM hybas_as_lev08_v1c",
            "-clipsrc", west, south, east, north, "-simplify", ".00012", "-lco", "COORDINATE_PRECISION=5",
            str(args.out / "subbasins.geojson"), f"/vsizip/{args.basins.resolve()}/hybas_as_lev08_v1c.shp")
        (args.out / "profiles.json").write_text(json.dumps(profiles(dem), separators=(",", ":")) + "\n")
    manifest = {
        "version": 1, "bounds": BOUNDS,
        "elevation": {"product": "Copernicus GLO-30", "tiles": ["N08E099", "N08E100"],
                      "acquired": "2011–2015, with older fill where applicable",
                      "grid": "1 arc-second", "horizontalCrs": "EPSG:4326", "verticalDatum": "EGM2008 (EPSG:3855)",
                      "surface": "DSM, elevations can include buildings and vegetation",
                      "url": "https://registry.opendata.aws/copernicus-dem/",
                      "sha256": [sha256(args.west), sha256(args.east)]},
        "subbasins": {"product": "HydroBASINS Asia level 8 v1c", "sha256": sha256(args.basins),
                      "url": "https://www.hydrosheds.org/products/hydrobasins"},
        "tiles": {"minimumZoom": 9, "maximumZoom": 12,
                  "contours": "25 m, 100 m index", "raster": "XYZ PNG elevation tint and hillshade with feathered pilot edges"},
    }
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

if __name__ == "__main__":
    gdal.UseExceptions()
    main()
