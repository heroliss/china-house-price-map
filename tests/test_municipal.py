"""Synthetic local tables. Require a stable basis before publishing any row."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from lib import municipal as m


def month():
    records = [[None, name, 10, .1, 15122, 1, .02, 28212, 15, .16, 12600]
               for name in sorted(m.AREAS - {"东莞市"})]
    return [["2026年11月东莞市商品住宅网上签约销售情况"],
            ["镇街（园区）", "", "新建商品住宅", "", "", "", "", "", "二手住宅"],
            ["", "", "地面建筑层数超过4层", "", "", "地面建筑层数4层以下"],
            ["", ""] + ["套数（套）", "面积（万平方米）", "均价（元/平方米）"] * 3,
            ["东莞市", None, 340, 3.4, 15122, 34, .68, 28212, 510, 5.44, 12600],
            *records,
            ["东莞市住房和城乡建设局。统计时段为2026年11月1日至30日。已剔除非市场化商品住房。松山湖网签销售数据包含“三限房”项目。"]]


class MunicipalTests(unittest.TestCase):
    def test_full_month_and_unit_columns(self):
        rows = month()
        next(row for row in rows[5:-1] if row[1] == "东城")[1] = "东城区"
        result = m.parse_dg(rows, "2026-11")
        self.assertEqual(result["rows"]["东城"], [[15, .16, 12600], [10, .1, 15122], [1, .02, 28212]])
        self.assertEqual(result["special"], ["松山湖"])

    def test_unpublished_is_not_zero(self):
        self.assertEqual(m.dg_group(None, None, "-"), [None, None, None])
        self.assertEqual(m.dg_group("0", 0, "0"), [0, 0, None])
        self.assertEqual(m.dg_group(15, ".14", "-"), [15, .14, None])
        self.assertEqual(m.dg_group(2, .00, 17217), [2, 0, 17217])
        for group in ((1.5, 1, 1000), (0, 0, 1000), (1, 1, 1000), (2, .1, -1)):
            with self.assertRaises(ValueError):
                m.dg_group(*group)

    def test_reject_wrong_period_partial_or_misaligned_values(self):
        for i, j, v in [(0, 0, "2026年10月东莞市商品住宅网上签约销售情况"),
                        (3, 6, "面积（平方米）"), (5, 1, "东莞生态园"), (4, 8, 509), (4, 9, 6.1),
                        (-1, 0, "东莞市住房和城乡建设局。统计时段为2026年11月1日至29日。已剔除非市场化商品住房。")]:
            rows = month()
            rows[i][j] = v
            with self.assertRaises(ValueError):
                m.parse_dg(rows, "2026-11")

    def test_no_commercial_or_mixed_year_rents(self):
        rates = "市（行政区、功能区）平均租金（元/月·m²）全市珠海市30.00行政区、功能区香洲区31.00金湾区21.00斗门区18.50高新区25.00"
        text = m.clean("表：2025年珠海市商品住宅租金情况" + rates + "表：2025年珠海市商业租金情况" + rates.replace("30.", "50.") + "挂牌价格数据")
        self.assertEqual(m.parse_zh(text, "2025")["珠海市"], 30)
        with self.assertRaises(ValueError):
            m.parse_zh(text, "2024")
        with self.assertRaises(ValueError):
            m.parse_zh(text.replace("月·m2", "日·m2"), "2025")
