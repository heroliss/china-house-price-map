"""Build a static, independent ODbL collection of residential ways and nearby amenities.

Use a public Geofabrik China .osm.pbf extract (not a user's browser/server cache).
The frontend converts WGS84 on demand. This job has no pricing inputs.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import time

import osmium as osm

E5 = 100_000
CELL = 3_000  # prefilter amenities near mapped landuse, in 0.03° cells
KINDS = {
    "amenity": {
        "hospital": "hospital", "clinic": "hospital", "school": "school",
        "kindergarten": "school", "marketplace": "shop",
    },
    "leisure": {"park": "park"},
    "shop": {"supermarket": "shop", "mall": "shop", "department_store": "shop"},
    "place": {k: "place" for k in ["suburb", "town", "neighbourhood", "quarter", "village"]},
    "railway": {"station": "rail"},
}
TAGS = [(key, value) for key, group in KINDS.items() for value in group]


def kind_of(tags):
    if tags.get("station") == "subway":
        return None  # separate network in data/china_metro.json
    for key, group in KINDS.items():
        kind = group.get(tags.get(key))
        if kind:
            return kind
    return None


def clean_name(tags):
    return (tags.get("name:zh") or tags.get("name") or "").strip()[:100]


def coordinates(node):
    return round(node.location.lon * E5), round(node.location.lat * E5)


def extract(source):
    """Process ways first. Only keep node locations referenced by named features."""
    ways = []
    needed = set()
    reader = osm.FileProcessor(source, osm.osm.WAY)
    timestamp = reader.header.get("osmosis_replication_timestamp", "")
    reader.with_filter(osm.filter.TagFilter(("landuse", "residential"), *TAGS))
    reader.with_filter(osm.filter.KeyFilter("name", "name:zh"))
    for way in reader:
        name = clean_name(way.tags)
        if not name or not way.is_closed():
            continue
        kind = "res" if way.tags.get("landuse") == "residential" else kind_of(way.tags)
        if not kind:
            continue
        refs = tuple(n.ref for n in way.nodes)[:-1]
        if len(refs) < 3 or len(refs) > 1600:
            continue
        # A representative point suffices for amenities. Avoid reading all
        # boundary vertices of large parks or school grounds.
        if kind != "res" and len(refs) > 10:
            refs = refs[::max(1, len(refs) // 8)]
        ways.append((kind, name, refs, way.id))
        needed.update(refs)

    print(f"{timestamp}: {len(ways):,} named ways, {len(needed):,} node IDs", flush=True)
    nodes = osm.FileProcessor(source, osm.osm.NODE).with_filter(osm.filter.IdFilter(needed))
    del needed
    coords = {n.id: coordinates(n) for n in nodes if n.location.valid()}
    del nodes

    homes = []
    pois = []
    active = set()
    for kind, name, refs, way_id in ways:
        try:
            points = [coords[i] for i in refs]
        except KeyError:
            continue
        xx, yy = zip(*points)
        x, y = (max(xx) + min(xx)) // 2, (max(yy) + min(yy)) // 2
        if kind != "res":
            pois.append((x, y, kind, name))
            continue
        # Exclude village/city-sized zones. A place name alone is insufficient
        # evidence for a community boundary.
        if max(max(xx) - min(xx), max(yy) - min(yy)) > 4000:
            continue
        if len(set(points)) < 3 or abs(signed_area(points)) < 150:
            continue
        homes.append((x, y, name, way_id, points))
        active.add((x // CELL, y // CELL))

    del ways, coords
    print(f"{len(homes):,} residential rings, {len(active):,} occupied cells", flush=True)
    nearby = {(i + a, j + b) for i, j in active for a in range(-1, 2) for b in range(-1, 2)}
    reader = osm.FileProcessor(source, osm.osm.NODE)
    reader.with_filter(osm.filter.TagFilter(*TAGS))
    reader.with_filter(osm.filter.KeyFilter("name", "name:zh"))
    for node in reader:
        if not node.location.valid():
            continue
        x, y = coordinates(node)
        if (x // CELL, y // CELL) not in nearby:
            continue
        name = clean_name(node.tags)
        kind = kind_of(node.tags)
        if name and kind:
            pois.append((x, y, kind, name))

    unique = {}
    for x, y, kind, name in pois:
        if (x // CELL, y // CELL) in nearby:
            unique[(round(x / 45), round(y / 45), kind, name)] = (x, y, kind, name)
    return timestamp, homes, list(unique.values())


def signed_area(points):
    return sum(x * points[i - 1][1] - y * points[i - 1][0] for i, (x, y) in enumerate(points))


def encode_home(item):
    _, _, name, way_id, points = item
    # The first coordinate pair is absolute. Remaining pairs are integer deltas.
    flat = [way_id, name]
    last_x = last_y = 0
    for x, y in points:
        if x != last_x or y != last_y:
            flat.extend([x - last_x, y - last_y])
            last_x, last_y = x, y
    return flat


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        f.write("\n")
    tmp.replace(path)


def publish(out, timestamp, homes, pois):
    """Partition sparse geography by adaptive tiles, capping payload on dense city centres."""
    out.mkdir(parents=True, exist_ok=True)
    tiles = []
    search = defaultdict(list)

    def split(records):
        west = min(r[0] for r in records)
        east = max(r[0] for r in records)
        south = min(r[1] for r in records)
        north = max(r[1] for r in records)
        size = sum((55 + len(r[4]) * 9) if len(r) == 5 else 55 for r in records)
        if size > 180_000 and len(records) > 1:
            axis = 0 if east - west > north - south else 1
            records.sort(key=lambda r: r[axis])
            mid = len(records) // 2
            split(records[:mid])
            split(records[mid:])
            return
        idx = len(tiles)
        outlines = [encode_home(r) for r in records if len(r) == 5]
        amenities = [r for r in records if len(r) == 4]
        tiles.append([west, south, east, north, len(outlines), len(amenities)])
        write_json(out / f"tile-{idx}.json", {"res": outlines, "pois": amenities})
        for r in records:
            if len(r) == 5:
                search[r[2][0]].append(r[:4])

    if not homes:
        raise ValueError("No named residential ways found")
    split(homes + pois)
    groups = [[] for _ in range(16)]
    for char in sorted(search):
        groups[ord(char) % len(groups)].extend(search[char])
    for i, group in enumerate(groups):
        write_json(out / f"names-{i}.json", sorted(group, key=lambda r: r[2]))
    write_json(out / "index.json", {
        "schema": 1, "source": "© OpenStreetMap contributors via Geofabrik",
        "license": "https://www.openstreetmap.org/copyright", "timestamp": timestamp,
        "res": len(homes), "pois": len(pois), "tiles": tiles, "nameGroups": len(groups),
    })
    print(f"{len(tiles)} tiles, {len(homes):,} residential outlines, {len(pois):,} amenities")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "osm")
    args = parser.parse_args()
    start = time.monotonic()
    publish(args.out, *extract(str(args.extract)))
    print(f"Done in {time.monotonic() - start:.1f} seconds")
