"""Aggregate MOI public sale batches. Never export addresses or case IDs."""
import csv
import io
import re
import statistics
import zipfile
from collections import defaultdict
from datetime import date
import sys

PORTAL = "https://plvr.land.moi.gov.tw/"
HISTORY = PORTAL + "DownloadHistory_ajax_list"
LATEST = PORTAL + "opendata/lvr_landAcsv.zip"
BATCH = PORTAL + "DownloadHistory?type=history&fileName="
SEASON = PORTAL + "DownloadHistory?type=season&fileName="
MIN_TOWN = 12
# Keep full county names (市 and 县 are not interchangeable).
VARIANTS = str.maketrans(
    "來內勢區員國圍園壯壽學寧寶將岡島峽崙嶼巒廟彌後復恆愛東棲楊榮樹橋歸滿濃濱灣烏營獅瑪綠線縣義臺興莊華萬蓮蘆蘇蘭裡觀豐貢車軍連達邊鄉銅鎮鑼長門間關雙雲霧頂頭馬魚鳥鳳鶯鹽麥龍龜壢",
    "来内势区员国围园壮寿学宁宝将冈岛峡仑屿峦庙弥后复恒爱东栖杨荣树桥归满浓滨湾乌营狮玛绿线县义台兴庄华万莲芦苏兰里观丰贡车军连达边乡铜镇锣长门间关双云雾顶头马鱼鸟凤莺盐麦龙龟坜",
)
MAIN = re.compile(r"[a-z]_lvr_land_a\.csv", re.I)
FIELDS = {"鄉鎮市區", "交易標的", "交易年月日", "主要用途", "建物型態", "建築完成年月",
          "交易筆棟數", "單價元平方公尺", "備註", "編號"}


def area_key(city, town):
    key = (city.strip() + "|" + town.strip()).translate(VARIANTS)
    return key


def transaction_date(text):
    if not text or not re.fullmatch(r"\d{5,7}", text):
        return None
    try:
        return date(1911 + int(text[:-4]), int(text[-4:-2]), int(text[-2:]))
    except ValueError:
        return None


def eligible(row, start, end):
    # Published unit price, not the total (which can include a parking space).
    if row["主要用途"] != "住家用" or row["交易標的"] not in ("房地(土地+建物)", "房地(土地+建物)+車位"):
        return None
    if row["備註"].strip() or not re.fullmatch(r"土地\d+建物1車位\d+", row["交易筆棟數"]):
        return None
    if not row["建物型態"].startswith(("住宅大樓", "華廈", "公寓", "透天厝", "套房")):
        return None
    sale, completion = transaction_date(row["交易年月日"]), transaction_date(row["建築完成年月"])
    if not sale or not completion or not start <= sale < end or (sale - completion).days < 365:
        return None
    price = row["單價元平方公尺"]
    return int(price) if price.isdigit() and 2000 <= int(price) <= 3000000 else None


def rows(archive, filename):
    entry = archive.getinfo(filename)
    if entry.file_size > 16_000_000:
        raise ValueError("登记表超出预期大小")
    with archive.open(entry) as data, io.TextIOWrapper(data, encoding="utf-8-sig", newline="") as text:
        yield from csv.DictReader(text)


def consume(payload, release, cases):
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        if re.fullmatch(r"\d{8}", release):
            stamp = date.fromisoformat(release[:4] + "-" + release[4:6] + "-" + release[6:])
            generated = date(*archive.getinfo("manifest.csv").date_time[:3])
            if not 0 <= (generated - stamp).days <= 10:
                raise ValueError("前期登记包与发布日期不符")
        files = {}
        for row in rows(archive, "manifest.csv"):
            if row.get("name") and MAIN.fullmatch(row["name"]):
                if row["name"] in files:
                    raise ValueError("买卖表重名")
                files[row["name"]] = row["description"]
        if len(files) < 16 or len(files) != len(set(files.values())):
            raise ValueError("买卖批次缺少县市")
        found = 0
        for name, desc in files.items():
            if not desc.endswith("不動產買賣") or desc[:3][-1] not in "縣市":
                raise ValueError("登记表县市无法核实")
            for row in rows(archive, name):
                if not FIELDS <= row.keys():
                    raise ValueError("登记表字段变化，请复核")
                if not row["編號"] or row["編號"] == "The serial number":
                    continue
                # The latest disclosure replaces earlier versions even if
                # the corrected sale is excluded from aggregation.
                cases[(desc[:3], row["編號"])] = {k: row[k] or "" for k in FIELDS if k != "編號"}
                if transaction_date(row["交易年月日"]):
                    found += 1
        if found < 700:
            raise ValueError("买卖批次样本过少 " + release)


def summarize(cases, valid_keys, start, end):
    town_values, county_values, values = defaultdict(list), defaultdict(list), []
    unmatched = set()
    for (city, _), item in cases.items():
        if city in ("金門縣", "連江縣"):
            continue  # Not part of this boundary layer.
        price = eligible(item, start, end)
        if not price:
            continue
        key = area_key(city, item["鄉鎮市區"])
        county = key.split("|")[0]
        # These two cities publish city-wide observations without a town identifier.
        if key == county + "|" + county and county in ("嘉义市", "新竹市"):
            county_values[county].append(price)
            values.append(price)
            continue
        if key not in valid_keys:
            unmatched.add(key)
            continue
        town_values[key].append(price)
        county_values[county].append(price)
        values.append(price)

    def result(prices):
        return [statistics.median(prices), len(prices)]

    towns = {k: result(v) for k, v in sorted(town_values.items()) if len(v) >= MIN_TOWN}
    cities = {k: result(v) for k, v in sorted(county_values.items()) if len(v) >= MIN_TOWN}
    if len(towns) < 80 or len(cities) < 17 or len(values) < 2500 or unmatched:
        raise ValueError(f"登记汇总不足 {len(towns)} / {len(cities)} / {len(values)}，未对应 {sorted(unmatched)}")
    return {"all": result(values), "cities": cities, "towns": towns, "unmatched": sorted(unmatched)}



def release_before(value):
    if value.day == 1:
        previous = date.fromordinal(value.toordinal() - 1)
        return date(previous.year, previous.month, 21)
    if value.day not in (11, 21):
        raise ValueError("本期发布日期异常")
    return value.replace(day=value.day - 10)


def source_window(listing, start, release):
    """Bridge a seasonal rollover by registration date, not by ZIP count."""
    one = date.resolution
    def interval(stamp):
        return release_before(release_before(stamp)), release_before(stamp) - one

    def roc(parts):
        y, m, d = map(int, parts)
        return date(y + 1911, m, d)

    dates = r"登記日期\s*(\d{2,3})年(\d+)月(\d+)日至\s*(\d{2,3})年(\d+)月(\d+)日之買賣"
    seasons = {}
    for key, *parts in re.findall(r"m\.set\('(\d{2,3}S[1-4])','資料內容：" + dates, listing):
        since, through = roc(parts[:3]), roc(parts[3:])
        if key != f"{through.year - 1911}S{through.month // 3}" or not 88 <= (through - since).days <= 92:
            raise ValueError("季度批次日期与编号不符")
        if through in seasons and seasons[through] != (since, key):
            raise ValueError("季度登记范围冲突")
        seasons[through] = (since, key)
    labels = {}
    for key, *parts in re.findall(r"發布日期\s*(\d{8})[\s\S]{0,180}?" + dates, listing):
        span = (roc(parts[:3]), roc(parts[3:]))
        if key in labels and labels[key] != span:
            raise ValueError("登记批次日期冲突")
        labels[key] = span
    available = set(re.findall(r"downloadLast\('(\d{8})'\)", listing))
    since, through = interval(release)
    stamp = release
    sources = []
    while since > start:
        stamp = release_before(stamp)
        key = stamp.strftime("%Y%m%d")
        if key in available and labels.get(key) == interval(stamp) and labels[key][1] == since - one:
            since = labels[key][0]
            sources.append(key)
        elif since - one in seasons:
            since, key = seasons[since - one]
            sources.append(key)
        else:
            raise ValueError("前期和季度登记批次无法衔接 " + key)
        if len(sources) > 12:
            raise ValueError("前期批次范围异常")
    return list(reversed(sources)), since, through


def build(get, boundary, fx, previous=None, strict=False):
    from . import tw_lease
    latest = get("tw-latest.zip", LATEST)
    with zipfile.ZipFile(io.BytesIO(latest)) as archive:
        release = date(*archive.getinfo("manifest.csv").date_time[:3])
    end = release.replace(day=1)
    start = date((end.year * 12 + end.month - 4) // 12, (end.month - 4) % 12 + 1, 1)
    period = date.fromordinal(end.toordinal() - 1).isoformat()[:7]
    if previous and previous.get("registeredFrom"):
        if previous["release"] > release.isoformat():
            raise ValueError("最新登记包早于已有快照")
        lease = previous.get("leases", {})
        if (not strict and previous["release"] == release.isoformat() == lease.get("release")
                and previous.get("fx") == fx(period) and lease.get("fx") == fx(lease["period"])):
            return previous
    listing = get("tw-history.html", HISTORY).decode("utf-8")
    sources, since, through = source_window(listing, start, release)
    cases, contracts = {}, {}
    keys = {p["parentCounty"] + "|" + p["shortTown"] for p in
            (f["properties"] for f in boundary["features"])}
    last_lease = (previous or {}).get("leases")
    lease_error = None
    try:
        first, last, spans = tw_lease.window(listing, release)
    except ValueError as exc:
        spans = {}
        lease_error = exc
    # The public archives contain both series. Read a batch only once.
    backlog = [k for k in spans if k not in sources and k != "latest"]
    for key in backlog + sources:
        endpoint = BATCH if key.isdigit() else SEASON
        try:
            content = get(f"tw-{key}.zip", endpoint + key)
        except Exception as exc:
            if key in sources:
                raise
            lease_error = exc
            continue
        if key in sources:
            consume(content, key, cases)
        if key in spans and not lease_error:
            try:
                tw_lease.consume(content, None, spans[key], contracts)
            except Exception as exc:
                lease_error = exc
        del content
    consume(latest, release.isoformat(), cases)
    summary = summarize(cases, keys, start, end)
    if previous and len(summary["towns"]) < .75 * len(previous["towns"]):
        raise ValueError("住宅有效样本覆盖下降")
    try:
        if lease_error:
            raise lease_error
        if "latest" in spans:
            tw_lease.consume(get("tw-c.zip", tw_lease.LATEST), release, spans["latest"], contracts)
        leases = tw_lease.summarize(contracts, keys, first, last, fx)
        if last_lease and leases["period"] < last_lease["period"]:
            raise ValueError("租赁期间回退")
        summary["leases"] = dict(leases, release=release.isoformat())
    except Exception as exc:
        if strict or not last_lease:
            raise
        print(f"::warning::沿用先前整租登记 {last_lease['period']} ({type(exc).__name__})", file=sys.stderr)
        summary["leases"] = last_lease
    return dict(summary, start=start.isoformat()[:7], period=period, release=release.isoformat(),
                registeredFrom=since.isoformat(), registeredThrough=through.isoformat(),
                fx=fx(period), batches=sources + [release.strftime("%Y%m%d")], minTown=MIN_TOWN)
