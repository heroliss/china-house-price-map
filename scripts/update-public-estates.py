#!/usr/bin/env python3
"""Aggregate official local housing statistics, retaining no unit-level details."""
import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess

from lib import estate_stats as stats, municipal
from lib.public_http import reader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/china_estate_references.json"
LOCAL = ROOT / "data/china_local_reports.json"


def catalog(folder, today):
    if folder:
        return json.loads((folder / "mo-dsf" / "paths.json").read_text("utf8")).values()
    years = [str(today.year)]
    if today.month <= 7:
        years.append(str(today.year - 1))
    raw = subprocess.run(["node", str(ROOT / "scripts/read-estate-links.js"), *years],
                         capture_output=True, cwd=ROOT, timeout=110, check=True)
    return json.loads(raw.stdout)


def apply(out, key, target, stamp):
    previous = out.get(key, {})
    field = "year" if key == "zh" else "end"
    if target[field] < previous.get(field, ""):
        raise ValueError("统计期倒退")
    if "records" in target and len(target["records"]) < .65 * len(previous.get("records", [])):
        raise ValueError("发布数量异常减少")
    if target != {k: v for k, v in previous.items() if k != "at"}:
        out[key] = {**target, "at": stamp}
    if "records" in target:
        print(key, target[field], len(target["records"]), "条屋苑或大厦参考")
    else:
        print(key, target[field], "地方住建局统计")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--municipal", action="store_true", help="Dongguan and Zhuhai instead of Hong Kong and Macao")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--input", type=Path, help="Replay a local capture")
    parser.add_argument("--as-of", type=date.fromisoformat, help="Snapshot date for offline replay")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()
    if args.as_of and not args.input:
        parser.error("--as-of requires --input")
    if not args.output:
        args.output = LOCAL if args.municipal else OUT
    get = reader(args.input)
    now = datetime.now(timezone.utc)
    today = args.as_of or (now + timedelta(hours=8)).date()
    stamp = now.isoformat(timespec="seconds").replace("+00:00", "Z")
    out = json.loads(args.output.read_text("utf8")) if args.output.exists() else {"version": 1}
    before = dict(out)
    if args.municipal:
        jobs = [("dg", lambda: municipal.dongguan(get, today, None if args.input else out.get("dg"))),
                ("zh", lambda: municipal.zhuhai(get, today, out.get("zh")))]
    else:
        jobs = [("hk", lambda: stats.hong_kong(get, today)),
                ("mo", lambda: stats.macao(get, catalog(args.input, today), today))]
    if set(out) - {"version", *(key for key, _ in jobs)} or out.get("version") != 1:
        raise ValueError("目标文件类型不匹配")
    for key, load in jobs:
        try:
            apply(out, key, load(), stamp)
        except Exception as e:
            if args.strict or not out.get(key, {}).get("at"):
                raise
            print(f"::warning::{key} 地方统计未通过复核，保留上次记录与日期 ({type(e).__name__})")
    if before != out:
        tmp = args.output.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf8", newline="\n")
        tmp.replace(args.output)


if __name__ == "__main__":
    main()
