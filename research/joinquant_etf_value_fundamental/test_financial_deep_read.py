from __future__ import annotations

import unittest

try:
    from .financial_deep_read import audit_sample, audit_samples, original_fact
except ImportError:
    from financial_deep_read import audit_sample, audit_samples, original_fact


def valid_sample() -> dict[str, object]:
    return {
        "security_code": "000001",
        "security_name": "样本",
        "index_code": "000300",
        "report_period": "2024-12-31",
        "first_announcement_date": "2025-04-01",
        "available_date_estimate": "2025-04-02",
        "source_url": "https://example.com/report.pdf",
        "source_sha256": "a" * 64,
        "fact_page": 10,
        "auditor_page": 100,
        "consolidated_balance_sheet_page": 120,
        "fact_evidence_windows": {
            "revenue": "营业收入事实",
            "net_profit_parent": "归母净利润事实",
            "net_profit_after_nonrecurring": "扣非净利润事实",
            "operating_cash_flow": "经营现金流事实",
        },
    }


class FinancialDeepReadTests(unittest.TestCase):
    def test_original_fact_requires_source_hash_and_page(self) -> None:
        fact = original_fact(
            "事实", source_url="", source_sha256="a" * 64, page=1
        )
        self.assertFalse(fact["valid"])
        self.assertEqual(fact["classification"], "uncertain")

    def test_core_facts_never_authorize_historical_ai_signal(self) -> None:
        item = audit_sample(valid_sample())
        self.assertEqual(item["valid_core_fact_count"], 4)
        self.assertFalse(item["historical_signal_eligible"])
        self.assertFalse(item["ai_text_enters_backtest"])
        self.assertEqual(
            item["topic_status"]["goodwill_and_impairment"], "not_extracted"
        )

    def test_partial_sample_set_is_reported_as_incomplete(self) -> None:
        report = audit_samples({"samples": [valid_sample()]})
        self.assertFalse(report["full_deep_read_completed"])
        self.assertFalse(report["historical_top_ten_membership_reconstructed"])
        self.assertFalse(report["historical_signal_eligible"])


if __name__ == "__main__":
    unittest.main()

