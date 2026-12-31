"""Read a Geofabrik extract once, assembling OSM multipolygons with libosmium.

The SQLite file is private scratch space. It never contains housing prices or
anything from browser caches. Keep it outside the site and rebuild on tag changes.
"""
from collections import Counter
import hashlib
import json
from pathlib import Path
import time

import osmium as osm

CATALOG_FILE = Path(__file__).resolve().parents[2] / "src" / "osm-catalog.json"
CATALOG = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
TAGS = {tuple(tag.split("=", 1)): kind for kind, props in CATALOG.items() for tag in props["tags"]}
PRIORITY = {kind: i for i, kind in enumerate(CATALOG)}
HOMES = ("apartments", "residential", "house", "terrace", "semidetached_house", "detached")
FILTER = [*TAGS, ("landuse", "residential"), ("public_transport", "station"),
          ("public_transport", "platform"), *(("building", typ) for typ in HOMES)]
# Only features whose tags identify a facility even without a proper name.
ANONYMOUS = {"exit", "bus", "busHub", "market", "park", "beach", "hospital", "school",
             "kindergarten", "sports", "sewage", "waste", "industry", "factory", "plant",
             "port", "quarry", "depot", "ferry", "view", "museum", "clinic", "pharmacy",
             "shop", "mall", "library", "campus", "tram"}
REVISION = 1


def kind_of(tags):
    if tags.get("landuse") == "residential":
        return "res"
    if tags.get("building") in HOMES:
        return "building"
    if tags.get("railway") == "subway_entrance":
        return "exit"
    if tags.get("public_transport") == "platform" and tags.get("bus") == "yes":
        return "bus"
    if tags.get("public_transport") == "station" or tags.get("railway") in ("station", "halt"):
        if tags.get("station") == "subway" or tags.get("subway") == "yes":
            return "subway"
        if tags.get("bus") == "yes" and tags.get("train") != "yes":
            return "busHub"
        if tags.get("train") == "yes":
            return "rail"
    return min((TAGS[p] for p in tags.items() if p in TAGS), key=PRIORITY.get, default=None)


def name_of(tags, kind):
    # An entrance number is useful as given. Never infer which station it serves.
    text = tags.get("name:zh") or tags.get("name") or ""
    if kind == "exit":
        ref = (tags.get("ref") or tags.get("local_ref") or "").strip()[:16]
        if ref and ref not in text:
            text = f"{text} {ref}口" if text else f"地铁 {ref}口"
    return " ".join(text.split())[:100]


def extract(source, db, digest):
    """Reuse a complete local pass when experimenting with tile layout."""
    tag = json.dumps([REVISION, digest, hashlib.sha256(CATALOG_FILE.read_bytes()).hexdigest()])
    db.execute("CREATE TABLE IF NOT EXISTS info (signature TEXT, stamp TEXT)")
    found = db.execute("SELECT stamp FROM info WHERE signature=?", (tag,)).fetchone()
    if found:
        print(f"Using local feature cache {found[0]}", flush=True)
        return found[0]
    # Only the explicit staging database is disposable. A partial pass has no signature.
    db.execute("DELETE FROM info")
    db.execute("DROP TABLE IF EXISTS features")
    db.execute("CREATE TABLE features (kind TEXT, ref TEXT, name TEXT, x INT, y INT, wkb BLOB)")
    db.commit()
    reader = osm.FileProcessor(str(source))
    timestamp = reader.header.get("osmosis_replication_timestamp", "")
    print(f"Extracting {source.name} · {timestamp}", flush=True)
    reader.with_locations("sparse_file_array").with_areas(osm.filter.TagFilter(*FILTER))
    reader.with_filter(osm.filter.EntityFilter(osm.osm.AREA | osm.osm.NODE))
    reader.with_filter(osm.filter.TagFilter(*FILTER))
    factory = osm.geom.WKBFactory()
    counts = Counter()
    start = time.monotonic()
    batch = []

    def save():
        db.executemany("INSERT INTO features VALUES(?,?,?,?,?,?)", batch)
        db.commit()
        batch.clear()

    for obj in reader:
        tags = dict(obj.tags)
        if any(tags.get(k) == "yes" for k in ("disused", "abandoned", "demolished", "construction")):
            continue
        kind = kind_of(tags)
        if not kind:
            continue
        if kind == "airport" and (tags.get("military") or tags.get("aerodrome:type") == "military"):
            continue
        if kind == "park" and tags.get("access") == "private":
            continue
        name = name_of(tags, kind)
        if kind not in {"res", "building"} and not name and kind not in ANONYMOUS:
            continue
        if obj.is_node():
            if kind in {"res", "building"} or not obj.location.valid():
                continue
            ref = "n" + str(obj.id)
            batch.append((kind, ref, name, round(obj.location.lon * 1e5), round(obj.location.lat * 1e5), None))
        else:
            if tags.get("area") == "no":
                continue
            try:
                wkb = bytes.fromhex(factory.create_multipolygon(obj))
            except (RuntimeError, ValueError):
                counts["geometry_error"] += 1
                continue
            ref = ("w" if obj.from_way() else "r") + str(obj.orig_id())
            batch.append((kind, ref, name, None, None, wkb))
        counts[kind] += 1
        if len(batch) == 10_000:
            save()
            if counts.total() % 250_000 < 10_000:
                print(f"  {counts.total():,} features · {time.monotonic()-start:.0f}s", flush=True)
    save()
    db.execute("CREATE INDEX by_kind ON features(kind)")
    db.execute("INSERT INTO info VALUES(?,?)", (tag, timestamp))
    db.commit()
    print(f"Extracted {counts.total():,} features in {time.monotonic()-start:.0f}s", dict(counts), flush=True)
    return timestamp
