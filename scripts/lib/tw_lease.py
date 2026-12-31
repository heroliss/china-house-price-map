"""Summarize open whole-dwelling leases separately from home sales."""
import io
import math
import re
import statistics
import zipfile
from collections import Counter, defaultdict
from datetime import date

from .tw_market import MIN_TOWN, PORTAL, area_key, release_before, rows, source_window, transaction_date

LATEST = PORTAL + "opendata/lvr_landCcsv.zip"
MAIN = re.compile(r"[a-z]_lvr_land_c\.csv", re.I)
FIELDS = {"編號", "鄉鎮市區", "交易標的", "出租型態", "租賃年月日", "租賃筆棟數", "主要用途", "建物型態",
          "備註", "租賃住宅服務", "總額元", "單價元平方公尺", "建物總面積平方公尺"}


def shift_month(d, months):
    year, month = divmod(d.year * 12 + d.month - 1 + months, 12)
    return date(year, month + 1, d.day)


def window(listing, release):
    """The lease interval lags registration by one month. Check both labels."""
    end = shift_month(release_before(release).replace(day=1), -1)
    start = shift_month(end, -3)
    keys = source_window(listing, shift_month(start, 1), release)[0]
    dates = (r"訂約日期\s*(\d{2,3})年(\d+)月(\d+)日至\s*(\d{2,3})年(\d+)月(\d+)日之租賃")
    selected = {}
    for key in keys:
        prefix = (r"發布日期\s*" + key + r"[\s\S]{0,270}?" if key.isdigit() else
                  r"m\.set\('" + key + r"','資料內容：[^']{0,160}?")
        match = re.search(prefix + dates, listing)
        if not match:
            raise ValueError("缺少租赁期间 " + key)
        year, mon, day, y2, m2, d2 = map(int, match.groups())
        since = date(year + 1911, mon, day)
        through = date(y2 + 1911, m2, d2)
        if since < end and through >= start:
            selected[key] = (since, through)
    # The 11th release completes the last ten days of a calendar month.
    if release.day == 11:
        since = shift_month(release_before(release_before(release)), -1)
        selected["latest"] = (since, end - date.resolution)
    cursor = start
    for since, through in selected.values():
        if since > cursor or through < cursor:
            raise ValueError("租赁登记日期不连续")
        cursor = through + date.resolution
    if cursor < end:
        raise ValueError("租赁登记不足三个完整月")
    return start, end, selected


def eligible(row):
    # No shared rooms, parking packages, social rental schemes or special notes.
    if (row["交易標的"] != "租賃房屋" or row["出租型態"] != "整棟(戶)出租" or
            row["主要用途"] not in {"住家用", "集合住宅"} or row["租賃筆棟數"] != "土地0建物1車位0" or
            row["備註"].strip() or row["租賃住宅服務"] not in {"", "一般代管", "一般轉租", "一般包租"} or
            not row["建物型態"].startswith(("住宅大樓", "華廈", "公寓", "透天厝", "套房"))):
        return None
    try:
        rent = int(row["單價元平方公尺"])
        area = float(row["建物總面積平方公尺"])
        total = float(row["總額元"])
    except (TypeError, ValueError):
        return None
    if not (20 <= rent <= 3000 and 10 <= area <= 600 and math.isfinite(total) and total > 0):
        return None
    return rent if abs(rent - total / area) <= 1 else None


def consume(payload, release, interval, cases):
    since, through = interval
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if release and release != date(*archive.getinfo("manifest.csv").date_time[:3]):
            raise ValueError("租赁与买卖批次不同")
        cities = set()
        seen = 0
        for item in rows(archive, "manifest.csv"):
            if not MAIN.fullmatch(item["name"]):
                continue
            desc = item["description"]
            city = desc[:3]
            if city in cities or not desc.endswith("不動產租賃") or city[-1] not in "縣市":
                raise ValueError("租赁县市表异常")
            cities.add(city)
            for row in rows(archive, item["name"]):
                if not FIELDS <= row.keys():
                    raise ValueError("租赁表字段变更")
                stamp = transaction_date(row["租賃年月日"])
                if not stamp or not row["編號"]:
                    continue
                if not since <= stamp <= through:
                    raise ValueError("租赁批次与订约日不符")
                seen += 1
                cases[city, row["編號"]] = (row["鄉鎮市區"], stamp, eligible(row))
        if len(cities) < 10 or seen < 300:
            raise ValueError("租赁批次样本不足")


def summarize(cases, valid_keys, start, end, fx):
    towns, counties, values = defaultdict(list), defaultdict(list), []
    months = Counter()
    for (city, _), (town, stamp, rent) in cases.items():
        if not rent or city in ("金門縣", "連江縣") or not start <= stamp < end:
            continue
        key = area_key(city, town)
        county = key.split("|")[0]
        if key in valid_keys:
            towns[key].append(rent)
        elif not (county in ("嘉义市", "新竹市") and key == county + "|" + county):
            raise ValueError("未对应租赁行政区 " + key)
        counties[county].append(rent)
        values.append(rent)
        months[stamp.isoformat()[:7]] += 1

    def group(records):
        return {k: [statistics.median(v), len(v)] for k, v in sorted(records.items()) if len(v) >= MIN_TOWN}
    cities = group(counties)
    if len(months) != 3 or min(months.values()) < 100 or len(cities) < 6 or len(values) < 500:
        raise ValueError("整套住宅租赁样本不足")
    period = (end - date.resolution).isoformat()[:7]
    return dict(start=start.isoformat()[:7], period=period, fx=fx(period), all=[statistics.median(values), len(values)],
                cities=cities, towns=group(towns), minTown=MIN_TOWN)
