# NST urban atlas

Open /city-atlas from Operations or the station comparison. Add ?lang=en for English. All maps share a focus and scale. Select a place to change the focus. The square represents a complete 500 m cell in the study frame. Edge slivers have no cell statistics.

## Geographic scope

The frame runs from 99.909 to 99.990° E and 8.370 to 8.470° N. The dashed municipal outline is a reference. Totals cover the frame and can include roads crossing it. Coordinates use local metres per degree, rounded to one metre for display. Graph joins use the original coordinates. Other cities require their own projection, coverage checks, input data and network validation.

- Figure/ground uses OpenStreetMap and Microsoft Global ML Building Footprints. Blank areas may be unmapped. The overall ring count includes polygon interiors. Each feature contributes once to its cell by the mean of its first exterior ring vertices. Coverage varies. See public/geo/nst/building-coverage.json and CDLA-Permissive-2.0.txt.
- Vegetation uses ESA WorldCover 2021 v200. Tree, shrub and grass classes 10, 20 and 30 contribute to the share. Cropland and wetland are separate. Pixel centres determine cell assignment. This classification does not establish public access or current canopy.
- Space syntax uses a topological reach proxy on mapped road features. Each shared coordinate is a possible connection. Three steps include direct neighbours and two further connections. Splitting roads differently changes the result. This is neither angular integration nor a traffic forecast.
- Lynch uses major routes, water edges, transit and market nodes and heritage points. Resident interviews would be needed to identify perceived districts.
- Walking starts at the nearest mapped vertex within 150 m. The 1,125 m budget excludes the snap distance. It uses undirected road segments excluding trunk roads. Partial edges are counted once, including when reached from both ends. The total is street length, not trip length. Nearby facilities are sorted by straight-line proximity. The source lacks comprehensive footways and accessibility data. Never use this as evacuation routing.

## Regeneration

Run at repository root with GDAL and Python 3. Set OUT to external scratch storage. No data download or graph calculation runs on the API. The city page loads the base, cell table and selected layer, retaining visited layers for the session.

```sh
set -eo pipefail
url=https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N06E099_Map.tif
curl -fsS "$url" -o "$OUT/esa.tif"
gdal_translate -q -srcwin 10908 6360 972 1200 -of XYZ "$OUT/esa.tif" /vsistdout/ |
  python3 -c 'import sys; b=bytes(int(l.split()[2]) for l in sys.stdin.buffer); assert len(b)==972*1200; open(sys.argv[1],"wb").write(b)' "$OUT/green.raw"
python3 -B scripts/build-city-atlas.py "$OUT/green.raw"
```

[OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [Microsoft](https://github.com/microsoft/GlobalMLBuildingFootprints) · [ESA WorldCover project 2021](https://esa-worldcover.org/en/data-access), contains modified Copernicus Sentinel data (2021), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The cropped classification was run-length encoded and recoloured.
