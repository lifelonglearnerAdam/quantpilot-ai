from __future__ import annotations

import unittest

try:
    from .run_data_quality import audit_dates, audit_ohlcv, build_report
except ImportError:
    from run_data_quality import audit_dates, audit_ohlcv, build_report


class DataQualityTests(unittest.TestCase):
    def test_duplicate_and_future_dates_fail_audit(self) -> None:
        result = audit_dates(
            [
                {"date": "2026-07-18"},
                {"date": "2026-07-18"},
                {"date": "2026-07-19"},
            ]
        )
        self.assertFalse(result["strictly_increasing"])
        self.assertEqual(result["duplicate_count"], 1)
        self.assertEqual(result["future_date_count"], 1)

    def test_invalid_ohlc_is_detected(self) -> None:
        result = audit_ohlcv(
            [
                {
                    "date": "2026-07-17",
                    "open": 1.0,
                    "close": 1.1,
                    "high": 1.05,
                    "low": 0.9,
                    "volume_shares": 100,
                    "amount_cny": 100,
                }
            ]
        )
        self.assertEqual(result["invalid_ohlc_range_rows"], 1)

    def test_report_fails_closed_without_iopv(self) -> None:
        report, selection = build_report()
        self.assertTrue(report["research_lock"]["passed"])
        self.assertEqual(report["coverage"]["exact_time_aligned_iopv_count"], 0)
        self.assertFalse(report["quality_gate"]["historical_premium_aware_research_authorized"])
        self.assertFalse(report["quality_gate"]["forward_observation_authorized"])
        self.assertFalse(report["quality_gate"]["real_money_allowed"])
        self.assertEqual(selection["current_policy_action"], "cash")

    def test_carrier_selection_does_not_use_return(self) -> None:
        _, selection = build_report()
        self.assertTrue(selection["selection_was_not_based_on_historical_return"])
        self.assertEqual(
            selection["selections"]["S&P 500"]["selected_code_for_price_only_research"],
            "513650",
        )
        self.assertEqual(
            selection["selections"]["NASDAQ-100"]["selected_code_for_price_only_research"],
            "513100",
        )


if __name__ == "__main__":
    unittest.main()
