from __future__ import annotations

import unittest

try:
    from .download_carrier_evidence import parse_basic_html, summarize_market
except ImportError:
    from download_carrier_evidence import parse_basic_html, summarize_market


class CarrierEvidenceTests(unittest.TestCase):
    def test_basic_page_parses_fee_rates(self) -> None:
        content = """
        <table><tr><td>基金全称</td><td>测试基金</td><td>基金简称</td><td>测试</td></tr>
        <tr><td>管理费率</td><td>0.60%（每年）</td><td>托管费率</td><td>0.20%（每年）</td></tr>
        <tr><td>跟踪标的</td><td>纳斯达克100指数</td><td>业绩比较基准</td><td>总收益指数</td></tr></table>
        """.encode("utf-8")
        result = parse_basic_html(content)
        self.assertEqual(result["management_fee_rate"], 0.006)
        self.assertEqual(result["custody_fee_rate"], 0.002)
        self.assertEqual(result["tracking_index"], "纳斯达克100指数")

    def test_same_label_nav_gap_is_explicitly_not_intraday_premium(self) -> None:
        prices = [
            {
                "date": "2026-07-17",
                "open": 1.1,
                "close": 1.1,
                "high": 1.1,
                "low": 1.1,
                "volume_shares": 100,
                "amount_cny": 110,
            }
        ]
        nav = [
            {
                "date": "2026-07-17",
                "nav": 1.0,
                "subscription_status": "暂停申购",
                "redemption_status": "场内卖出",
            }
        ]
        result = summarize_market(prices, prices, nav)
        self.assertAlmostEqual(result["latest_same_label_close_nav_gap"], 0.1)
        self.assertIn("not an intraday premium", result["gap_limitation"])
        self.assertEqual(result["latest_nav_subscription_status"], "暂停申购")


if __name__ == "__main__":
    unittest.main()

