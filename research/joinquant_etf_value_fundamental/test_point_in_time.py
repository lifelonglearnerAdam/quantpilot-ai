import json
import unittest
from datetime import date

from data_quality import audit_constituents, audit_fundamentals, audit_prices
from integrity import verify_research_lock
from models import (
    ConstituentWeight,
    FundamentalObservation,
    IndustryAccounting,
    PriceBar,
)
from point_in_time import constituents_known_on, fundamentals_known_on, next_trading_day


def fundamental(**overrides):
    payload = {
        "code": "600000.XSHG",
        "report_period": date(2025, 12, 31),
        "report_type": "annual",
        "first_announcement_date": date(2026, 3, 20),
        "announcement_date": date(2026, 3, 20),
        "available_date": date(2026, 3, 23),
        "revision": 0,
        "currency": "CNY",
        "unit_scale": 1.0,
        "statement_scope": "consolidated",
        "industry_accounting": IndustryAccounting.INDUSTRIAL,
        "metrics": {"net_profit_parent": 100.0, "earnings_yield": 0.05},
        "source_url": "https://official.example/report.pdf",
        "source_sha256": "a" * 64,
    }
    payload.update(overrides)
    return FundamentalObservation(**payload)


class PointInTimeTest(unittest.TestCase):
    def test_locked_legacy_and_new_protocol_hashes_are_intact(self):
        result = verify_research_lock()
        self.assertTrue(result["passed"], json.dumps(result, ensure_ascii=False))

    def test_announcement_is_available_only_from_next_trading_day(self):
        calendar = [date(2026, 3, 20), date(2026, 3, 23), date(2026, 3, 24)]
        self.assertEqual(next_trading_day(date(2026, 3, 20), calendar), date(2026, 3, 23))
        self.assertEqual(next_trading_day(date(2026, 3, 20), calendar, 1), date(2026, 3, 24))

    def test_future_and_later_revision_cannot_leak(self):
        original = fundamental()
        revision = fundamental(
            announcement_date=date(2026, 5, 8),
            available_date=date(2026, 5, 11),
            revision=1,
            metrics={"net_profit_parent": 60.0, "earnings_yield": 0.03},
        )
        self.assertNotIn(original.code, fundamentals_known_on([original, revision], date(2026, 3, 20)))
        self.assertEqual(fundamentals_known_on([original, revision], date(2026, 4, 1))[original.code], original)
        self.assertEqual(fundamentals_known_on([original, revision], date(2026, 6, 1))[original.code], revision)

    def test_historical_constituent_snapshot_not_current_membership(self):
        rows = [
            ConstituentWeight("000300", "A", date(2025, 1, 1), 0.6, "official", "2026-07-17"),
            ConstituentWeight("000300", "B", date(2025, 1, 1), 0.4, "official", "2026-07-17"),
            ConstituentWeight("000300", "C", date(2026, 1, 1), 0.7, "official", "2026-07-17"),
            ConstituentWeight("000300", "D", date(2026, 1, 1), 0.3, "official", "2026-07-17"),
        ]
        self.assertEqual([item.constituent_code for item in constituents_known_on(rows, "000300", date(2025, 7, 1))], ["A", "B"])
        self.assertEqual([item.constituent_code for item in constituents_known_on(rows, "000300", date(2026, 7, 1))], ["C", "D"])
        self.assertTrue(audit_constituents(rows).passed)

    def test_negative_profit_and_financial_formula_fail_closed(self):
        negative = fundamental(metrics={"net_profit_parent": -1.0, "earnings_yield": 0.2})
        bank = fundamental(
            code="600000.XSHG",
            industry_accounting=IndustryAccounting.BANK,
            metrics={"net_profit_parent": 100.0, "interest_bearing_debt_to_ebitda": 4.0},
        )
        report = audit_fundamentals([negative, bank])
        checks = {item.check for item in report.findings}
        self.assertIn("negative_profit_value", checks)
        self.assertIn("financial_industry_formula", checks)
        self.assertFalse(report.passed)

    def test_unit_scope_and_availability_errors_fail_closed(self):
        invalid = fundamental(currency="USD", unit_scale=-10, statement_scope="parent_only", available_date=date(2026, 3, 20))
        checks = {item.check for item in audit_fundamentals([invalid]).findings}
        self.assertTrue({"currency_unit", "statement_scope", "availability_lag"}.issubset(checks))

    def test_price_audit_catches_future_duplicate_and_ohlc_errors(self):
        rows = [
            PriceBar("510300", date(2026, 7, 17), 4, 5, 3, 4.5, 100, 1000, "pre", "snapshot"),
            PriceBar("510300", date(2026, 7, 17), 4, 3, 5, 4.5, 100, 1000, "pre", "snapshot"),
            PriceBar("510300", date(2026, 7, 20), 4, 5, 3, 4.5, 0, 0, "pre", "snapshot"),
        ]
        report = audit_prices(rows, date(2026, 7, 17))
        checks = {item.check for item in report.findings}
        self.assertIn("price_unique", checks)
        self.assertIn("future_date", checks)
        self.assertIn("ohlc_invariant", checks)


if __name__ == "__main__":
    unittest.main()
