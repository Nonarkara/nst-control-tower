#!/usr/bin/env python3
"""Publish verified GFM flood and valid-observation classes for the NST pilot.

Inputs are the three COG assets for each explicit STAC item. Convert with nearest
neighbour onto a single Mercator grid, then keep only valid observations outside
the GFM exclusion and reference-water masks. Render at 40 m for the browser,
using the maximum class across each 2x2 block to keep isolated flood detections.
The output resolution is for display. Counts use the 20 m Mercator analysis grid.
"""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from osgeo import gdal, osr

AREA = (99.62, 8.19, 100.23, 8.83)
ASSETS = ("ensemble_flood_extent", "exclusion_mask", "reference_water_mask")
COLORS = ((0, 0, 0, 0), (146, 181, 174, 70), (117, 210, 252, 248))


def grid(path, bounds=None):
    options = dict(format="MEM", dstSRS="EPSG:3857", outputType=gdal.GDT_Byte,
                   dstNodata=255, resampleAlg="near", multithread=True)
    if bounds is None:
        options.update(outputBounds=AREA, outputBoundsSRS="EPSG:4326", xRes=20, yRes=20)
    else:
        options.update(outputBounds=bounds, xRes=20, yRes=20)
    return gdal.Warp("", str(path), **options)


def build(index, sources, dest):
    records = []
    for item in index["features"]:
        item_id = item["id"]
        files = [sources / (item_id + "-" + key + ".tif") for key in ASSETS]
        if not all(p.is_file() for p in files):
            continue
        flood_grid = grid(files[0])
        x0, pw, _, y0, _, ph = flood_grid.GetGeoTransform()
        width = flood_grid.RasterXSize // 2 * 2
        height = flood_grid.RasterYSize // 2 * 2
        bounds = (x0, y0 + ph * height, x0 + pw * width, y0)
        flood = flood_grid.ReadAsArray(0, 0, width, height)
        exclusion, reference = [grid(p, bounds).ReadAsArray() for p in files[1:]]
        assert flood.shape == exclusion.shape == reference.shape
        for array, allowed in zip((flood, exclusion, reference), ({0, 1, 255}, {0, 1, 255}, {0, 1, 2, 255})):
            if not set(np.unique(array)).issubset(allowed):
                raise ValueError(f"{item_id} has undocumented pixel codes")
        valid = (flood < 2) & (exclusion == 0) & (reference == 0)
        detected = valid & (flood == 1)
        if not valid.any():
            print(f"{item_id}: excluded, zero valid observations")
            continue

        classes = np.where(detected, 2, np.where(valid, 1, 0))
        display = classes.reshape(height // 2, 2, width // 2, 2).max(axis=(1, 3))
        rgba = np.take(np.asarray(COLORS, dtype="uint8"), display, axis=0)
        img = gdal.GetDriverByName("MEM").Create("", width // 2, height // 2, 4, gdal.GDT_Byte)
        for channel, color in enumerate((gdal.GCI_RedBand, gdal.GCI_GreenBand, gdal.GCI_BlueBand, gdal.GCI_AlphaBand), 1):
            band = img.GetRasterBand(channel)
            band.SetColorInterpretation(color)
            band.WriteArray(rgba[..., channel - 1])
        path = item_id + ".png"
        gdal.GetDriverByName("PNG").CreateCopy(str(dest / path), img)

        source_crs, destination_crs = osr.SpatialReference(), osr.SpatialReference()
        source_crs.ImportFromEPSG(3857)
        destination_crs.ImportFromEPSG(4326)
        destination_crs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
        transform = osr.CoordinateTransformation(source_crs, destination_crs)
        west, south, _ = transform.TransformPoint(*bounds[:2])
        east, north, _ = transform.TransformPoint(*bounds[2:])
        stamp = item["properties"]["datetime"]
        records.append({
            "id": item_id, "kind": "detected", "label": "Sentinel-1 · Copernicus GFM",
            "sourceUrl": next(link["href"] for link in item["links"] if link["rel"] == "self"),
            "start": stamp, "end": stamp, "image": path, "bbox": [west, south, east, north],
            "validPixels": int(valid.sum()), "floodPixels": int(detected.sum()),
            "sha256": {key: hashlib.sha256(file.read_bytes()).hexdigest() for key, file in zip(ASSETS, files)},
        })
        print(f"{item_id}: {valid.sum():,} valid pixels, {detected.sum():,} flood detections")
    if not records:
        raise ValueError("No usable GFM acquisitions")
    manifest = {"source": "Copernicus Emergency Management Service · Global Flood Monitoring",
                "sourceUrl": "https://global-flood.emergency.copernicus.eu/technical-information/glofas-gfm/",
                "datasets": sorted(records, key=lambda record: record["start"], reverse=True)}
    (dest / "history-v1.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    gdal.UseExceptions()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stac", type=Path)
    parser.add_argument("sources", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    build(json.loads(args.stac.read_text()), args.sources, args.output)
