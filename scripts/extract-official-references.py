"""Read the fixed Guangzhou and Zhongshan rent publications with PyMuPDF.

Usage: python scripts/extract-official-references.py <PDF> <private input directory>
This optional offline refresh step is independent of the map build.
"""
import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

import pymupdf

GZ_SOURCE = "https://zfcj.gz.gov.cn/attachment/7/7994/7994412/10744919.pdf"
GZ_DIGEST = "e40d699a6ab987ec44f050c111894cdc9b006afc78110667668e096f62b2d732"
# Last printed residential page per district. The PDF is offset by six.
CONTENTS = [(6, "荔湾"), (15, "越秀"), (23, "海珠"), (30, "天河"),
            (37, "白云"), (43, "黄埔"), (50, "番禺"), (55, "花都"),
            (59, "南沙"), (66, "增城"), (69, "从化")]
HEADINGS = ["楼盘、路段、区域", "楼梯楼", "电梯楼", "集体住宅"] * 2


def check(ok, label):
    if not ok:
        raise ValueError(f"参考价表结构变化，请核对{label}")


def read_page(page, number):
    # Preserve spatial order, not the PDF's internal drawing order. The
    # street headings are emitted *after* the cells on the same page.
    words = [((x + right) / 2, y, text) for x, y, right, _, text, *_ in page.get_text("words")]
    check(any(name == f"第{number}页" for x, y, name in words), f"第 {number} 页")
    district = next(name for end, name in CONTENTS if number <= end)
    headings = sorted(y for x, y, t in words if t == HEADINGS[0] and x < 200)
    check(bool(headings), f"第 {number} 页的表头")
    sections = []
    for top in headings:
        header = [t for x, y, t in sorted(words) if abs(y - top) < 1]
        check(header == HEADINGS, f"第 {number} 页的列序")
        street = [t for x, y, t in words if abs(x - 297.6) < 3.5 and 14 < top - y < 15.5]
        check(len(street) == 1 and re.search(r"(街|镇|园区|园|街道|区)$", street[0]), "街镇")
        sections.append({"street": street[0], "rows": []})

    # Each half has a name column and the same three price columns.
    # Multi-line names are deliberately omitted. Never take the middle
    # line of a long road segment as the name of a condominium.
    for shift in (0, 243.7):
        names = [(y, t) for x, y, t in words if abs(x - shift - 114) < 2 and y < 802]
        cells = defaultdict(list)
        for x, y, text in words:
            if 177 < x - shift < 295 and re.fullmatch(r"--|\d{1,3}", text):
                cells[round(y, 1)].append((x - shift, text))
        for y, row in sorted(cells.items()):
            row.sort()
            check(len(row) == 3 and all(abs(x - axis) < 1.5 for (x, _), axis in
                  zip(row, (196, 235.5, 275))), f"第 {number} 页的三类住宅列")
            index = sum(top < y for top in headings) - 1
            check(index >= 0, "街镇位置")
            nearby = [(abs(ys - y), text) for ys, text in names if abs(ys - y) < 11.5]
            name = nearby[0][1] if len(nearby) == 1 and nearby[0][0] < 1 else None
            values = [int(t) if t != "--" else None for _, t in row]
            sections[index]["rows"].append([name, *values])
    return {"page": number + 6, "district": district, "sections": sections}


ZS_DIGEST = "69469c66ca06f4ec0e97e79128d1155c03a95aacc6e32aace2d589b977871b5a"
ZS_SOURCE = "https://jsj.zs.gov.cn/attachment/0/575/575092/2476771.pdf"


def zhongshan(pdf):
    # The publication interleaves rent maps and price tables. Select the
    # residential sheets by their footer, not by the presence of numbers.
    check(len(pdf) == 403, "中山总页数")
    pages = []
    for page in range(13, 131):
        words = [((x + right) / 2, y, t) for x, y, right, _, t, *_ in pdf[page-1].get_text("words")]
        body = "".join(t for x, y, t in words)
        if "楼梯" not in body:
            continue
        footer = re.search(r"住宅用房([^—页]{2,18}?)第(\d+)页—$", body)
        check(footer and int(footer[2]) == page - 12, f"中山第 {page} 页")
        town = footer[1]
        district = re.sub(r"(?:街道|镇)$", "", town.split("-")[0]).replace("石岐区", "石岐")
        header_rows = [y for x, y, t in words if t.startswith("楼盘、路段、区") and x < 200]
        columns = [(round(x), t) for x, y, t in words if any(abs(y - top) < 2 for top in header_rows)
                   and (t.startswith("楼盘、路段、区") or t in ("楼梯", "楼梯楼", "电梯", "电梯楼", "集体", "集体住宅"))]
        check(len(columns) and len(columns) % 8 == 0, f"中山住宅表表头第 {page} 页")
        rows = []
        for side in (0, 4):
            limits = [columns[i][0] for i in range(side, side + 4)]
            check(all(abs(columns[i][0] - limits[i % 4]) <= 1 for j in range(side, len(columns), 8)
                      for i in range(j, j + 4)), "中山住宅表列宽")
            # The project names on the two Gangkou pages are inset to the
            # left of their column heading. Values are still centred.
            center = limits[0] - (3 if district == "港口" else 0)
            labels = [(y, t) for x, y, t in words if abs(x - center) < 2 and 76 < y < 780]
            for y, name in labels:
                if len(name) < 3 or sum(abs(h - y) < 14 for h, _ in labels) != 1:
                    continue
                # Changes and arrows occupy an extra column. Never carry a
                # value over from a different line, half, or merged cell.
                values = []
                for col in limits[1:]:
                    cell = [t for x, h, t in words if abs(x - col) < 2.4 and abs(h - y) < 1.5
                            and re.fullmatch(r"—|\d{1,2}", t)]
                    values.append(cell[0] if len(cell) == 1 else None)
                if None in values[:2] or "0" in values or not any(v.isdigit() for v in values[:2]):
                    continue
                rows.append([name, *(int(t) if t and t.isdigit() else None for t in values)])
        check(bool(rows), f"中山第 {page} 页无可用行")
        pages.append({"page": page, "district": district, "sections": [{"street": town, "rows": rows}]})
    check(len(pages) == 69 and sum(len(p["sections"][0]["rows"]) for p in pages) == 1442, "中山住宅表数量")
    return {"source": ZS_SOURCE, "year": 2024, "pages": pages}


def guangzhou(pdf):
    check(len(pdf) == 252, "广州总页数")
    pages = [read_page(pdf[n + 5], n) for n in range(1, 70)]
    groups = [section for p in pages for section in p["sections"]]
    check(len(groups) == 222 and sum(len(s["rows"]) for s in groups) == 5344, "表头及行数")
    return {"source": GZ_SOURCE, "year": 2025, "pages": pages}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    editions = {
        GZ_DIGEST: ("gz-rents-2025.json", guangzhou),
        ZS_DIGEST: ("zs-rents-2024.json", zhongshan),
    }
    digest = hashlib.sha256(args.pdf.read_bytes()).hexdigest()
    check(digest in editions, "发布版本")
    name, parse = editions[digest]
    with pymupdf.open(args.pdf) as pdf:
        data = parse(pdf)
    args.directory.mkdir(parents=True, exist_ok=True)
    out = args.directory / name
    temporary = out.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    temporary.replace(out)
    print(f"参考表 {len(data['pages'])} 页 · {out.name}")


if __name__ == "__main__":
    main()
