"""Read published municipal housing statistics without combining different market segments."""
from calendar import monthrange
from html.parser import HTMLParser
from io import BytesIO
import re
import unicodedata
from urllib.parse import urljoin
from zipfile import ZipFile

from .estate_stats import month_shift

DG = "https://zjj.dg.gov.cn/zjj/ztzl/fdckf/kcxx/"
ZH = "https://zjj.zhuhai.gov.cn/zjj/hygl/fdcscgl/"
ZH_FIRST = ZH + "content/post_3873116.html"
TOWNS = "高埗 石碣 石龙 茶山 东坑 黄江 寮步 大岭山 大朗 虎门 长安 沙田 厚街 中堂 望牛墩 麻涌 道滘 洪梅 清溪 樟木头 凤岗 塘厦 谢岗 常平 桥头 横沥 石排 企石".split()
DG_NAMES = {**{v + "镇": v for v in TOWNS}, **{v + "区": v for v in "莞城 东城 万江 南城".split()},
            "松山湖区": "松山湖", "滨海湾新区": "滨海湾", "东莞市": "东莞市"}
AREAS = set(DG_NAMES.values())


def clean(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(text or "")))


class LinkedTables(HTMLParser):
    def __init__(self, html, base):
        super().__init__()
        self.base = base
        self.links, self.parts, self.anchor = [], [], None
        self.feed(html.decode("utf-8-sig"))
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "a" and dict(attrs).get("href"):
            url = urljoin(self.base, dict(attrs)["href"]).replace("http://", "https://", 1)
            self.anchor = (url, len(self.parts))

    def handle_data(self, data):
        self.parts.append(clean(data))

    def handle_endtag(self, tag):
        if tag == "a" and self.anchor:
            url, start = self.anchor
            self.links.append((url, "".join(self.parts[start:])))
            self.anchor = None


def dg_book(payload):
    # Only the bounded data table. No formulas, macros or external links.
    from openpyxl import load_workbook
    buf = BytesIO(payload)
    with ZipFile(buf) as archive:
        if (len(payload) > 2_000_000 or len(archive.filelist) > 80 or
                sum(f.file_size for f in archive.filelist) > 8_000_000):
            raise ValueError("东莞网签表文件大小异常")
    buf.seek(0)
    book = load_workbook(buf, read_only=True, data_only=True, keep_links=False)
    try:
        sheet = book.active
        if len(book.worksheets) != 1 or (sheet.max_row, sheet.max_column) != (40, 11):
            raise ValueError("东莞网签表尺寸变更")
        return list(sheet.iter_rows(values_only=True, max_col=11, max_row=40))
    finally:
        book.close()


def dg_group(count, area, price):
    if all(value in (None, "-") for value in (count, area, price)):
        return [None, None, None]
    n, size = float(count), float(area)
    p = None if price == "-" else float(price)
    if not (n.is_integer() and 0 <= n <= 50000 and 0 <= size <= 1500 and
            (p is None or (p.is_integer() and (p == 0 or 500 <= p <= 500000)))):
        raise ValueError("东莞网签单位或数值异常")
    if not n and (size or p):
        raise ValueError("零套不能配有面积或单价")
    if n and size * 10000 > 2000 * n + 50:
        raise ValueError("东莞网签面积异常")
    # Area is rounded to 0.01 万㎡. Never use it to calculate a price.
    return [int(n), size, int(p) if p else None]


def parse_dg(rows, period):
    year, month = map(int, period.split("-"))
    group = ["套数(套)", "面积(万平方米)", "均价(元/平方米)"]
    title = "东莞市商品住宅网上签约销售情况"
    if (clean(rows[0][0]) not in (title, f"{year}年{month}月" + title) or
            [clean(rows[1][i]) for i in (0, 2, 8)] != ["镇街(园区)", "新建商品住宅", "二手住宅"] or
            [clean(rows[2][i]) for i in (2, 5)] != ["地面建筑层数超过4层", "地面建筑层数4层以下"] or
            list(map(clean, rows[3][2:])) != group * 3):
        raise ValueError("东莞网签表头或分类发生变化 " + period)
    note = clean(rows[-1][0])
    end = monthrange(year, month)[1]
    if (not re.search(fr"统计时段为{year}年0?{month}月0?1日至{end}日", note)
            or "东莞市住房和城乡建设局" not in note or "已剔除" not in note or "非市场化商品住房" not in note):
        raise ValueError("东莞网签表日期或统计口径变化 " + period)
    limited = re.search(r"([\u4e00-\u9fff、]+)网签销售数据包含“三限房”", note)
    special = limited[1].split("、") if limited else []
    if ("三限房" in note and not limited) or not AREAS.issuperset(special):
        raise ValueError("东莞网签备注变化")
    table = {}
    for row in rows[4:-1]:
        place = clean(row[1]) or ("东莞市" if clean(row[0]) == "东莞市" else "")
        key = DG_NAMES.get(place, place)
        if key not in AREAS or key in table:
            raise ValueError("东莞镇街名称变化或重复 " + key)
        table[key] = [dg_group(*row[i:i+3]) for i in (8, 2, 5)]
    if set(table) != AREAS:
        raise ValueError("东莞镇街未列全")
    for i in range(3):
        amount, size, price = table["东莞市"][i]
        others = [table[k][i] for k in AREAS - {"东莞市"}]
        if (not amount or not price or sum(r[0] or 0 for r in others) != amount or
                abs(sum(r[1] or 0 for r in others) - size) > .175001):
            raise ValueError("东莞镇街合计与全市不一致 " + period)
    return dict(period=period, special=special, rows=table)


def dongguan(get, today, previous=None):
    links = {}
    root = "dg-official/"
    for path in ["index.html", "index_2.html"]:
        page = LinkedTables(get(root + path, DG + path), DG)
        for url, label in page.links:
            entry = re.fullmatch(r"(20\d\d)年(\d{1,2})月东莞市商品住宅网上签约销售情况", label)
            if not entry:
                continue
            period = f"{entry[1]}-{int(entry[2]):02}"
            if (not re.fullmatch(re.escape(DG) + r"content/post_\d+\.html", url)
                    or links.setdefault(period, url) != url):
                raise ValueError("东莞网签发布目录冲突")
        if len(links) >= 12:
            break
    current = today.strftime("%Y-%m")
    end = max(links)
    if not month_shift(current, -2) <= end < current:
        raise ValueError("东莞网签统计期异常")
    history = {r["period"]: r for r in (previous or {}).get("months", [])}
    months = []
    for i in range(-11, 1):
        period = month_shift(end, i)
        url = links[period]
        # Re-read recent bulletins for revisions, including cancelled contracts.
        if i < -1 and history.get(period, {}).get("url") == url:
            months.append(history[period])
            continue
        page = LinkedTables(get(root + period + ".html", url), url)
        title = period[:4] + "年" + str(int(period[-2:])) + "月东莞市商品住宅网上签约销售情况"
        files = [link for link, label in page.links if
                 re.fullmatch(r"https://zjj\.dg\.gov\.cn/attachment/(?:\d+/){3}\d+\.xlsx", link)]
        if len(files) != 1 or title not in "".join(page.parts) or url.split("_")[-1][:-5] != files[0].split("/")[-1][:-5]:
            raise ValueError("东莞网签原表链接变化 " + period)
        payload = get(root + period + ".xlsx", files[0])
        months.append(dict(**parse_dg(dg_book(payload), period), url=url, xlsx=files[0]))
    return dict(end=end, months=months)


def parse_zh(text, year):
    header = f"表:{year}年珠海市商品住宅租金情况"
    # Stop at the following commercial table, even if its area names coincide.
    if text.count(header) != 1 or "挂牌价格数据" not in text:
        raise ValueError("珠海租金统计年度或口径变化")
    part = text.split(header)[1].split(f"表:{year}年珠海市商业租金情况")[0]
    labels = ["珠海市", "香洲区", "金湾区", "斗门区", "高新区"]
    match = re.fullmatch(r"市\(行政区、功能区\)平均租金\(元/月·m2\)全市珠海市(\d+\.\d{2})行政区、功能区" +
                         "".join(area + r"(\d+\.\d{2})" for area in labels[1:]), part)
    if not match:
        raise ValueError("珠海住宅租金表格式变化")
    rates = list(map(float, match.groups()))
    if not (min(rates[1:]) <= rates[0] <= max(rates[1:]) and 1 < min(rates) <= max(rates) < 500):
        raise ValueError("珠海住宅租金异常")
    return dict(zip(labels, rates))


def zhuhai(get, today, previous=None):
    page = LinkedTables(get("zh-index.html", ZH + "index.html"), ZH)
    years = {"2025": ZH_FIRST}
    if previous:
        years[previous["year"]] = previous["url"]
    for url, label in page.links:
        m = re.fullmatch(r"(20\d\d)年珠海市房屋租赁市场平均租金情况", label)
        if m and years.setdefault(m[1], url) != url:
            raise ValueError("珠海同一年度存在多个版本")
    year = max(years)
    url = years[year]
    if not re.fullmatch(re.escape(ZH) + r"content/post_\d+\.html", url) or int(year) >= today.year:
        raise ValueError("珠海租金年度或地址异常")
    doc = LinkedTables(get("zh-" + year + ".html", url), url)
    return dict(year=year, url=url, rates=parse_zh("".join(doc.parts), year))
