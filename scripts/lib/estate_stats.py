"""Separate public evidence. Never pool HOS sales or stamp-duty declarations with private listings."""
from collections import defaultdict
from datetime import date
import json
import math
import re
from statistics import median
import unicodedata

HK_ROOT = "https://www.housingauthority.gov.hk/json/transaction-record/"
MO_LIST = "https://nhp.dsf.gov.mo/zh-hant/tax-system/tax-selo/by-building?year="
MO_XLS = re.compile(r"https://(?:nhp|www)\.dsf\.gov\.mo/uploads/dsf/\d{8}/[0-9a-f]{32}/(20\d\d)/"
                    r"PFW(H?)Y1(M0[1-9]|M1[0-2]|Q[1-4]|H[12])C_Result\.XLS")
HK_SCHEMES = {"hos-court": "居屋", "tps-estate": "租置计划", "gsh-court": "绿置居"}


def month_shift(period, change):
    yr, month = map(int, period.split("-"))
    year, num = divmod(yr * 12 + month - 1 + change, 12)
    return f"{year:04}-{num + 1:02}"


def hk_units(item):
    """Use the published price per saleable square metre, never the sq ft value.

    The two areas and the unit prices are independently rounded. Compare to the
    total allowing for that rounding rather than deriving a new unit price.
    """
    def numbers(s):
        return [float(piece.strip().replace(",", "")) for piece in s.split("/")]
    sqft, sqm = numbers(item["saleableFloorArea"])
    p_ft, p_m = numbers(item["pricePerArea"])
    total, = numbers(item["transPrice"])
    if not (5000 <= p_m <= 400000 and p_m.is_integer() and 5 < sqm < 400 and sqft > 0 and p_ft > 0 and
            math.isfinite(total) and abs(total / p_m - sqm) < .55 and abs(total / p_ft - sqft) < .58 and
            abs(p_ft * 10.764 / p_m - 1) < .002):
        raise ValueError("香港实用面积与单价不一致")
    return int(p_m)


def hk_index(doc):
    index = {}
    for d in doc["districts"]:
        for category, items in d["estates"].items():
            for estate in items:
                key = estate["aplySysId"]
                district = d["name"]["zh-Hans"]
                local = d["name"]["zh-Hant"]
                row = dict(n=estate["estate"]["zh-Hant"], alias=estate["estate"]["zh-Hans"],
                           district=district if district.endswith("区") else district + "区",
                           districtAlias=local if local.endswith("區") else local + "區",
                           zone=d["districtId"], scheme=HK_SCHEMES[category], id=key)
                if (key in index or not re.fullmatch(r"\d{5,18}", key) or
                        not re.fullmatch(r"\d{1,2}", row["zone"]) or not row["n"]):
                    raise ValueError("香港房委会名录存在同号或缺失项")
                index[key] = row
    return index


def hk_month(index, doc):
    sales = []
    for region in doc:
        for d in region["district"]:
            for loc in d.get("location", []):
                for item in loc["location"]:
                    code = item["aplySysId"]
                    record = index[code]
                    if (record["zone"] != str(d["id"]) or record["n"] != item["name"]["zh-Hant"] or
                            record["alias"] != item["name"]["zh-Hans"]):
                        raise ValueError("香港屋苑编号与所属区、名称不一致")
                    sales.append((code, hk_units(item)))
    return sales


def hong_kong(get, today):
    doc = json.loads(get("hk-hos/index.json", HK_ROOT + "index.json"))
    index = hk_index(doc)
    date_str = doc["update-time"]["zh-Hant"]
    stamp = date(*map(int, re.fullmatch(r"(20\d\d)年(\d{1,2})月(\d{1,2})日", date_str).groups()))
    if stamp > today or (today - stamp).days > 50:
        raise ValueError("香港房委会更新日期异常")
    # The current month is provisional even on the mid-month release.
    end = month_shift(stamp.strftime("%Y-%m"), -1)
    start = month_shift(end, -5)
    counts, samples = {}, defaultdict(list)
    for i in range(6):
        month = month_shift(start, i)
        path = "byMonth/" + month.replace("-", "/") + ".json"
        rows = hk_month(index, json.loads(get("hk-hos/" + month + ".json", HK_ROOT + path)))
        if not 30 <= len(rows) <= 5000:
            raise ValueError("房委会月度记录数异常 " + month)
        counts[month] = len(rows)
        for key, price in rows:
            samples[key].append((month, price))
    records = []
    for key, observations in sorted(samples.items()):
        if len(observations) >= 3:
            per_m = median(price for _, price in observations)
            records.append(dict(**index[key], count=len(observations), price=int(per_m + .5),
                                last=observations[-1][0]))
    if len(records) < 90:
        raise ValueError("香港屋苑汇总记录不足")
    return dict(start=start, end=end, updated=stamp.isoformat(), counts=counts, records=records)


def mo_period(url):
    match = MO_XLS.fullmatch(url)
    if not match:
        raise ValueError("澳门财政局统计表地址异常")
    year, half, period = match.groups()
    unit, n = period[0], int(period[1:])
    if bool(half) != (unit == "H"):
        raise ValueError("澳门财政局统计表周期异常")
    span = {"M": 1, "Q": 3, "H": 6}[unit]
    text = {"M": f"{n}月份", "Q": f"第{n}季", "H": "上半年" if n == 1 else "下半年"}[unit]
    return f"{year}-{n*span:02}", span, year + "年" + text, year + "-" + period.lstrip("M")


def mo_rows(rows, title, convert):
    def clean(s):
        return re.sub(r"\s+", "", unicodedata.normalize("NFKC", s))
    if (clean(rows[0][0]) != title + "申報結算資產移轉印花稅住宅單位的統計(按大廈細分)" or
            [clean(column) for column in rows[1]] != ["區號", "區域", "大廈名稱", "街名及門牌", "申報宗數", "平均樓價($/m2)"] or
            "實用面積" not in rows[-1][0] or "少於3宗" not in clean(rows[-1][0])):
        raise ValueError("澳门财政局表头或统计口径变化")
    for zone, district, name, _, count, price in rows[2:-1]:
        if not zone:
            continue
        if price in ("", "n/a"):
            # The bureau expressly withholds means for small groups.
            continue
        if not (isinstance(zone, (int, float)) and 1 <= zone <= 23 and int(zone) == zone and
                isinstance(count, (int, float)) and int(count) == count and 3 <= count < 2000 and
                isinstance(price, (int, float)) and int(price) == price and 1000 <= price <= 500000):
            raise ValueError("澳门大厦宗数、单价或分区异常")
        if not name or not name.strip():
            continue
        n = name.strip()
        yield dict(n=n, alias=convert(n), district=district.strip(), districtAlias=convert(district.strip()),
                   zone=int(zone), count=int(count), price=int(price))


def mo_tables(urls, today):
    """One source table per interval. No monthly, quarterly or half-year summation."""
    current = today.strftime("%Y-%m")
    available = {}
    for url in set(urls):
        end, span, title, code = mo_period(url)
        if (end, span) in available:
            raise ValueError("澳门财政局同一统计期存在多个版本")
        if end < current:
            available[end, span] = (title, code, url)
    latest = max(end for end, span in available if span == 1)
    if latest < month_shift(current, -2):
        raise ValueError("澳门财政局最新月份过早")
    expected = {month_shift(latest, i) for i in range(-5, 1)}
    if any((m, 1) not in available for m in expected):
        raise ValueError("澳门财政局月报缺失")
    return [(end, span, *available[end, span]) for end, span in sorted(available, key=lambda item: (item[0], -item[1]))
            if end in expected]


def macao(get, urls, today):
    # Only needed for a refresh. Tests for source guards can use the standard library.
    import xlrd
    from opencc import OpenCC
    cvt = OpenCC("t2s")
    groups, sources = {}, {}
    tables = mo_tables(urls, today)
    for end, span, title, code, url in tables:
        payload = get("mo-dsf/" + code + ".xls", url)
        if len(payload) > 5_000_000 or not payload.startswith(b"\xd0\xcf\x11\xe0"):
            raise ValueError("澳门财政局数据表格式异常")
        book = xlrd.open_workbook(file_contents=payload, on_demand=True)
        try:
            if book.nsheets != 1:
                raise ValueError("澳门财政局工作表数目变化")
            sheet = book.sheet_by_index(0)
            if not (35 < sheet.nrows < 5000 and sheet.ncols == 6):
                raise ValueError("澳门财政局行列数异常")
            rows = [sheet.row_values(i) for i in range(sheet.nrows)]
        finally:
            book.release_resources()
        sources[code] = dict(end=end, span=span, label=title.replace("月份", "月"), url=url)
        # Keep the most recent published mean per building, preferring the
        # shortest interval for ties. Do not infer values from n/a entries.
        by_name = defaultdict(list)
        for entry in mo_rows(rows, title, cvt.convert):
            k = entry["zone"], entry["n"]
            by_name[k].append(entry)
        for key, items in by_name.items():
            groups[key] = dict(**items[0], table=code) if len(items) == 1 else None
    records = [v for _, v in sorted(groups.items()) if v]
    if len(records) < 80:
        raise ValueError("澳门大厦汇总记录不足")
    return dict(end=tables[-1][0], tables=sources, records=records)
