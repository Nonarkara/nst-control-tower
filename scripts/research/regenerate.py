"""Recompute the seven preliminary research ratios offline, writing CSV to stdout."""

import csv
import hashlib
import io
import json
import sys
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / "apps/web"
MANIFEST = WEB / "src/data/buildingRevision.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_input(manifest, name):
    path = WEB / manifest[name]["path"]
    data = path.read_bytes()
    require(digest(data) == manifest[name + "Sha256"], f"revision mismatch in {path}")
    return json.loads(data)


def unique_ids(items, name):
    ids = [item["id"] for item in items]
    require(all(isinstance(key, str) and key.strip() for key in ids), f"missing {name} ID")
    require(len(set(ids)) == len(ids), f"duplicate {name} ID")
    return set(ids)


def count(value):
    require(type(value) is int and value >= 0, f"invalid count {value!r}")
    return value


def ratios(coverage, study):
    original = count(coverage["originalFootprints"])
    added = count(coverage["addedFootprints"])
    total = original + added
    result = [("Original map", original, total), ("Satellite detections", added, total)]

    areas = study["areas"]
    observations = study["observations"]
    area_ids = unique_ids(areas, "area")
    require(len(area_ids) == 5, "expected five review areas")
    unique_ids(observations, "observation")
    samples, resolved = Counter(), Counter()
    for row in observations:
        area = row["area"]
        require(area in area_ids, f"unrecognized area {area}")
        shape = row["shape"]
        require(shape in ("unknown", "flat", "gabled", "hipped", "temple-tiered"),
                f"unexpected shape {shape}")
        open_air = row.get("openAir", False)
        require(type(open_air) is bool and (not open_air or shape == "unknown"),
                "invalid open-air classification")
        samples[area] += 1
        if shape != "unknown":
            resolved[area] += 1

    for area in areas:
        key = area["id"]
        require(samples[key] == count(area["visibleFootprints"]), f"sample mismatch in {key}")
        result.append((key, resolved[key], samples[key]))
    return result


def percent(n, d):
    if d == 0:
        return ""
    return (Decimal(100 * n) / d).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def regenerate():
    manifest = json.loads(MANIFEST.read_bytes())
    revision = "-".join(manifest[key + "Sha256"][:12] for key in ("coverage", "observations"))
    require(revision == manifest["revision"], "incorrect revision label")
    rows = ratios(read_input(manifest, "coverage"), read_input(manifest, "observations"))
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["series", "count", "denominator", "percent"])
    for name, n, d in rows:
        writer.writerow([name, n, d, percent(n, d)])
    data = output.getvalue().encode("utf-8")
    require(digest(data) == manifest["csvSha256"], "CSV differs from reviewed table")
    return data


if __name__ == "__main__":
    try:
        sys.stdout.buffer.write(regenerate())
    except (OSError, KeyError, TypeError, ValueError) as error:
        sys.exit(f"Research regeneration failed: {error}")
