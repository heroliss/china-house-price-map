"""Offline checks for the two independent public-record series."""
from datetime import date
from pathlib import Path
import runpy
import sys
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
from lib import estate_stats as stats

apply = runpy.run_path(str(SCRIPTS / "update-public-estates.py"))["apply"]


def sale(**change):
    return dict({"saleableFloorArea": "592 / 55", "pricePerArea": "8,479 / 91,273",
                 "transPrice": "5,020,000", "aplySysId": "14643",
                 "name": {"zh-Hant": "測試苑", "zh-Hans": "测试苑"}}, **change)


def table(*items):
    return [["2026年11月份申報結算資產移轉印花稅住宅單位的統計 (按大廈細分)"],
            ["區號", "區域", "大廈名稱", "街名及門牌", "申報宗數", "平均樓價 ($/m²)"],
            *items, ["按實用面積 · 少於3宗"]]


def url(period, y="2026"):
    letter = "H" if period.startswith("H") else ""
    return ("https://nhp.dsf.gov.mo/uploads/dsf/20261217/" + "e" * 32 +
            f"/{y}/PFW{letter}Y1{period}C_Result.XLS")


class PublicEstateTests(unittest.TestCase):
    def test_hk_sqm_not_sqft_or_total(self):
        self.assertEqual(stats.hk_units(sale()), 91273)
        for item in (sale(pricePerArea="91,273 / 8,479"), sale(transPrice="5,220,000"),
                     sale(saleableFloorArea="600 / 55"), sale(transPrice="NaN")):
            with self.assertRaises(ValueError):
                stats.hk_units(item)

    def test_hk_cross_checks_parent_and_alias(self):
        index = stats.hk_index({"districts": [{"districtId": "4", "name": {"zh-Hans": "东区", "zh-Hant": "東區"},
            "estates": {"hos-court": [{"aplySysId": "14643", "estate": sale()["name"]}]}}]})
        self.assertEqual(index["14643"]["district"], "东区")
        self.assertEqual(index["14643"]["districtAlias"], "東區")
        def rows(item, region=4):
            return [{"district": [{"id": region, "location": [{"location": [item]}]}]}]
        self.assertEqual(stats.hk_month(index, rows(sale())), [("14643", 91273)])
        with self.assertRaises(ValueError):
            stats.hk_month(index, rows(sale(), 3))
        with self.assertRaises(ValueError):
            stats.hk_month(index, rows(sale(name={"zh-Hant": "測試苑", "zh-Hans": "测试苑二期"})))

    def test_mo_requires_published_average_and_sample_size(self):
        def parse(*items):
            return list(stats.mo_rows(table(*items), "2026年11月份", lambda s: s.replace("區", "区")))
        accepted = [1, "一區", "第一期", "xx", 3, 91273]
        out = parse(accepted, [2, "二區", "第二期", "xx", 1, "n/a"])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["districtAlias"], "一区")
        self.assertEqual(out[0]["price"], 91273)
        self.assertNotIn("xx", str(out))
        for n in [0, 1, 2, 3.5]:
            with self.assertRaises(ValueError):
                parse([*accepted[:-2], n, 91273])
        with self.assertRaises(ValueError):
            list(stats.mo_rows(table(accepted), "2026年12月份", str))

    def test_mo_latest_valid_tables_across_years(self):
        today = date(2027, 3, 21)
        urls = [url(f"M{i:02}") for i in range(9, 13)] + [url("M01", "2027"), url("M02", "2027"),
                                                        url("H2"), url("Q4"), url("Q1", "2027")]
        rows = stats.mo_tables(urls, today)
        self.assertEqual([r[3] for r in rows if r[0] == "2026-12"], ["2026-H2", "2026-Q4", "2026-12"])
        self.assertEqual(rows[-1][0], "2027-02")
        for bad in (urls[1:], urls + [urls[0].replace("/20261217/", "/20261218/")],
                    urls + [url("Q1").replace("nhp.dsf.gov.mo", "example.org")]):
            with self.assertRaises(ValueError):
                stats.mo_tables(bad, today)

    def test_never_advance_snapshot_on_stale_or_identical_input(self):
        current = dict(end="2026-11", records=[{}] * 100)
        snapshot = {"mo": {**current, "at": "original"}}
        apply(snapshot, "mo", current, "new")
        for changed in (dict(current, end="2026-10"), dict(current, records=[{}] * 15)):
            with self.assertRaises(ValueError):
                apply(snapshot, "mo", changed, "new")
        self.assertEqual(snapshot["mo"]["at"], "original")
