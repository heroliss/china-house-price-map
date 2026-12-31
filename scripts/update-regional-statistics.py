#!/usr/bin/env python3
"""Build aggregate reference prices from public city statistics (standard library)."""
import argparse
import csv
import io
import json
import re
import sys
import urllib.parse
from datetime import date, datetime, timezone
from pathlib import Path

from lib import tw_market

from lib.public_http import reader

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "data/china_public_markets.json"
RATES = "https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/er-ir/er-eeri-periodaverage"
HK = "https://www.rvd.gov.hk/datagovhk/"
MO = "https://www.gov.mo/zh-hant/"
MO_LINK = re.compile(r"https://www\.gov\.mo/zh-hant/news/\d+/")
HK_AREAS = {"港岛": "Hong Kong", "九龙": "Kowloon", "新界": "New Territories"}


def exchange_rates(get):
    payload = json.loads(get("period.json", RATES))
    if not payload.get("header", {}).get("success"):
        raise ValueError("汇率未更新")
    records = {}
    for row in payload["result"]["records"]:
        month = row.get("end_of_month")
        if not isinstance(month, str) or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month) or month in records:
            raise ValueError("汇率月份无效或重复")
        records[month] = row

    def select(month):
        row = records.get(month)
        if (not row or not all(type(row.get(k)) in (float, int) for k in ("cny", "twd")) or
                not .5 < row["cny"] < 2 or not .08 < row["twd"] < .6):
            raise ValueError("该月汇率不可用 " + month)
        return {"hkdPerCny": round(row["cny"], 8), "hkdPerTwd": round(row["twd"], 8)}
    return select


def hk_by_size(file, measure):
    content = io.StringIO(file.decode("utf-8-sig"))
    if ("PRIVATE DOMESTIC - AVERAGE " + measure + " BY CLASS [MONTHLY]") not in " ".join(content.readline().split()):
        raise ValueError("香港报表标题变化")
    rows = {}
    for row in csv.DictReader(content):
        if not re.fullmatch(r"(0[1-9]|1[0-2])-20\d\d", row["Month"]):
            continue
        month = row["Month"][3:] + "-" + row["Month"][:2]
        if month in rows:
            raise ValueError("香港报表月份重复")
        record = {}
        for area, heading in HK_AREAS.items():
            groups = []
            for size in "ABCDE":
                key = f"Class {size} {heading}"
                remark = row[key + " - Remarks"].strip()
                if remark not in ("", "P") or not row[key].isdigit():
                    groups.append(None)  # suppress small samples and unfamiliar flags
                    continue
                value = int(row[key])
                if not (10000 <= value <= 1000000 if measure == "PRICES" else 50 <= value <= 2000):
                    groups.append(None)
                    continue
                groups.append((value, remark == "P"))
            record[area] = groups
        rows[month] = record
    return rows


def hong_kong(get, fx):
    prices = hk_by_size(get("hk-price.csv", HK + "1.2M.csv"), "PRICES")
    rents = hk_by_size(get("hk-rent.csv", HK + "1.1M.csv"), "RENTS")
    valid = [m for m in prices.keys() & rents.keys() if all(
        prices[m][k][1] and rents[m][k][1] for k in HK_AREAS)]
    if not valid:
        raise ValueError("香港住宅租售缺少同月 B 类数据")
    period = max(valid)
    zones, by_size = {}, {}
    provisional = False
    for name in HK_AREAS:
        pairs = []
        for sale, rent in zip(prices[period][name], rents[period][name]):
            pairs.append([sale[0] if sale else None, rent[0] if rent else None])
            if (sale and sale[1]) or (rent and rent[1]):
                provisional = True
        zones[name] = pairs[1]  # Class B remains the fixed comparison basis.
        by_size[name] = pairs
    # Keep raw same-scope observations for the chart. Changing exchange
    # rates must not look like local price movements.
    history = []
    for m in sorted(valid)[-13:]:
        pairs = {k: [prices[m][k][1][0], rents[m][k][1][0]] for k in HK_AREAS}
        pending = any(prices[m][k][1][1] or rents[m][k][1][1] for k in HK_AREAS)
        history.append(dict(period=m, zones=pairs, provisional=pending))
    return {"period": period, "fx": fx(period), "zones": zones, "bySize": by_size,
            "provisional": provisional, "history": history}


def macao_report(get, fx, url=None, rental=False):
    prefix = "mo-rent" if rental else "mo"
    expected = None
    subject = "租金統計" if rental else "私人建築及不動產交易統計"
    if not url:
        now = date.today()
        year, q = divmod(now.year * 4 + (now.month - 1) // 3 - 1, 4)
        expected = f"{year}-{(q + 1) * 3:02d}"
        title = f"{year}年" + ("全年及" if q == 3 else "") + f"第{'一二三四'[q]}季" + subject
        listing = get(f"{prefix}-{year}Q{q + 1}-index.html", MO + "?s=" + urllib.parse.quote(title)).decode()
        entries = re.findall(r'<a\b[^>]*href="(https://www\.gov\.mo/zh-hant/news/\d+/)"[^>]*>([\s\S]*?)</a>', listing)
        urls = {link for link, body in entries if re.sub(r"<[^>]+>", "", body).strip() == title}
        if len(urls) != 1:
            raise ValueError("澳门季度发布尚未找到")
        url = urls.pop()
    if not MO_LINK.fullmatch(url):
        raise ValueError("澳门来源链接无效")
    html = get(prefix + "-report.html", url).decode()
    heading = re.search(r"<h1\b[^>]*>\s*(20\d\d)年(全年及)?第([一二三四])季" + subject + r"\s*</h1>", html)
    if not heading:
        raise ValueError("澳门标题未识别")
    year, annual, num = heading.groups()
    period = year + "-" + str(("一二三四".index(num) + 1) * 3).zfill(2)
    if (expected and period != expected) or (annual and num != "四") or period >= date.today().isoformat()[:7]:
        raise ValueError("公告与预期季度不同")
    data = {"url": url, "period": period, "fx": fx(period)}
    # Annual and Q4 numbers are often printed on the very same page.
    if rental:
        rents = re.findall(r"第" + num + r"季住宅單位每平方米實用面積平均租金[^；。<]{0,24}?(?:為|至)(\d+)元", html)
        if len(rents) != 1 or not 30 <= int(rents[0]) <= 1000:
            raise ValueError("澳门季度租金未能核实")
        return dict(data, raw=int(rents[0]))

    if annual:
        quarterly = re.findall(r"第" + num + r"季整體住宅單位(?:每平方米實用面積)?平均價格[^；。<]{0,24}?(?:為|至)([\d,]+)元", html)
        if len(quarterly) != 1 or not 10000 <= int(quarterly[0].replace(",", "")) <= 500000:
            raise ValueError("年报中未识别单季住宅成交价")
        return dict(data, price=int(quarterly[0].replace(",", "")), zones={})

    regular = re.findall(r"第" + num + r"季整體住宅單位每平方米實用面積平均價格為([\d,]+)元[^。]{0,60}"
                         r"澳門半島、氹仔及路環的平均價格分別為([\d,]+)元、([\d,]+)元及([\d,]+)元", html)
    bracket = re.findall(r"整體住宅單位每平方米實用面積平均價格（([\d,]+)元）[^。<]{0,40}"
                         r"澳門半島（([\d,]+)元）[^。<]{0,30}氹仔（([\d,]+)元）[^。<]{0,30}路環（([\d,]+)元）", html)
    if len(regular + bracket) != 1:
        raise ValueError("澳门季度数据格式变化")
    total, *zones = [int(x.replace(",", "")) for x in (regular + bracket)[0]]
    if not (10000 < min(zones) <= total <= max(zones) < 500000):
        raise ValueError("澳门均价超出区域范围")
    return dict(data, price=total, zones=dict(zip(["澳门半岛", "氹仔", "路环"], zones)))


def macao_history(previous, sale, rent, archive, fx):
    """Preserve independent publication times and never substitute annual means."""
    history = {r["period"]: dict(r) for r in previous.get("history", [])}

    def add(record, rental, current=False):
        if not record:
            return
        stamp = record["period"]
        target = (rent if rental else sale)["period"]
        if stamp > target:
            raise ValueError("澳门历史档案晚于当前口径")
        value, source = ("rent", "rentUrl") if rental else ("price", "url")
        amount = record["raw" if rental else "price"]
        row = history.setdefault(stamp, {"period": stamp})
        if not current and value in row and (row[value] != amount or row[source] != record["url"]):
            raise ValueError("同季公告不一致 " + stamp)
        row.update({value: amount, source: record["url"]})

    if previous.get("period"):
        add(previous, False)
        add(previous.get("lease"), True)
    if archive:
        if not archive.is_dir():
            raise ValueError("澳门历史来源目录不存在")
        for f in sorted(archive.glob("mo-20*-report.html")):
            raw = f.read_bytes()
            text = raw.decode()
            canonical = re.findall(r'<link rel="canonical" href="(https://www\.gov\.mo/zh-hant/news/\d+/)"', text)
            if len(canonical) != 1:
                raise ValueError("澳门历史来源缺少原页链接")
            rental = bool(re.search(r"<h1\b[^>]*>[^<]*租金統計\s*</h1>", text))
            add(macao_report(lambda *_: raw, fx, canonical[0], rental), rental)
    add(sale, False, True)
    add(rent, True, True)
    return [history[k] for k in sorted(history)[-8:]]


def macao(get, fx, previous, url=None, rent_url=None, strict=False, archive=None):
    previous = previous or {}
    old_lease = previous.get("lease", {})

    def load(prior, endpoint, rental):
        try:
            result = macao_report(get, fx, endpoint, rental)
            if result["period"] < prior.get("period", ""):
                raise ValueError("澳门数据月份回退")
            return result
        except Exception as exc:
            if strict or not prior:
                raise
            name = "租金" if rental else "住宅成交价"
            print(f"::warning::澳门{name}保留上期 {prior['period']} ({type(exc).__name__})", file=sys.stderr)
            return prior
    sale = load(previous, url, False)
    lease = load(old_lease, rent_url, True)
    return dict(sale, lease=lease, history=macao_history(previous, sale, lease, archive, fx))


def timestamp_series(code, previous, result, now):
    """Keep sale and rent retrieval dates independent when one report is reused."""
    key = {"tw": "leases", "mo": "lease"}.get(code)

    def values(source, omit=None):
        return {k: v for k, v in source.items() if k not in ("at", "history", omit)}

    sales = values(result, key)
    updated = sales != values(previous, key)
    if "history" in result:
        sales["history"] = result["history"]
    if key:
        prior = previous.get(key, {})
        lease = values(result[key])
        old_date = prior.get("at", previous.get("at"))
        sales[key] = dict(lease, at=(old_date if lease == values(prior) else now) or now)
    return dict(sales, at=now if updated else previous.get("at") or now)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="仅使用本地原始表")
    parser.add_argument("--output", type=Path, default=SNAPSHOT)
    parser.add_argument("--macao-url", help="澳门季度报告的政府新闻链接")
    parser.add_argument("--macao-rent-url", help="澳门季度租金公告的政府新闻链接")
    parser.add_argument("--macao-archive", type=Path, help="补录带官方原页链接的 mo-20*-report.html")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()
    get = reader(args.input)
    snapshot = json.loads(args.output.read_text(encoding="utf-8")) if args.output.is_file() else {"version": 1}
    boundary = json.loads((ROOT / "data/geo/china/datav_710000_full.json").read_text(encoding="utf-8"))
    try:
        fx = exchange_rates(get)
    except Exception:
        if args.strict or not all(k in snapshot for k in ["hk", "mo", "tw"]):
            raise
        print("::warning::香港金管局汇率未更新，保留原币与原汇率", file=sys.stderr)
        return
    builders = {
        "hk": lambda: hong_kong(get, fx),
        "mo": lambda: macao(get, fx, snapshot.get("mo"), args.macao_url, args.macao_rent_url, args.strict, args.macao_archive),
        "tw": lambda: tw_market.build(get, boundary, fx, snapshot.get("tw"), strict=args.strict),
    }
    for code, build in builders.items():
        previous = snapshot.get(code, {})
        try:
            result = build()
            if previous.get("period", "") > result["period"] or result["period"] >= date.today().isoformat()[:7]:
                raise ValueError("统计月份回退或超前")
            now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            snapshot[code] = timestamp_series(code, previous, result, now)
            print(code, result["period"], result.get("release", ""), result.get("all", ""), len(result.get("towns", {})))
        except Exception as exc:
            if args.strict or not previous:
                raise
            print(f"::warning::{code} 保留上期统计 {previous['period']} ({type(exc).__name__})", file=sys.stderr)
    if snapshot.get("tw", {}).get("unmatched"):
        print("::warning::有住宅样本未对应乡镇边界", snapshot["tw"]["unmatched"])
    temp = args.output.with_suffix(".tmp")
    with temp.open("w", encoding="utf-8", newline="\n") as handle:
        json.dump(snapshot, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    temp.replace(args.output)


if __name__ == "__main__":
    main()
