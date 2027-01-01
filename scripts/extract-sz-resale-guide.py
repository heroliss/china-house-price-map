"""从深圳市住建局 2021 年原附件提取历史参考价，仅用于独立目录。"""
import argparse
import hashlib
import json
from pathlib import Path

SOURCE = "https://zjj.sz.gov.cn/attachment/0/749/749839/10193067.pdf"
SHA256 = "3f4f2146590f69bdbb92d22742606f0b7a64384ba7d7666c0877a79ec3b2a918"
HEADERS = ["附件", "深圳市住宅小区二手住房成交参考价格表", "序号", "行政区", "街道", "项目名称", "成交参考价格", "（元/平方米）"]


def read_table(pages):
    rows = []
    for page, text in enumerate(pages, 1):
        lines = [line.strip() for line in text.splitlines() if line.strip()]
        prefix = [f"- {page} -", *(HEADERS if page == 1 else [])]
        count = {1: 33, 84: 36}.get(page, 43)
        if lines[:len(prefix)] != prefix or len(lines) != len(prefix) + count * 5:
            raise ValueError(f"第 {page} 页页码、表头或行数异常")
        for pos in range(len(prefix), len(lines), 5):
            number, district, street, name, value = lines[pos:pos + 5]
            if number != str(len(rows) + 1) or not value.isdecimal() or not name:
                raise ValueError(f"第 {page} 页第 {number} 行名称、序号或单价异常")
            rows.append([page, int(number), district, street, name, int(value)])
    if len(rows) != 3595 or sum(r[-1] for r in rows) != 220527300:
        raise ValueError("请按原表核对完整性")
    return {"source": SOURCE, "published": "2021-02-08", "rows": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("output", type=Path, help="在私有输入目录生成 sz-sale-2021.json")
    args = parser.parse_args()
    data = args.pdf.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("深圳二手住房历史参考表版本不符，请复核原附件")
    import pymupdf
    with pymupdf.open(stream=data, filetype="pdf") as pdf:
        result = read_table(p.get_text() for p in pdf)
    with args.output.open("x", encoding="utf-8", newline="\n") as out:
        json.dump(result, out, ensure_ascii=False, separators=(",", ":"))
        out.write("\n")
    print(f"深圳历史对照  {len(result['rows'])} 行  {args.output}")


if __name__ == "__main__":
    main()
