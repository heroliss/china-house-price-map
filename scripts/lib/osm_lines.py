"""Surface transport and water lines near residential features.

Only a land-use context layer. No acoustic, emissions, safety or access model.
Coordinates are WGS84 e5 and geometry is simplified for small screens.
"""

from collections import Counter
import json
from pathlib import Path
import time

import numpy as np
import osmium as osm
import shapely as geo

from .osm_tiles import SCALE, compact, write_json, write_tiles

TAGS = {
    ("natural", "coastline"): "coast",
    ("waterway", "river"): "river",
    ("waterway", "canal"): "canal",
    ("highway", "motorway"): "motorway",
    ("highway", "trunk"): "trunk",
    ("highway", "primary"): "arterial",
    ("highway", "secondary"): "road",
    ("railway", "rail"): "tracks",
    ("railway", "light_rail"): "urbanRail",
    ("railway", "tram"): "urbanRail",
    ("railway", "subway"): "urbanRail",
}


def line_kind(tags):
    if tags.get("tunnel") not in (None, "no") or tags.get("location") in ("underground", "underwater"):
        return None
    if tags.get("covered") == "yes" or tags.get("layer", "").startswith("-"):
        return None
    if any(tags.get(k) == "yes" for k in ("disused", "abandoned", "construction", "area", "demolished")):
        return None
    if tags.get("railway") and tags.get("service") in ("yard", "siding", "spur", "crossover"):
        return None
    # An unqualified metro track is ambiguous. Only use explicitly elevated/surface ones.
    if tags.get("railway") == "subway" and tags.get("bridge") in ("no", None) and tags.get("location") != "surface":
        return None
    for tag in TAGS:
        if tags.get(tag[0]) == tag[1]:
            return TAGS[tag]
    return None


def extract_lines(source, db, timestamp, digest):
    # The area extract uses an area-only filter and cannot recover open ways.
    key = json.dumps([timestamp, digest, 1])
    db.execute("CREATE TABLE IF NOT EXISTS line_info (key TEXT)")
    if db.execute("SELECT key FROM line_info").fetchone() == (key,):
        return
    db.execute("DELETE FROM line_info")
    db.execute("DROP TABLE IF EXISTS paths")
    db.execute("CREATE TABLE paths (id INTEGER, kind TEXT, name TEXT, geom BLOB)")
    db.commit()
    reader = osm.FileProcessor(str(source))
    if reader.header.get("osmosis_replication_timestamp") != timestamp:
        raise ValueError("Road and residential snapshots disagree")
    reader.with_locations("sparse_file_array")
    reader.with_filter(osm.filter.EntityFilter(osm.osm.WAY))
    reader.with_filter(osm.filter.TagFilter(*TAGS))
    factory = osm.geom.WKBFactory()
    start = time.monotonic()
    counts, rows = Counter(), []

    def flush():
        db.executemany("INSERT INTO paths VALUES(?,?,?,?)", rows)
        db.commit()
        rows.clear()

    for way in reader:
        tags = dict(way.tags)
        kind = line_kind(tags)
        if not kind:
            continue
        name = (tags.get("name:zh") or tags.get("name") or tags.get("ref") or "").strip()[:80]
        if kind == "canal" and not name:
            continue
        try:
            value = bytes.fromhex(factory.create_linestring(way))
        except (RuntimeError, osm.InvalidLocationError):
            continue
        counts[kind] += 1
        rows.append((way.id, kind, name, value))
        if len(rows) >= 32768:
            flush()
            if sum(counts.values()) % 524288 == 0:
                print("Read", sum(counts.values()), "ways", round(time.monotonic() - start), "s", flush=True)
    flush()
    if sum(counts.values()) < 100:
        raise ValueError("Empty line extract")
    db.execute("INSERT INTO line_info VALUES(?)", (key,))
    db.commit()
    print("Source ways", counts, flush=True)


def residential_grid(out, index):
    # Keep a generous 3x3 neighbourhood of ~3 km cells around housing,
    # including the surveyed building stock outside known developments.
    points = set()
    for field, prefix, layers in [("tiles", "tile", ["res"]), ("context", "land", ["land", "building"])]:
        for i in range(len(index[field])):
            data = json.loads((out / f"{prefix}-{i}.json").read_bytes())
            for layer in layers:
                for row in data[layer]:
                    points.add((row[2] // 3000, row[3] // 3000))
    return {((x + dx) * 10000 + y + dy) for x, y in points for dx in (-1, 0, 1) for dy in (-1, 0, 1)}


def path_parts(coords):
    start = 0
    for i in range(1, len(coords)):
        if i - start < 128 and max(abs(coords[i][j] - coords[start][j]) for j in (0, 1)) <= 2200:
            continue
        if i - start > 1:
            yield coords[start:i]
            start = i - 1
    if len(coords) - start > 1:
        yield coords[start:]


def near_paths(db, grid):
    reader = db.execute("SELECT id,kind,name,geom FROM paths ORDER BY rowid")
    while rows := reader.fetchmany(8192):
        ways = geo.from_wkb([r[3] for r in rows])
        simple = geo.simplify(ways, .000035, preserve_topology=False)
        # Avoid gaps in long straight reaches even when neither end is near a home.
        # Coincident coordinates can form zero-length LineStrings. GEOS
        # cannot segmentize those. They are discarded by E5 deduplication.
        long = geo.length(simple) > .014
        if np.any(long):
            simple[long] = geo.segmentize(simple[long], .014)
        coordinates = np.rint(geo.get_coordinates(simple) * SCALE).astype(np.int32)
        offsets = np.cumsum(geo.get_num_coordinates(simple))
        for (oid, kind, name, _), start, end in zip(rows, np.r_[0, offsets[:-1]], offsets):
            points = coordinates[start:end].tolist()
            if not any(x // 3000 * 10000 + y // 3000 in grid for x, y in points):
                continue
            for part in path_parts(points):
                if not any(x // 3000 * 10000 + y // 3000 in grid for x, y in part):
                    continue
                chain = part[0].copy()
                x, y = part[0]
                west = east = x
                south = north = y
                for a, b in part[1:]:
                    if a == x and b == y:
                        continue
                    chain.extend((a - x, b - y))
                    x, y = a, b
                    west, east = min(west, x), max(east, x)
                    south, north = min(south, y), max(north, y)
                if len(chain) < 4:
                    continue
                yield kind, ((west + east) // 2, (south + north) // 2, "lines",
                             compact([oid, kind, name, chain]), [west, south, east, north])


def package_lines(source, db, directory, digest):
    out = Path(directory)
    index = json.loads((out / "index.json").read_bytes())
    start = time.monotonic()
    extract_lines(source, db, index["timestamp"], digest)
    grid = residential_grid(out, index)
    paths, counts = [], Counter()
    for kind, record in near_paths(db, grid):
        counts[kind] += 1
        paths.append(record)
    print("Line coverage", len(paths), "parts", counts, flush=True)
    index["lines"] = write_tiles(out, paths, "line", ["lines"])
    index["lineKinds"] = counts
    write_json(out / "index.json", index)
    print(len(index["lines"]), "line tiles in", round(time.monotonic() - start), "s", flush=True)
