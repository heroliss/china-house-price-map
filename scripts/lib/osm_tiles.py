"""Partition named housing, reference footprints and facilities independently.

All geometry is quantized WGS84. A positive polygon ID is a way, a negative
ID is a relation. SVG even-odd fill preserves holes and disconnected outers.
"""
from collections import Counter, defaultdict
import json
from pathlib import Path
import time

import numpy as np
import shapely as geo

SCALE = 100_000
TILE_TARGET = 245_000
CATALOG_FILE = Path(__file__).resolve().parents[2] / "src" / "osm-catalog.json"
SHADE_KINDS = {k for k, v in json.loads(CATALOG_FILE.read_text(encoding="utf-8")).items() if v.get("footprint")}
# Size thresholds (in squared e5 units) for unnamed features. Do not turn
# an unlabelled peak, courtyard or rooftop panel into a landmark.
MIN_UNNAMED = {"park": 2500, "industry": 6000, "depot": 5000, "plant": 2000, "view": None,
               "factory": 1200, "quarry": 2500, "sports": 1200, "beach": 800}


def compact(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes((data if isinstance(data, bytes) else compact(data)) + b"\n")
    tmp.replace(path)


def batches(db, where, chunk=8192):
    reader = db.execute("SELECT kind,ref,name,x,y,wkb FROM features WHERE " + where)
    while batch := reader.fetchmany(chunk):
        yield batch


def decode(rows):
    areas = geo.from_wkb([row[-1] for row in rows], on_invalid="ignore")
    keep = geo.is_valid(areas) & ~geo.is_empty(areas) & (geo.area(areas) > 0)
    return [rows[i] for i in np.flatnonzero(keep)], areas[keep]


def anchors(areas):
    """Choose a centre on the feature, including for concave shapes and holes."""
    areas = np.asarray(areas, dtype=object)
    pts = geo.centroid(areas)
    outside = ~geo.contains(areas, pts)
    pts[outside] = geo.point_on_surface(areas[outside])
    return pts


def rounded_xy(pts):
    return np.rint(geo.get_coordinates(pts) * SCALE).astype(np.int32)


def rings_of(areas):
    polys, owners = geo.get_parts(areas, return_index=True)
    rings, poly_indices = geo.get_rings(polys, return_index=True)
    coords = np.rint(geo.get_coordinates(rings) * SCALE).astype(np.int32)
    offsets = np.cumsum(geo.get_num_coordinates(rings))
    delta = np.diff(coords, axis=0, prepend=np.zeros((1, 2), dtype=np.int32))
    starts = np.r_[0, offsets[:-1]]
    delta[starts] = coords[starts]
    encoded = [[] for _ in range(len(areas))]
    for owner, start, end in zip(owners[poly_indices], starts, offsets):
        encoded[owner].append(delta[start:end-1].ravel().tolist())
    return encoded


def shape_records(rows, areas, group):
    if not rows:
        return
    if group == "shade":
        areas = geo.simplify(areas, 0.00004, preserve_topology=True)
    large = geo.get_num_coordinates(areas) > 1500
    if large.any():
        areas = areas.copy()
        areas[large] = geo.simplify(areas[large], 0.000025, preserve_topology=True)
    areas = geo.set_precision(areas, 1 / SCALE)
    sizes = geo.area(areas) * SCALE**2
    limit = {"res": 75, "building": 8, "shade": 1800}[group]
    bbox = geo.bounds(areas)
    span = np.maximum(bbox[:, 2] - bbox[:, 0], bbox[:, 3] - bbox[:, 1]) * SCALE
    keep = (sizes >= limit) & (span <= (4000 if group == "building" else 18000)) & (geo.get_num_coordinates(areas) <= 6000)
    if not keep.any():
        return
    subset = areas[keep]
    bounds = np.rint(bbox[keep] * SCALE).astype(np.int32).tolist()
    centers = rounded_xy(anchors(subset)).tolist()
    rings = rings_of(subset)
    for i, j in enumerate(np.flatnonzero(keep)):
        kind, ref, name = rows[j][:3]
        value = int(ref[1:]) * (-1 if ref[0] == "r" else 1)
        x, y = centers[i]
        if not rings[i]:
            continue
        layer = group
        if group == "res" and (not name or span[j] > 4000 or sizes[j] > 12_000_000):
            layer = "land"
        fields = [value, kind if group == "shade" else name, x, y, *rings[i]]
        yield (x, y, layer, compact(fields), bounds[i]), value, name


def write_tiles(out, records, prefix, layers):
    """Split by local density and use the actual geometry bounds at tile edges."""
    tiles = []
    keys = [compact(k) for k in layers]

    def split(chunk):
        if not chunk:
            return
        if len(chunk) > 1 and sum(len(r[3]) + 1 for r in chunk) > TILE_TARGET:
            west, east = min(r[0] for r in chunk), max(r[0] for r in chunk)
            south, north = min(r[1] for r in chunk), max(r[1] for r in chunk)
            axis = 0 if east - west >= north - south else 1
            chunk.sort(key=lambda r: r[axis])
            mid = len(chunk) // 2
            split(chunk[:mid])
            split(chunk[mid:])
            return
        buckets = {key: [] for key in layers}
        w, s, e, n = 18000000, 9000000, -18000000, -9000000
        for x, y, layer, encoded, bounds in chunk:
            buckets[layer].append(encoded)
            left, bottom, right, top = bounds or (x, y, x, y)
            w, s, e, n = min(w, left), min(s, bottom), max(e, right), max(n, top)
        data = b"{" + b",".join(key + b":[" + b",".join(items) + b"]"
                                  for key, items in zip(keys, buckets.values())) + b"}"
        write_json(out / f"{prefix}-{len(tiles)}.json", data)
        tiles.append([w, s, e, n, *[len(items) for items in buckets.values()]])

    split(records)
    return tiles


def package(db, out, timestamp):
    start = time.monotonic()
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    main, extra, index_rows, all_areas = [], [], [], []
    stats = Counter()
    pois = Counter()
    for batch in batches(db, "kind='res'"):
        rows, areas = decode(batch)
        all_areas.append(areas)
        for entry, value, name in shape_records(rows, areas, "res"):
            layer = entry[2]
            stats[layer] += 1
            if value < 0:
                stats["relations"] += 1
            if layer == "res":
                main.append(entry)
                index_rows.append([entry[0], entry[1], name, value])
            else:
                extra.append(entry)
    if not main:
        raise ValueError("No named residential land in extract")
    print("Residential land", dict(stats), flush=True)
    # Suppress building duplicates even if the enclosing polygon has no name.
    tree = geo.STRtree(np.concatenate(all_areas))
    del all_areas
    for batch in batches(db, "kind='building'"):
        rows, areas = decode(batch)
        if not rows:
            continue
        covered = tree.query(anchors(areas), predicate="covered_by")[0]
        outside = np.ones(len(rows), dtype=bool)
        outside[covered] = False
        rows = [rows[i] for i in np.flatnonzero(outside)]
        for entry, _, _ in shape_records(rows, areas[outside], "building"):
            stats["building"] += 1
            extra.append(entry)
    del tree
    print("Outside buildings", stats["building"], flush=True)
    # Preserve separate entrances and bus stops on either side of a street.
    seen = set()
    for batch in batches(db, "kind NOT IN ('building','res')"):
        points = [row[:5] for row in batch if row[-1] is None and (row[2] or row[0] not in MIN_UNNAMED)]
        polygons = [row for row in batch if row[-1] is not None]
        if polygons:
            rows, areas = decode(polygons)
            xy = rounded_xy(anchors(areas)).tolist()
            sizes = geo.area(areas) * SCALE**2
            idx = []
            for i, (kind, ref, name, *_) in enumerate(rows):
                minimum = MIN_UNNAMED.get(kind, 0)
                if not name and (minimum is None or sizes[i] < minimum):
                    continue
                points.append((kind, ref, name, *xy[i]))
                if kind in SHADE_KINDS and sizes[i] >= 1800:
                    idx.append(i)
            for entry, _, _ in shape_records([rows[i] for i in idx], areas[idx], "shade"):
                stats["shade"] += 1
                extra.append(entry)
        for kind, ref, name, x, y in points:
            precision = 5 if kind in {"exit", "bus", "tram"} else 20
            marker = (round(x / precision), round(y / precision), kind, name)
            if marker in seen:
                continue
            seen.add(marker)
            pois[kind] += 1
            main.append((x, y, "pois", compact([x, y, kind, name, ref]), None))
    del seen
    search = defaultdict(list)
    for row in index_rows:
        search[ord(row[2][0]) % 24].append(row)
    for i in range(24):
        write_json(out / f"names-{i}.json", sorted(search[i], key=lambda r: (r[2], r[3])))
    del search, index_rows
    print("Mapping", len(main), "core and", len(extra), "context features", flush=True)
    tiles = write_tiles(out, main, "tile", ["res", "pois"])
    del main
    context = write_tiles(out, extra, "land", ["land", "building", "shade"])
    index = {
        "schema": 2, "source": "© OpenStreetMap contributors via Geofabrik",
        "license": "https://www.openstreetmap.org/copyright", "timestamp": timestamp,
        "res": stats["res"], "pois": pois.total(), "nameGroups": 24,
        "land": stats["land"], "building": stats["building"], "shade": stats["shade"],
        "relations": stats["relations"], "kinds": dict(sorted(pois.items())),
        "tiles": tiles, "context": context,
    }
    write_json(out / "index.json", index)
    print(f"{len(tiles)} primary tiles, {len(context)} context tiles · {time.monotonic()-start:.1f}s",
          dict(stats), dict(pois), flush=True)
    return index
