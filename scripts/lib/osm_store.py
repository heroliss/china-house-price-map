"""Boundaries for a reusable local OSM cache and a fresh, complete output snapshot."""
from contextlib import closing, contextmanager
from hashlib import sha256
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

APPLICATION_ID = 0x41544C53  # ATLS


def fingerprint(source):
    digest = sha256()
    with Path(source).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


@contextmanager
def cache_db(path):
    """Never migrate, truncate, or overwrite an unrelated database."""
    path = Path(path)
    if path.is_symlink():
        raise ValueError("The cache must be a regular file")
    try:
        path.touch(exist_ok=False)
        fresh = True
    except FileExistsError:
        fresh = False
        with path.open("rb") as existing:
            header = existing.read(72)
        if (header[:16] != b"SQLite format 3\0" or len(header) != 72 or
                int.from_bytes(header[68:72], "big") != APPLICATION_ID):
            raise ValueError("Not an Atlas OSM cache. Supply a fresh --cache path")
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA locking_mode=EXCLUSIVE")
        db.execute("BEGIN EXCLUSIVE")
        if fresh:
            db.execute(f"PRAGMA application_id={APPLICATION_ID}")
        if db.execute("PRAGMA application_id").fetchone() != (APPLICATION_ID,):
            raise ValueError("Cache ownership changed. Supply a fresh --cache path")
        db.commit()
        yield db


@contextmanager
def fresh_snapshot(out):
    """Publish only after all layers have been packaged on the same volume."""
    out = Path(out)
    if out.exists() or out.is_symlink():
        raise FileExistsError("Use a new --out directory for each OSM snapshot")
    out.parent.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=out.parent, prefix=".osm-staging-") as scratch:
        payload = Path(scratch) / "snapshot"
        payload.mkdir()
        yield payload
        if out.exists() or out.is_symlink():
            raise FileExistsError("The --out path was created during the build")
        payload.rename(out)
