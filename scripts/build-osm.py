"""Build a static OpenStreetMap snapshot from a public Geofabrik extract.

The scratch database contains OpenStreetMap geometry only. No pricing or
browser data is read. Stage into a fresh folder before replacing a live set.
"""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

from lib.osm_store import cache_db, fingerprint, fresh_snapshot
from lib.osm_features import extract
from lib.osm_tiles import package
from lib.osm_lines import package_lines


def build(source, cache, out):
    source, cache, out = Path(source), Path(cache), Path(out)
    if not source.is_file() or not source.name.endswith(".osm.pbf"):
        raise ValueError("Expected an existing .osm.pbf source")
    if out.resolve() in [cache.resolve(), *cache.resolve().parents]:
        raise ValueError("--cache must be outside --out")
    with fresh_snapshot(out) as directory, cache_db(cache) as db:
        digest = fingerprint(source)
        stamp = extract(source, db, digest)
        if not stamp:
            raise ValueError("Missing osmosis_replication_timestamp in the source extract")
        package(db, directory, stamp)
        package_lines(source, db, directory, digest)
        if fingerprint(source) != digest:
            db.execute("DELETE FROM info")
            db.execute("DELETE FROM line_info")
            db.commit()
            raise ValueError("Source file changed during packaging")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cache", type=Path, help="Optional reusable extraction database outside the site")
    args = parser.parse_args()
    if args.cache:
        build(args.extract, args.cache, args.out)
    else:
        with TemporaryDirectory(prefix="atlas-osm-") as tmp:
            build(args.extract, Path(tmp) / "features.sqlite", args.out)


if __name__ == "__main__":
    main()
