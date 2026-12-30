# Recreate the preliminary building findings

From the repository root use Python 3.9+ with the standard library. This needs
only the two local JSON inputs and the manifest at
`apps/web/src/data/buildingRevision.json`. No network, packages or images are
needed. Use a fresh output path so an unsuccessful run cannot truncate evidence.

```sh
python3 -IB -m unittest discover -s scripts/research
python3 -IB scripts/research/regenerate.py > research-bars.csv
shasum -a 256 research-bars.csv
```

Check for successful exit and compare the digest to `csvSha256` in the manifest.
For independent verification repeat in a second checkout of the same revision.
Use `cmp research-bars.csv /path/to/download.csv` to compare a UI export.
The CSV is UTF-8 without BOM, with CRLF line endings. Percentages use one
decimal place, rounding ties up. A blank percentage means no sample.
South has 0 resolved shapes in 62 reviews and should read 0.0%.

The first two fractions share a denominator of all retained map footprints.
The next five measure the fraction with a resolved roof shape, in input area
order. Open-air and unknown remain in each denominator. These selected windows
do not establish accuracy or citywide prevalence. The script checks observation
and area ID uniqueness, category consistency and sample sizes. The coverage
input contains aggregate counts only, so this check cannot validate polygon
IDs or reproduce the upstream spatial merge.

The manifest paths are relative to `apps/web`. Null dates mean undocumented.
The revision joins the first 12 hex digits of each raw file's SHA-256, coverage
first. Full hashes pin both inputs and the reviewed output. If a hash changes,
check the original bytes including line endings, source permissions, dates,
filters, all seven ratios and the UI export before approving new manifest
values. Keep the earlier manifest with its corresponding files. Never include
imagery or individual review records in this export.
