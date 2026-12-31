"""Importer safeguards. The geometry group runs only on import workstations."""
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from lib.osm_store import cache_db, fingerprint, fresh_snapshot

try:
    import shapely as geo
    from lib.osm_features import kind_of
    from lib.osm_lines import line_kind
    from lib.osm_tiles import anchors, rings_of
except ModuleNotFoundError:
    geo = None


class PrivateCacheTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "cache.sqlite"

    def test_unrelated_database_is_untouched(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("CREATE TABLE features(id INTEGER)")
            db.execute("INSERT INTO features VALUES (42)")
        before = self.path.read_bytes()
        with self.assertRaises(ValueError), cache_db(self.path):
            self.fail("unowned cache was opened")
        self.assertEqual(before, self.path.read_bytes())

    def test_private_cache_is_reusable(self):
        with cache_db(self.path) as db:
            db.execute("CREATE TABLE features(id INTEGER)")
            db.execute("INSERT INTO features VALUES (42)")
        with cache_db(self.path) as db:
            self.assertEqual(db.execute("SELECT id FROM features").fetchone(), (42,))

    def test_digest_tracks_contents_even_when_mtime_and_size_match(self):
        self.path.write_bytes(b"example1")
        orig = fingerprint(self.path)
        stamp = self.path.stat().st_mtime_ns
        self.path.write_bytes(b"example2")
        os.utime(self.path, ns=(stamp, stamp))
        self.assertNotEqual(orig, fingerprint(self.path))

    def test_no_partial_publication_or_overwrites(self):
        out = self.path.parent / "snapshot"
        with self.assertRaises(RuntimeError), fresh_snapshot(out) as stage:
            (stage / "one").write_bytes(b"partial")
            raise RuntimeError("stopped")
        self.assertFalse(out.exists())
        with fresh_snapshot(out) as stage:
            (stage / "one").write_bytes(b"ok")
        with self.assertRaises(FileExistsError), fresh_snapshot(out):
            self.fail("accepted an existing output directory")
        self.assertEqual((out / "one").read_bytes(), b"ok")


@unittest.skipUnless(geo is not None, "OSM import dependencies not installed")
class GeometryTests(unittest.TestCase):
    def test_holes_preserved_and_label_point_is_on_shape(self):
        area = geo.Polygon([(0, 0), (0, 5), (5, 5), (5, 0)],
                           [[(1, 1), (4, 1), (4, 4), (1, 4)]])
        self.assertFalse(area.contains(area.centroid))
        self.assertTrue(area.contains(anchors([area])[0]))
        self.assertEqual([len(r) for r in rings_of([area])[0]], [8, 8])

    def test_transit_and_surface_classification(self):
        self.assertEqual(kind_of({"railway": "station", "subway": "yes"}), "subway")
        self.assertEqual(kind_of({"railway": "subway_entrance", "subway": "yes"}), "exit")
        self.assertEqual(kind_of({"public_transport": "platform", "bus": "yes"}), "bus")
        self.assertEqual(line_kind({"railway": "subway", "bridge": "yes"}), "urbanRail")
        self.assertEqual(line_kind({"waterway": "canal"}), "canal")
        for tags in ({"railway": "subway"}, {"highway": "motorway", "tunnel": "yes"},
                     {"railway": "rail", "service": "yard"}, {"railway": "rail", "layer": "-1"}):
            self.assertIsNone(line_kind(tags))
