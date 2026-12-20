#!/usr/bin/env python3
"""Extract the Royal Thai Survey Department ADM3 features for province 80.

Use the publisher's six-digit adm3_srcid, not HDX's own hierarchical p-code.
The source download is the GeoJSON archive from HDX dataset cod-ab-tha.
"""
import argparse
import json
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    selected = []
    with zipfile.ZipFile(args.archive) as archive, archive.open("tha_admin3.geojson") as source:
        for line in source:
            if b'"adm1_srcid":"TH80"' not in line:
                continue
            feature = json.loads(line.rstrip().rstrip(b","))
            p = feature["properties"]
            code = re.fullmatch(r"TH(80[0-9]{4})", p.get("adm3_srcid") or "")
            if not code or p.get("adm2_srcid") != "TH" + code[1][:4]:
                raise ValueError("Inconsistent boundary source code")
            feature["properties"] = dict(code=code[1], nameTh=p["adm3_name1"], nameEn=p["adm3_name"],
                                         districtTh=p["adm2_name1"], districtEn=p["adm2_name"])
            selected.append(feature)
    if not selected or len({f["properties"]["code"] for f in selected}) != len(selected):
        raise ValueError("Missing or duplicate province 80 boundaries")
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "nst.geojson"
        source.write_text(json.dumps({"type":"FeatureCollection","features":selected},ensure_ascii=False))
        subprocess.run(["ogr2ogr", "-makevalid", "-simplify", ".00012", "-nlt", "PROMOTE_TO_MULTI", "-lco", "COORDINATE_PRECISION=5",
                        str(args.output), str(source)], check=True)
    print(len(selected), "NST source-coded tambon boundaries")


if __name__ == "__main__":
    main()
