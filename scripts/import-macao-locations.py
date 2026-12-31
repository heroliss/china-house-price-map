#!/usr/bin/env python3
"""Verify Macao names inside DSEC's statistical zones (separate geographic refresh).

Only request apartment names already printed in DSF tables and their points,
never unit, owner, address or tax information. Output includes no prices.
"""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import re
import urllib.parse

from lib.public_http import reader

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://www.dsec.gov.mo/CensusGIS/rest/services/Production2021/Census2021_Density23_CN_v2/MapServer/"
NAME = "CensusGIS.dbo.M4fiTB30_Predio_20210731_Gis.Nome_Edf_C_Unicode"
ZONE_FIELDS = dict(where="Zona IS NOT NULL", outFields="Zona,Desc_C", returnGeometry="true")
TABLE = ROOT / "data/china_estate_references.json"


def in_grid(x, y):
    # The server reports WKID 3064 (which actually names an Italian CRS).
    # Reject transformed values, truncated rings and mixed coordinate units.
    return 18000 <= x <= 27000 and 8000 <= y <= 21500


def zone_rings(feature):
    rings = feature["geometry"]["rings"]
    if not rings or not all(len(r) >= 4 and all(in_grid(*pt) for pt in r) and r[0] == r[-1] for r in rings):
        return None
    return rings


def zones(get):
    import shapely as geo
    result = {}
    for file, options in [("zones-native.json", {}), ("dsec-boundaries.json", dict(outSR=4326, maxAllowableOffset=.000002))]:
        # Some releases of this public layer leave part of the native result
        # empty. The second representation contains unconverted local rings
        # for those zones. Keep only raw grid values in both cases.
        url = BASE + "2/query?" + urllib.parse.urlencode({**ZONE_FIELDS, **options, "f": "json"})
        for f in json.loads(get(file, url))["features"]:
            number = f["attributes"]["Zona"]
            if number not in range(1, 24) or number in result:
                continue
            rings = zone_rings(f)
            if rings is None:
                continue
            shape = geo.Polygon()
            for ring in rings:
                poly = geo.Polygon(ring)
                shape = shape.symmetric_difference(poly if poly.is_valid else poly.buffer(0))
            if shape.is_valid and shape.geom_type in ("Polygon", "MultiPolygon") and shape.area > 5000:
                result[number] = (f["attributes"]["Desc_C"], shape)
        if len(result) == 23:
            break
    if len(result) != 23 or not 28e6 <= sum(g.area for _, g in result.values()) <= 36e6:
        raise ValueError("统计分区几何缺失，停止写入")
    return result


def positions(get, names):
    result = defaultdict(list)
    for pos in range(0, len(names), 20):
        group = names[pos:pos+20]
        if not all(re.fullmatch(r"[\u3400-\u9fffＡ-ＺA-Z0-9]{2,24}", n) for n in group):
            raise ValueError("楼名格式有误")
        query = dict(where=NAME + " IN (" + ",".join("'" + n + "'" for n in group) + ")",
                     outFields=NAME, returnGeometry="true", f="json")
        payload = json.loads(get(f"geo{pos}.json", BASE + "3/query?" + urllib.parse.urlencode(query)))
        if payload.get("exceededTransferLimit"):
            raise ValueError("楼宇点结果有截断")
        for entry in payload["features"]:
            name = entry["attributes"][NAME]
            p = entry["geometry"]
            if name not in group or not in_grid(p["x"], p["y"]):
                raise ValueError("楼名或坐标与请求不符")
            result[name].append((p["x"], p["y"]))
    return result


def convert(area, refs, records):
    from pyproj import Transformer
    import shapely as geo
    transform = Transformer.from_crs(8433, 4326, always_xy=True)
    def coords(p):
        lon, lat = transform.transform(*p)
        if not 113.49 < lon < 113.64 or not 22.08 < lat < 22.25:
            raise ValueError("转换位置超出澳门范围")
        return round(lon * 1e5), round(lat * 1e5)
    masks = {}
    for num, (name, shape) in sorted(area.items()):
        rings = []
        for part in geo.get_parts(shape.simplify(1.5, preserve_topology=True)):
            rings.extend([[coords(p) for p in ring.coords] for ring in [part.exterior, *part.interiors]])
        masks[num] = {"name": name, "rings": rings}
    points = []
    for r in records:
        valid = [p for p in refs.get(r["n"], []) if area[r["zone"]][1].contains(geo.Point(p))]
        if not valid or len(valid) > 200 or any(math.dist(p, q) > 350 for p in valid for q in valid):
            continue
        # A representative building of this estate, never an address or an entrance.
        anchor = min(valid, key=lambda p: (sum(math.dist(p, q) for q in valid), p))
        points.append([r["zone"], r["n"], *coords(anchor), len(valid)])
    if len(points) < 70:
        raise ValueError("同区楼宇定位覆盖不足")
    return dict(source=BASE + "2", zones=masks), dict(source=BASE + "3", points=points)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Replay locally saved DSEC responses")
    parser.add_argument("--out", type=Path, default=ROOT / "data")
    args = parser.parse_args()
    records = json.loads(TABLE.read_text(encoding="utf8"))["mo"]["records"]
    names = sorted({r["n"] for r in records if re.fullmatch(r"[\u3400-\u9fffＡ-ＺA-Z0-9]{2,24}", r["n"])})
    get = reader(args.input)
    masks, pts = convert(zones(get), positions(get, names), records)
    for filename, doc in [("geo/mo-statistical-zones.json", masks), ("macau_estate_places.json", pts)]:
        out = args.out / filename
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")
        tmp.replace(out)
    print(len(masks["zones"]), "个分区", len(pts["points"]), "处楼宇参考点")


if __name__ == "__main__":
    main()
