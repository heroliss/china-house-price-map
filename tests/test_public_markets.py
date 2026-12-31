"""Offline source checks. Synthetic fixtures omit addresses and personal data."""
import csv
import io
import json
from pathlib import Path
import runpy
import sys
import unittest
from datetime import date

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
src = runpy.run_path(str(SCRIPTS / "update-regional-statistics.py"))
from lib import tw_market, tw_lease


def hk_csv(measure="PRICES", months=("12-2025",), flags=None):
    out = io.StringIO()
    out.write(f"PRIVATE DOMESTIC - AVERAGE {measure} BY CLASS [MONTHLY]\n")
    fields = [f"Class {c} {area}" for area in src["HK_AREAS"].values() for c in "ABCDE"]
    writer = csv.writer(out)
    writer.writerow(["Month"] + [k + suffix for k in fields for suffix in ("", " - Remarks")])
    for m in months:
        writer.writerow([m] + [v for k in fields for v in
                               (80000 if measure == "PRICES" else 250, (flags or {}).get((m, k), ""))])
    return out.getvalue().encode()


def mo_report(text, rental=False):
    return src["macao_report"](lambda *_: text.encode(), lambda _: {}, "https://www.gov.mo/zh-hant/news/123/", rental)


class PublicStats(unittest.TestCase):
    def test_hk_suppresses_small_samples_and_unfamiliar_flags(self):
        data = hk_csv(flags={("12-2025", "Class A Hong Kong"): "Z",
                             ("12-2025", "Class C Kowloon"): "P",
                             ("12-2025", "Class D New Territories"): "?"})
        grouped = src["hk_by_size"](data, "PRICES")["2025-12"]
        self.assertIsNone(grouped["港岛"][0])
        self.assertEqual(grouped["九龙"][2], (80000, True))
        self.assertIsNone(grouped["新界"][3])
        with self.assertRaises(ValueError):
            src["hk_by_size"](data, "RENTS")
        with self.assertRaises(ValueError):
            src["hk_by_size"](hk_csv(months=("12-2025", "12-2025")), "PRICES")

    def test_hk_last_common_release(self):
        def get(key, _):
            return hk_csv("RENTS" if "rent" in key else "PRICES", ("01-2026", "12-2025"),
                          {("01-2026", "Class B New Territories"): "Z"})
        result = src["hong_kong"](get, lambda _: {})
        self.assertEqual(result["period"], "2025-12")
        self.assertEqual(result["zones"]["新界"], [80000, 250])

        self.assertEqual(len(result["history"]), 1)
        self.assertEqual(result["history"][0]["zones"], result["zones"])

    def test_macao_history_not_mixed_across_quarters(self):
        history = src["macao_history"]
        stamp = src["timestamp_series"]
        sale = {"price": 68000, "period": "2026-03", "url": "https://www.gov.mo/zh-hant/news/1/"}
        lease = {"raw": 121, "period": "2025-12", "url": "https://www.gov.mo/zh-hant/news/2/"}
        rows = history({}, sale, lease, None, None)
        self.assertEqual([r["period"] for r in rows], ["2025-12", "2026-03"])
        self.assertNotIn("price", rows[0])
        self.assertNotIn("rent", rows[1])
        self.assertEqual(rows[0]["rentUrl"], lease["url"])
        old = dict(sale, at="old", lease=dict(lease, at="earlier"))
        revised = stamp("mo", old, dict(old, history=rows), "new")
        self.assertEqual((revised["at"], revised["lease"]["at"]), ("old", "earlier"))

    def test_fx_dates_distinct_and_complete(self):
        row = {"end_of_month": "2026-03", "cny": 1.15, "twd": .24}

        def make(rows):
            return src["exchange_rates"](lambda *_: json.dumps(
                {"header": {"success": True}, "result": {"records": rows}}).encode())
        self.assertEqual(make([row])("2026-03")["hkdPerTwd"], .24)
        with self.assertRaises(ValueError):
            make([row, row])
        with self.assertRaises(ValueError):
            make([row])("2026-04")
        with self.assertRaises(ValueError):
            make([dict(row, cny=None)])("2026-03")

    def test_macao_q4_never_reuses_annual_mean(self):
        text = "<h1>2025年全年及第四季私人建築及不動產交易統計</h1>整體住宅單位每平方米實用面積平均價格（79,000元）"
        with self.assertRaises(ValueError):
            mo_report(text)
        q4 = mo_report(text + "第四季整體住宅單位平均價格按季上升2%至69,012元")
        self.assertEqual((q4["period"], q4["price"], q4["zones"]), ("2025-12", 69012, {}))
        rental = "<h1>2025年全年及第四季租金統計</h1>全年住宅單位每平方米實用面積平均租金為170元。"
        self.assertEqual(mo_report(rental + "第四季住宅單位每平方米實用面積平均租金為137元", True)["raw"], 137)
        with self.assertRaises(ValueError):
            mo_report(rental, True)

    def test_macao_three_areas_and_city_consistency(self):
        text = ("<h1>2025年第二季私人建築及不動產交易統計</h1>"
                "整體住宅單位每平方米實用面積平均價格（68,000元）按季下跌1%；澳門半島（64,000元）下跌、氹仔（70,000元）和路環（79,000元）")
        self.assertEqual(mo_report(text)["zones"]["路环"], 79000)
        with self.assertRaises(ValueError):
            mo_report(text.replace("68,000", "91,000"))
        with self.assertRaises(ValueError):
            src["macao_report"](None, None, "https://example.org/elsewhere/123/")

    def test_qualified_sales(self):
        valid = {"主要用途": "住家用", "交易標的": "房地(土地+建物)", "備註": "",
                 "交易筆棟數": "土地1建物1車位0", "建物型態": "住宅大樓",
                 "交易年月日": "1150102", "建築完成年月": "1090203", "單價元平方公尺": "75000"}

        def value(**changes):
            return tw_market.eligible(dict(valid, **changes), date(2026, 1, 1), date(2026, 4, 1))
        self.assertEqual(value(), 75000)
        self.assertIsNone(value(備註="親屬間交易"))
        self.assertIsNone(value(交易年月日="1150401"))
        self.assertIsNone(value(建築完成年月="1141202"))
        self.assertIsNone(value(交易年月日="1150231"))
        self.assertEqual(tw_market.area_key("臺北市", "萬華區"), "台北市|万华区")
        self.assertNotEqual(tw_market.area_key("嘉義市", "東區"), tw_market.area_key("嘉義縣", "東區"))

    def test_whole_leases(self):
        valid = {"交易標的": "租賃房屋", "出租型態": "整棟(戶)出租", "主要用途": "集合住宅", "備註": "",
                 "租賃筆棟數": "土地0建物1車位0", "建物型態": "公寓", "租賃住宅服務": "一般代管",
                 "單價元平方公尺": "270", "建物總面積平方公尺": "60", "總額元": "16200"}
        self.assertEqual(tw_lease.eligible(valid), 270)
        for changes in [{"出租型態": "分租套房"}, {"租賃住宅服務": "社會住宅代管"}, {"交易標的": "租賃房屋+車位"},
                        {"總額元": "13000"}, {"總額元": "nan"}, {"備註": "特例"}]:
            self.assertIsNone(tw_lease.eligible(dict(valid, **changes)))

    def test_release_chain(self):
        self.assertEqual(tw_market.release_before(date(2026, 1, 1)), date(2025, 12, 21))
        with self.assertRaises(ValueError):
            tw_market.release_before(date(2026, 3, 9))
        listing = ("m.set('115S3','資料內容：登記日期 115年6月11日至 115年9月10日之買賣案件，"
                   "及訂約日期 115年5月11日至 115年8月10日之租賃案件');")
        release = date(2026, 10, 1)
        sources, since, through = tw_market.source_window(listing, date(2026, 7, 1), release)
        self.assertEqual(sources, ["115S3"])
        self.assertEqual((since, through), (date(2026, 6, 11), date(2026, 9, 20)))
        # The corresponding contract window starts a month earlier.
        listing += ("m.set('115S2','資料內容：登記日期 115年3月11日至 115年6月10日之買賣案件，"
                    "及訂約日期 115年2月11日至 115年5月10日之租賃案件');")
        start, end, spans = tw_lease.window(listing, release)
        self.assertEqual((start, end), (date(2026, 5, 1), date(2026, 8, 1)))
        self.assertEqual(list(spans), ["115S2", "115S3"])

    def test_partial_series_update(self):
        stamp = src["timestamp_series"]
        old = {"price": 31000, "at": "sale", "lease": {"raw": 133, "at": "rent"}}
        sale = {"price": 31500, "lease": old["lease"]}
        new = stamp("mo", old, sale, "today")
        self.assertEqual((new["at"], new["lease"]["at"]), ("today", "rent"))
        rental = dict(old, lease={"raw": 142})
        new = stamp("mo", old, rental, "today")
        self.assertEqual((new["at"], new["lease"]["at"]), ("sale", "today"))
        self.assertEqual(stamp("mo", new, rental, "later"), new)
        self.assertEqual(stamp("tw", {}, {"leases": {"raw": 22}}, "first")["leases"]["at"], "first")
        self.assertEqual(stamp("hk", {"price": 31500, "at": "then"}, {"price": 31500}, "today")["at"], "then")

    def test_release_failures(self):
        with self.assertRaises(ValueError):
            tw_market.source_window("", date(2026, 9, 1), date(2026, 12, 21))
        with self.assertRaises(ValueError):
            tw_market.source_window("m.set('115S2','資料內容：登記日期 115年6月11日至 115年9月10日之買賣案件');",
                                    date(2026, 7, 1), date(2026, 10, 1))
